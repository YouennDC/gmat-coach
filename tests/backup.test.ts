import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { addAttempt, deleteMock, getLogEntries, importPack, openCoachDb, readAllData, saveMockAndDecision, syncLogDb, writeAllData } from '../src/db/db';
import { buildBackup, countersOf, emptyData, mergeData, readBackup, type BackupData } from '../src/domain/backup';
import { importAtelierProgress, importLogCsv, logKey, parseCsv, parseDate } from '../src/domain/imports';
import type { Decision, Mock } from '../src/domain/mocks';
import { defaultPlanState } from '../src/domain/schedule';
import type { Attempt } from '../src/domain/session';
import { defaultSettings } from '../src/domain/settings';
import { fakePack } from './fixtures/fakeAtelier';

const settings = defaultSettings(new Date('2026-11-30T12:00:00Z'));
const info = (ref: string) => ({ notion: `Notion ${ref}`, family: 'fam' });
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

const HEADER = 'Date,Livre,N°,Section,Type,Notion,Résultat,Cause,Temps (min),Ce qui a cassé,Correction / règle,J+3 fait,J+10 fait';

describe('CSV du carnet (Google Sheet, référence unique)', () => {
  it('lecteur CSV : BOM, guillemets, virgules dans un champ, séparateur « ; »', () => {
    expect(parseCsv('﻿a,b\n"x, y","il a dit ""non"""\n')).toEqual([['a', 'b'], ['x, y', 'il a dit "non"']]);
    expect(parseCsv('a;b;c\r\n1;2;3')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
    expect(parseDate('28/11/2026')).toBe('2026-11-28');
    expect(parseDate('2026-11-28')).toBe('2026-11-28');
    expect(parseDate('31/02/2026')).toBeNull();
  });

  it('ton fichier tel qu’exporté : 10 lignes vides ignorées, rien d’importé, rien de rejeté', () => {
    const csv = `﻿${HEADER}\n` + ',,,,,,,,,,,FALSE,FALSE\n'.repeat(10);
    const { entries, report } = importLogCsv(csv, [], info);
    expect(report).toMatchObject({ read: 0, imported: 0, empty: 10, duplicates: 0, rejected: [] });
    expect(entries).toEqual([]);
  });

  it('import, dédoublonnage livre + n° + date, rejets avec raison', () => {
    const csv = [
      HEADER,
      '28/11/2026,OG 2024-2025,620,Verbal,Critical Reasoning,Argument,Faux,Piège,"2,5",Conclusion ratée,Souligner la conclusion,TRUE,FALSE',
      '28/11/2026,OG,620,Verbal,CR,Argument,Faux,Lecture,2,doublon même jour,,FALSE,FALSE', // doublon livre + n° + date
      '29/11/2026,OG,620,Verbal,CR,Argument,Juste au hasard,,1,,,FALSE,FALSE', // autre date : gardée
      '29/11/2026,Verbal Review 2025-2026,239,Verbal,CR,,Faux,Concept,3,,,FALSE,FALSE',
      '30/11/2026,Entraîneur,,Quant,Problem Solving,Calcul mental — Carrés,Faux,,"0,3",37² → 1 269,,FALSE,FALSE',
      '29/11/2026,OG,999,Verbal,CR,,Faux,,1,,,FALSE,FALSE', // hors livre
      'hier,OG,621,Verbal,CR,,Faux,,1,,,FALSE,FALSE', // date illisible
      '29/11/2026,OG,622,Verbal,CR,,Raté,,1,,,FALSE,FALSE', // résultat inconnu
    ].join('\n');
    const { entries, report } = importLogCsv(csv, [], info);
    expect(report.read).toBe(8);
    expect(report.imported).toBe(4);
    expect(report.duplicates).toBe(1);
    expect(report.rejected.map((r) => r.line)).toEqual([7, 8, 9]);
    expect(report.rejected[0]!.reason).toMatch(/hors du livre/);
    const e620 = entries.find((e) => e.ref === 'og:620' && e.date === '2026-11-28')!;
    expect(e620).toMatchObject({ result: 'Faux', cause: 'Piège', minutes: 2.5, rule: 'Souligner la conclusion', j3DoneAt: '2026-12-01', j10DoneAt: null, source: 'official' });
    expect(entries.find((e) => e.ref === 'vr:239')!.questionId).toBe('vr:239'); // pas un doublon (décision du 3/12)
    const trainer = entries.find((e) => e.book === 'Entraîneur')!;
    expect(trainer).toMatchObject({ source: 'generated', ref: '', notion: 'Calcul mental — Carrés' });
  });

  it('double import : aucun doublon ; une ligne déjà créée par l’appli (même livre + n° + date) n’est pas réimportée', () => {
    const csv = [HEADER, '28/11/2026,OG,620,Verbal,CR,,Faux,,2,,,FALSE,FALSE'].join('\n');
    const first = importLogCsv(csv, [], info);
    const second = importLogCsv(csv, first.entries, info);
    expect(second.report).toMatchObject({ imported: 0, duplicates: 1 });
    expect(first.entries[0]!.id).toBe(importLogCsv(csv, [], info).entries[0]!.id); // identifiant stable
    const appEntry = { ...first.entries[0]!, id: 'log-app' };
    expect(logKey(appEntry)).toBe(logKey(first.entries[0]!));
    expect(importLogCsv(csv, [appEntry], info).report.duplicates).toBe(1);
  });

  it('CSV de l’atelier ou de l’entraîneur (« ; », 11 colonnes) : même lecteur', () => {
    const csv = '﻿"Date";"Livre";"N°";"Section";"Type";"Notion";"Résultat";"Cause";"Temps (min)";"Ce qui a cassé";"Correction / règle"\r\n"28/11/2026";"OG 2024-2025";"625";"Verbal";"Critical Reasoning";"Argument";"Juste mais lent";"Temps";"3,4";"";""';
    const { entries, report } = importLogCsv(csv, [], info);
    expect(report.imported).toBe(1);
    expect(entries[0]).toMatchObject({ ref: 'og:625', result: 'Juste mais lent', cause: 'Temps', minutes: 3.4 });
  });

  it('refuse un fichier qui n’est pas un carnet', () => {
    expect(importLogCsv('a,b,c\n1,2,3', [], info).report.rejected[0]!.reason).toMatch(/En-tête attendu/);
  });
});

describe('progression de l’atelier : tentatives seulement, aucune ligne de carnet', () => {
  const json = {
    done: {
      'og:620': { r: 'faux', t: 95, a: 'B', d: '2026-11-28' },
      'og:621': { r: 'ok', t: 80, a: 'C', d: '2026-11-28' },
      'og:667': { r: 'hasard', t: 60, a: 'B', d: '2026-11-28' },
      'vr:155': { r: 'hasard', t: 60, a: 'B', d: '2026-11-28', dup: 'og:667' },
      'og:408': { r: 'lent', t: 200, a: 'J', d: '2026-11-28' },
      'og:999': { r: 'ok', t: 1, a: 'A', d: '2026-11-28' },
      'og:622': { r: 'ok', t: 1, a: 'A' },
    },
    sessions: [],
  };

  it('importe, ignore le miroir d’un doublon, rejette avec raison', () => {
    const { attempts, report } = importAtelierProgress(json, new Set(), settings);
    expect(report).toMatchObject({ read: 7, imported: 4, duplicates: 1 });
    expect(report.rejected.map((r) => r.reason)).toEqual(['og:999 : référence inconnue', 'og:622 : date absente ou invalide']);
    expect(attempts.find((a) => a.ref === 'og:620')).toMatchObject({ correct: false, status: 'faux', localDate: '2026-11-28', source: 'atelier', answer: 'B' });
    expect(attempts.find((a) => a.ref === 'og:408')).toMatchObject({ correct: true, status: 'lent', answer: null }); // TPA
    expect(importAtelierProgress(json, new Set(attempts.map((a) => a.id)), settings).report.imported).toBe(0); // double import
  });

  it('ta progression réelle (vide) : rien à importer, aucune erreur', () => {
    const { report } = importAtelierProgress({ done: {}, sessions: [], rule: {}, cfg: {} }, new Set(), settings);
    expect(report).toMatchObject({ read: 0, imported: 0, rejected: [] });
  });

  it('aucune ligne de carnet, même pour une réponse fausse ou devinée', async () => {
    const db = await openCoachDb();
    await importPack(db, fakePack());
    for (const a of importAtelierProgress(json, new Set(), settings).attempts) await addAttempt(db, a);
    expect(await syncLogDb(db, settings)).toBe(0);
    expect(await getLogEntries(db)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Sauvegarde et fusion
// ---------------------------------------------------------------------------

const att = (id: string, q = 'og:620'): Attempt => ({
  id, questionId: q, ref: q, sessionId: 's', at: '2026-12-01T08:00:00Z', localDate: '2026-12-01', answer: 'A',
  correct: false, guessed: false, seconds: 60, targetSec: 117, status: 'faux', type: 'CR', diff: 'E',
});
const mock = (id: string, total: number, updatedAt: string): Mock => ({
  id, n: 1, date: '2026-12-12', total, quant: 80, verbal: 80, di: 80, order: ['Quant', 'DI', 'Verbal'], notes: '', updatedAt,
});
const decision = (id: string, mockId: string, at: string): Decision => ({
  id, mockId, n: 1, total: 605, proposal: { kind: 'keep-feb', title: 't', detail: '', asksPriority: false }, priority: null, alerts: [],
  shift: null, shiftApplied: false, status: 'pending', createdAt: at,
});
const data = (over: Partial<BackupData>): BackupData => ({ ...emptyData(), ...over });

describe('fusion entre appareils', () => {
  it('tentatives : union (ajout seul) ; ailleurs, la modification la plus récente l’emporte', () => {
    const local = data({ attempts: [att('a1'), att('a2')], mocks: [mock('m1', 605, '2026-12-12T10:00:00Z')] });
    const other = data({ attempts: [att('a2'), att('a3')], mocks: [mock('m1', 615, '2026-12-12T11:00:00Z')] });
    const { data: d, report } = mergeData(local, other);
    expect(d.attempts.map((a) => a.id).sort()).toEqual(['a1', 'a2', 'a3']);
    expect(d.mocks[0]!.total).toBe(615);
    expect(report.added.tentatives).toBe(1);
    expect(report.updated.mocks).toBe(1);
    // Dans l'autre sens : la version locale plus récente est gardée.
    expect(mergeData(other, local).data.mocks[0]!.total).toBe(615);
  });

  it('effacé sur l’iPad, présent dans une sauvegarde du téléphone : ne revient pas', () => {
    // Le téléphone a le mock 1 (modifié à 10 h). L'iPad l'avait aussi, puis l'a effacé à 12 h.
    const phone = data({ mocks: [mock('m1', 605, '2026-12-12T10:00:00Z')], decisions: [decision('d1', 'm1', '2026-12-12T10:00:00Z')] });
    const ipad = data({
      tombstones: [
        { id: 'mocks:m1', store: 'mocks', key: 'm1', deletedAt: '2026-12-12T12:00:00Z' },
        { id: 'decisions:d1', store: 'decisions', key: 'd1', deletedAt: '2026-12-12T12:00:00Z' },
      ],
    });
    // Import sur l'iPad de la sauvegarde du téléphone : le mock ne revient pas.
    const onIpad = mergeData(ipad, phone);
    expect(onIpad.data.mocks).toEqual([]);
    expect(onIpad.data.decisions).toEqual([]);
    expect(onIpad.report.keptErased).toBe(2);
    // Import sur le téléphone de la sauvegarde de l'iPad : l'effacement s'y propage.
    const onPhone = mergeData(phone, ipad);
    expect(onPhone.data.mocks).toEqual([]);
    expect(onPhone.report.erased.mocks).toBe(1);
    expect(onPhone.data.tombstones).toHaveLength(2);
  });

  it('modifié APRÈS l’effacement sur l’autre appareil : la modification l’emporte', () => {
    const ipad = data({ tombstones: [{ id: 'mocks:m1', store: 'mocks', key: 'm1', deletedAt: '2026-12-12T12:00:00Z' }] });
    const phone = data({ mocks: [mock('m1', 625, '2026-12-12T13:00:00Z')] });
    expect(mergeData(ipad, phone).data.mocks.map((m) => m.total)).toEqual([625]);
  });

  it('double import de la même sauvegarde : aucun changement', () => {
    const local = data({ attempts: [att('a1')] });
    const other = data({ attempts: [att('a2')], mocks: [mock('m1', 605, '2026-12-12T10:00:00Z')] });
    const once = mergeData(local, other).data;
    const twice = mergeData(once, other);
    expect(twice.data).toEqual(once);
    expect(twice.report).toEqual({ added: {}, updated: {}, erased: {}, keptErased: 0 });
  });

  it('aller-retour sans perte par la base (lecture → sauvegarde → import sur un 2e appareil)', async () => {
    const a = await openCoachDb('appareil-a');
    await addAttempt(a, att('a1'));
    await addAttempt(a, att('a2', 'og:621'));
    await saveMockAndDecision(a, mock('m1', 605, '2026-12-12T10:00:00Z'), decision('d1', 'm1', '2026-12-12T10:00:00Z'));
    await saveMockAndDecision(a, mock('m2', 615, '2026-12-12T10:00:00Z'), decision('d2', 'm2', '2026-12-12T10:00:00Z'));
    await deleteMock(a, 'm2', new Date('2026-12-12T11:00:00Z'));
    const backup = JSON.parse(JSON.stringify(buildBackup(await readAllData(a), 6, 'a')));
    const read = readBackup(backup, 6);
    expect(read.ok).toBe(true);
    const b = await openCoachDb('appareil-b');
    const merged = mergeData(await readAllData(b), (read as { backup: { data: BackupData } }).backup.data).data;
    await writeAllData(b, merged);
    expect(countersOf(await readAllData(b))).toEqual(countersOf(await readAllData(a)));
    expect((await readAllData(b)).tombstones.map((t) => t.id).sort()).toEqual(['decisions:d2', 'mocks:m2']);
  });
});

describe('lecture d’une sauvegarde', () => {
  it('refuse un autre fichier ou une version plus récente', () => {
    expect(readBackup({ hello: 1 }, 6)).toMatchObject({ ok: false });
    expect(readBackup({ format: 'gmat-coach-backup', schemaVersion: 7, data: {} }, 6)).toMatchObject({ ok: false, error: expect.stringMatching(/plus récente/) });
    expect(readBackup({ format: 'gmat-coach-backup', schemaVersion: 6, data: { attempts: 'x' } }, 6)).toMatchObject({ ok: false });
  });

  it('migre une sauvegarde d’une version antérieure (schéma 3 : sans carnet, mocks ni effacements)', () => {
    const old = {
      format: 'gmat-coach-backup',
      backupVersion: 1,
      schemaVersion: 3,
      exportedAt: '2026-12-01T08:00:00Z',
      deviceId: 'x',
      data: {
        attempts: [att('a1')],
        sessions: [],
        plan: { id: 'plan', scenario: 'undecided', rebaseOn: '2026-11-28', cutRefs: [], cutItems: [], doneItems: {}, log: [], updatedAt: '2026-12-01T08:00:00Z' },
        settings: { id: 'settings', targetSec: { PS: 120 } },
      },
    };
    const r = readBackup(old, 6);
    expect(r.ok).toBe(true);
    const d = (r as { backup: { data: BackupData } }).backup.data;
    expect(d.logEntries).toEqual([]);
    expect(d.mocks).toEqual([]);
    expect(d.tombstones).toEqual([]);
    expect(d.plan).toMatchObject({ reserveRefs: [], arbiterMock3: false, overflowAck: 0 });
    expect(d.plan).toMatchObject({ ...defaultPlanState(), rebaseOn: '2026-11-28', updatedAt: '2026-12-01T08:00:00Z' });
    expect(d.settings!.targetSec).toMatchObject({ PS: 120, CR: 117 });
    expect(d.settings!.schoolPriority).toBeNull();
  });
});
