import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPack, OFFICIAL, parseAtelierHtml, validatePack, type Pack } from '../src/domain/pack';
import { fakeAtelier, fakeAtelierHtml, fakePack } from './fixtures/fakeAtelier';

const clone = (p: Pack): Pack => JSON.parse(JSON.stringify(p));
const build = (rows: unknown[], passages: unknown) =>
  buildPack({ rows, passages, sourceName: 't', sourceSha256: 'x', createdAt: '2026-11-30T00:00:00Z' });

describe('pack — construction (données factices)', () => {
  const pack = fakePack();

  it('1 298 références → 1 297 questions distinctes, 1 249 corrigées + 48 TPA', () => {
    expect(pack.counts).toEqual({ rows: 1298, distinct: 1297, keyed: 1249, selfGraded: 48, duplicatesMerged: 1 });
    expect(validatePack(pack, OFFICIAL).ok).toBe(true);
  });

  it('fusionne le doublon VRv 155 = OG 667 ; VRv 239 et OG 741 restent deux entrées (décision du 3/12)', () => {
    const q = pack.questions.find((x) => x.id === 'og:667')!;
    expect(q.refs.map((r) => r.ref)).toEqual(['og:667', 'vr:155']);
    expect(pack.questions.find((x) => x.id === 'vr:155')).toBeUndefined();
    expect(pack.questions.find((x) => x.id === 'og:741')!.refs.map((r) => r.ref)).toEqual(['og:741']);
    expect(pack.questions.find((x) => x.id === 'vr:239')!.refs.map((r) => r.ref)).toEqual(['vr:239']);
    // Réponses différentes selon le livre pour un doublon : acceptées (options reformulées).
    const p2 = clone(pack);
    const d = p2.questions.find((x) => x.id === 'og:667')!;
    d.refs[0]!.key = 'D';
    d.refs[1]!.key = 'C';
    expect(validatePack(p2, OFFICIAL).ok).toBe(true);
  });

  it('applique l’erratum VRv 286 = E', () => {
    const q = pack.questions.find((x) => x.id === 'vr:286')!;
    expect(q.refs[0]!.key).toBe('E');
    expect(pack.errata).toEqual(['vr:286']);
    const { rows, passages } = fakeAtelier();
    expect(build(rows, passages).report.fixes).toEqual(['vr:286 : B → E (erratum)']);
  });

  it('TPA OG 408–455 : 48 questions en auto-correction, sans corrigé', () => {
    const tpa = pack.questions.filter((q) => q.type === 'TPA');
    expect(tpa).toHaveLength(48);
    expect(tpa.every((q) => q.selfGraded && q.refs[0]!.key === null && q.section === 'DI')).toBe(true);
    expect(tpa[0]!.id).toBe('og:408');
    expect(tpa.at(-1)!.id).toBe('og:455');
  });

  it('rattache chaque question RC à son passage', () => {
    const rc = pack.questions.filter((q) => q.type === 'RC');
    expect(rc.every((q) => q.refs[0]!.passage?.startsWith(q.refs[0]!.book))).toBe(true);
    expect(pack.questions.find((q) => q.id === 'og:457')!.refs[0]!.passage).toBe('og:456-458');
  });

  it('lit le bloc const D= sans eval', () => {
    const { rows } = parseAtelierHtml(fakeAtelierHtml());
    expect(rows).toHaveLength(1298);
    expect(() => parseAtelierHtml('<html></html>')).toThrow(/introuvable/);
  });

  it('rejette les lignes incohérentes avec les plages du livre', () => {
    const { rows, passages } = fakeAtelier();
    const bad = rows.map((r) => [...r]);
    bad.find((r) => r[0] === 'og' && r[1] === 620)![2] = 'RC'; // CR déclaré RC
    bad.find((r) => r[0] === 'og' && r[1] === 1)![3] = 'H'; // Easy déclaré Hard
    bad.find((r) => r[0] === 'og' && r[1] === 2)![6] = 'F'; // réponse impossible
    bad.find((r) => r[0] === 'og' && r[1] === 408)![6] = 'A'; // TPA avec corrigé
    bad.push(['og', 802, 'CR', 'H', 'n', 'f', 'A', 1]); // hors livre
    bad.push([...bad.find((r) => r[0] === 'og' && r[1] === 3)!]); // référence en double
    const { report } = build(bad, passages);
    const reasons = report.rejected.map((r) => `${r.ref ?? ''} ${r.reason}`).join('\n');
    expect(report.rejected).toHaveLength(6);
    expect(reasons).toMatch(/og:620 type RC ≠ CR/);
    expect(reasons).toMatch(/og:1 difficulté H ≠ E/);
    expect(reasons).toMatch(/og:2 bonne réponse invalide/);
    expect(reasons).toMatch(/og:408 une TPA ne doit pas avoir de corrigé/);
    expect(reasons).toMatch(/numéro hors livre : 802/);
    expect(reasons).toMatch(/référence en double/);
  });
});

describe('pack — validation d’un fichier importé', () => {
  const pack = fakePack();

  it('refuse un fichier qui n’est pas un pack', () => {
    expect(validatePack(null).errors[0]).toMatch(/pas un pack/);
    expect(validatePack({ hello: 1 }).errors[0]).toMatch(/format/);
    expect(validatePack({ ...clone(pack), formatVersion: 9 }).errors[0]).toMatch(/Version/);
  });

  it('refuse un pack tronqué en donnant les totaux', () => {
    const p = clone(pack);
    p.questions = p.questions.slice(0, 1200);
    const r = validatePack(p, OFFICIAL);
    expect(r.ok).toBe(false);
    expect(r.read).toBe(1200);
    expect(r.errors.join('\n')).toMatch(/totaux déclarés/);
    expect(r.errors.join('\n')).toMatch(/questions distinctes » : 1200 au lieu de 1297/);
    expect(r.errors.join('\n')).toMatch(/numéro\(s\) manquant\(s\)/);
  });

  it('refuse un doublon non fusionné', () => {
    const p = clone(pack);
    const q = p.questions.find((x) => x.id === 'og:667')!;
    const vr = q.refs.pop()!;
    p.questions.push({ ...q, id: vr.ref, refs: [vr] });
    expect(validatePack(p, null).errors.join('\n')).toMatch(/Doublon non fusionné : og:667 et vr:155/);
  });

  it('refuse un erratum non appliqué', () => {
    const p = clone(pack);
    p.questions.find((x) => x.id === 'vr:286')!.refs[0]!.key = 'B';
    expect(validatePack(p, null).errors.join('\n')).toMatch(/Erratum non appliqué : vr:286/);
  });

  it('refuse une référence en double ou une réponse invalide', () => {
    const p = clone(pack);
    p.questions[1]!.refs[0]!.key = 'Z' as never;
    p.questions[2]!.refs[0]!.ref = p.questions[3]!.refs[0]!.ref;
    const errs = validatePack(p, null).errors.join('\n');
    expect(errs).toMatch(/bonne réponse invalide/);
    expect(errs).toMatch(/numéro ou référence invalide/);
  });
});

// Vrai pack : seulement sur le poste qui a import/atelier-gmat.html (jamais en CI).
const ATELIER = join(__dirname, '..', 'import', 'atelier-gmat.html');
describe.skipIf(!existsSync(ATELIER))('pack — vrai fichier de l’atelier (local)', () => {
  it('passe tous les contrôles officiels', () => {
    const { rows, passages } = parseAtelierHtml(readFileSync(ATELIER, 'utf8'));
    const { pack, report } = build(rows, passages);
    expect(report.rejected).toEqual([]);
    expect(report.read).toBe(1298);
    const v = validatePack(pack, OFFICIAL);
    expect(v.errors).toEqual([]);
    expect(pack.counts).toEqual(OFFICIAL.counts);
    // Doublons : une entrée, deux références (les réponses peuvent différer d'un livre à l'autre).
    expect(pack.questions.find((q) => q.id === 'og:667')!.refs.map((r) => r.ref)).toEqual(['og:667', 'vr:155']);
    expect(pack.questions.find((q) => q.id === 'og:741')!.refs.map((r) => r.ref)).toEqual(['og:741']);
    expect(pack.questions.find((q) => q.id === 'vr:239')!.refs.map((r) => r.ref)).toEqual(['vr:239']);
    expect(pack.questions.find((q) => q.id === 'vr:286')!.refs[0]!.key).toBe('E');
  });
});
