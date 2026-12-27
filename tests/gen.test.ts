import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { closestFloor, MAX_OPTION_ERROR, solveGI, uniqueAnswer, validateGI } from '../src/gen/gi';
import { generateGI, GI4_FAMILIES, gi4Disagreements } from '../src/gen/gi4';
import { composeGenerated, generatedSplit, genLabel, gradeGenerated, isComplete, isGenRef, parseGenRef, partsOf, partsRight, regenerate } from '../src/gen/index';
import { checkItem, generateMSRSet, MSR_PLANS_V2, msrQuestion, type MSRSet } from '../src/gen/msr';
import { checkMSRSet } from '../src/gen/msr-check';
import { DS_FAMILIES, DS_OPTIONS, generateDS } from '../src/gen/ds';
import { checkDS } from '../src/gen/ds-check';
import { generateTPA, TPA_FAMILIES } from '../src/gen/tpa';
import { checkTPA, evalExpr } from '../src/gen/tpa-check';
import { refLabel } from '../src/domain/books';
import { targetFor } from '../src/domain/session';
import { rng } from '../src/gen/rng';
import { requiredMargin, solveTA, validateTA } from '../src/gen/ta';
import { generateTA, TA2_LEVELS, ta2Diagnostics } from '../src/gen/ta2';
import { NAMED_ERRORS, type Chart, type GIQuestion, type TAQuestion } from '../src/gen/types';
import { doneMap } from '../src/db/db';
import { pending, syncLog } from '../src/domain/log';
import { adviseGenerators, genGroupsOf, groupsOf, type Attempt } from '../src/domain/session';
import { defaultSettings } from '../src/domain/settings';

const PER_LEVEL = 2000; // 5 niveaux × 2 000 = 10 000 instances par modèle
const seedOf = (L: number, i: number) => (i * 7919 + L * 104729) >>> 0;

describe('générateur pseudo-aléatoire à graine', () => {
  it('même graine → même suite ; graines différentes → suites différentes', () => {
    const a = rng(42);
    const b = rng(42);
    const c = rng(43);
    const sa = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 5 }, () => c.next())).not.toEqual(sa);
    const r = rng(7);
    for (let i = 0; i < 1000; i++) {
      const x = r.int(3, 9);
      expect(x >= 3 && x <= 9 && Number.isInteger(x)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Table Analysis : 10 000 instances
// ---------------------------------------------------------------------------

describe('Table Analysis — 10 000 instances', () => {
  const all: TAQuestion[] = [];
  let ms = 0;
  for (let L = 1; L <= 5; L++) {
    for (let i = 1; i <= PER_LEVEL; i++) {
      const t0 = performance.now();
      const g = generateTA(L, seedOf(L, i));
      ms += performance.now() - t0;
      if (g) all.push(g.q);
    }
  }

  it('chaque graine produit une question (aucun échec)', () => {
    expect(all).toHaveLength(5 * PER_LEVEL);
  });

  it('validée, résolue par le résolveur indépendant, marge ≥ 1 unité affichée sur chaque affirmation', () => {
    for (const q of all) {
      expect(validateTA(q).ok, `${q.id} : ${validateTA(q).problems.join(' ; ')}`).toBe(true);
      expect(q.rows.length).toBeGreaterThanOrEqual(6);
      expect(q.rows.length).toBeLessThanOrEqual(15);
      for (const s of q.statements) {
        const v = solveTA(q, s.spec);
        expect(v.invalid).toBeUndefined();
        expect(v.truth).toBe(s.answer);
        expect(v.margin).toBeGreaterThanOrEqual(requiredMargin(s.spec));
        expect(s.trap in NAMED_ERRORS).toBe(true);
        expect(s.explanation.length).toBeGreaterThan(10);
      }
    }
  });

  it('rejouable à l’identique depuis son identifiant', () => {
    for (const q of all.filter((_, i) => i % 10 === 0)) expect(regenerate(q.id)).toEqual(q);
  });

  it('pas de doublons (< 0,5 %) et vrai/faux équilibré (35–65 %)', () => {
    const keys = new Set(all.map((q) => JSON.stringify([q.rows, q.statements.map((s) => s.text)])));
    expect(1 - keys.size / all.length).toBeLessThan(0.005);
    const st = all.flatMap((q) => q.statements);
    const trueShare = st.filter((s) => s.answer).length / st.length;
    expect(trueShare).toBeGreaterThan(0.35);
    expect(trueShare).toBeLessThan(0.65);
    for (const q of all) expect(new Set(q.statements.map((s) => s.text)).size).toBe(3);
  });

  it('chaque niveau : au moins 5 familles, toutes utilisées, de plus en plus d’opérations', () => {
    let steps = 0;
    for (let L = 1; L <= 5; L++) {
      const { families, steps: s } = TA2_LEVELS[L]!;
      expect(families.length).toBeGreaterThanOrEqual(5);
      expect(s).toBeGreaterThanOrEqual(steps);
      steps = s;
      const qs = all.filter((q) => q.level === L);
      const own = (q: TAQuestion) => q.statements.filter((x) => (families as string[]).includes(x.family!)).length;
      // La troisième vient du niveau précédent (rarement deux, si le tableau ne permet pas mieux).
      expect(qs.filter((q) => own(q) >= (L === 1 ? 3 : 2)).length / qs.length, `niveau ${L}`).toBeGreaterThan(0.97);
      for (const f of families) expect(qs.filter((q) => q.statements.some((x) => x.family === f)).length, `niveau ${L}, ${f}`).toBeGreaterThan(PER_LEVEL / 10);
      for (const q of qs) expect(new Set(q.statements.map((x) => x.family)).size).toBe(3);
    }
    expect(steps).toBe(4);
    expect(new Set(all.map((q) => q.format))).toEqual(new Set(['yes-no', 'true-false', 'consistent']));
    expect(all.filter((q) => q.level <= 3).every((q) => q.format !== 'consistent')).toBe(true);
    expect(new Set(all.map((q) => q.context)).size).toBe(12);
  });

  it('aucune famille ne se devine : 35 à 70 % de vrai ; l’erreur visée fait échouer dans plus de 80 % des cas', () => {
    const st = all.flatMap((q) => q.statements);
    for (const f of new Set(st.map((s) => s.family))) {
      const mine = st.filter((s) => s.family === f);
      const t = mine.filter((s) => s.answer).length / mine.length;
      expect(t, f).toBeGreaterThan(0.35);
      expect(t, f).toBeLessThan(0.7);
    }
    expect(st.filter((s) => s.trapFlips).length / st.length).toBeGreaterThan(0.8);
  });

  it('la réponse du générateur n’est jamais contredite par le résolveur', () => {
    ta2Diagnostics();
    for (let i = 0; i < 1000; i++) generateTA(1 + (i % 5), i * 7);
    expect(Object.keys(ta2Diagnostics()).filter((k) => k.includes('CONTREDITE'))).toEqual([]);
  });

  it('version 1 : contenu figé (empreinte calculée avec le code d’avant la v2) et rejouable', () => {
    const h = createHash('sha256');
    for (let i = 1; i <= 500; i++) {
      const q = generateTA(1 + (i % 5), seedOf(1 + (i % 5), i), 20, 1)!.q;
      h.update(JSON.stringify(q));
      if (i % 50 === 0) expect(regenerate(q.id)).toEqual(q);
    }
    expect(h.digest('hex').slice(0, 16)).toBe('97066f9c380e364a');
  });

  it('séance générée : ni scénario ni famille repris de la question TA précédente (sauf rare exception)', () => {
    let repeats = 0;
    let pairs = 0;
    for (let k = 0; k < 60; k++) {
      const r = rng(k);
      const qs = composeGenerated(['TA'], 6, () => 1 + (k % 5), () => r.int(0, 2 ** 31)).map((id) => regenerate(id) as TAQuestion);
      for (let i = 1; i < qs.length; i++) {
        pairs++;
        if (qs[i]!.context === qs[i - 1]!.context) repeats++;
      }
    }
    expect(repeats / pairs).toBeLessThan(0.05);
  });

  it('rapide : moins de 5 ms par question en moyenne', () => {
    expect(ms / all.length).toBeLessThan(5);
  });
});

describe('Table Analysis — rejets voulus', () => {
  const base = generateTA(3, 12345)!.q;

  it('égalité de rang : affirmation rejetée', () => {
    const rows = base.rows.map((r) => [...r]);
    rows[1]![0] = rows[0]![0]!; // deux lignes à égalité dans la colonne 0
    const v = solveTA({ rows, columns: base.columns }, { op: 'rank-top', col: 0, row: 0, k: 3 });
    expect(v.invalid).toMatch(/égalité/);
  });

  it('marge inférieure à l’unité affichée : la question est refusée', () => {
    const col = 0;
    const sorted = base.rows.map((r) => r[col]!).sort((a, b) => a - b);
    const n = sorted.length;
    const m = n % 2 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;
    const u = 10 ** -base.columns[col]!.decimals;
    const q: TAQuestion = {
      ...base,
      statements: [
        { ...base.statements[0]!, text: 'close', spec: { op: 'median-gt', col, t: m - u / 2 }, answer: true },
        base.statements[1]!,
        base.statements[2]!,
      ],
    };
    expect(validateTA(q).problems.join()).toMatch(/marge .* trop faible/);
  });

  it('affirmation « Every … » sans au moins 2 lignes concernées : rejetée (vide)', () => {
    const v = solveTA(base, { op: 'all-imply', if: { col: 0, cmp: '>', t: 1e9 }, then: { col: 1, cmp: '>', t: 0 } });
    expect(v.invalid).toMatch(/vide/);
  });
});

// ---------------------------------------------------------------------------
// Graphics Interpretation : 10 000 instances
// ---------------------------------------------------------------------------

describe('Graphics Interpretation — 10 000 instances', () => {
  const all: GIQuestion[] = [];
  let ms = 0;
  for (let L = 1; L <= 5; L++) {
    for (let i = 1; i <= PER_LEVEL; i++) {
      const t0 = performance.now();
      const g = generateGI(L, seedOf(L, i));
      ms += performance.now() - t0;
      if (g) all.push(g.q);
    }
  }

  it('chaque graine produit une question (aucun échec)', () => {
    expect(all).toHaveLength(5 * PER_LEVEL);
  });

  it('deux menus validés : une seule bonne option avec la tolérance de lecture ; chaque mauvaise option = une erreur nommée', () => {
    for (const q of all) {
      expect(validateGI(q).ok, `${q.id} : ${validateGI(q).problems.join(' ; ')}`).toBe(true);
      for (const b of q.blanks) {
        const v = solveGI(q.chart, b.spec);
        expect(v.invalid).toBeUndefined();
        expect(uniqueAnswer(b, v)).toBe(b.answer);
        expect(new Set(b.options).size).toBe(b.options.length);
        expect(b.options.length).toBeGreaterThanOrEqual(3);
        b.errors.forEach((e, i) => (i === b.answer ? expect(e).toBeNull() : expect(e && e in NAMED_ERRORS).toBe(true)));
        if (b.match === 'closest') {
          // La bonne option garde une avance ≥ 2 × l'incertitude de lecture sur toutes les autres.
          const d = b.values.map((x) => Math.abs(x - v.value));
          for (let k = 0; k < d.length; k++) if (k !== b.answer) expect(d[k]! - d[b.answer]!).toBeGreaterThanOrEqual(closestFloor(v) - 1e-9);
        }
        expect(b.explanation.length).toBeGreaterThan(10);
      }
    }
  });

  it('rejouable à l’identique depuis son identifiant', () => {
    for (const q of all.filter((_, i) => i % 10 === 0)) expect(regenerate(q.id)).toEqual(q);
  });

  it('pas de doublons (< 0,5 %) ; cinq types de graphiques, dont barres empilées et camembert', () => {
    const keys = new Set(all.map((q) => JSON.stringify([q.chart, q.blanks.map((b) => b.text)])));
    expect(1 - keys.size / all.length).toBeLessThan(0.005);
    const types = new Set(all.map((q) => q.chart.type));
    expect(types).toEqual(new Set(['bar', 'stacked', 'line', 'scatter', 'pie']));
    for (const t of ['bar', 'stacked', 'line', 'scatter', 'pie']) expect(all.filter((q) => q.chart.type === t).length).toBeGreaterThan(500);
  });

  it('chaque niveau : au moins 5 familles, toutes utilisées ; jusqu’à quatre opérations au niveau 5', () => {
    for (let L = 1; L <= 5; L++) {
      const mine = GI4_FAMILIES.filter((f) => f.levels.includes(L));
      expect(mine.length).toBeGreaterThanOrEqual(5);
      const qs = all.filter((q) => q.level === L);
      for (const f of mine) expect(qs.filter((q) => q.blanks.some((b) => b.family === f.name)).length, `niveau ${L}, ${f.name}`).toBeGreaterThan(PER_LEVEL / 50);
      for (const q of qs) {
        const levels = q.blanks.map((b) => GI4_FAMILIES.find((f) => f.name === b.family)!.levels);
        expect(q.blanks[0].family).not.toBe(q.blanks[1].family);
        expect(levels.some((x) => x.includes(L))).toBe(true);
        expect(levels.every((x) => x.includes(L) || x.includes(L - 1))).toBe(true);
      }
    }
    const steps = (L: number) => Math.max(...GI4_FAMILIES.filter((f) => f.levels.includes(L)).map((f) => f.steps));
    expect(steps(1)).toBe(1);
    expect(steps(5)).toBe(4);
  });

  it('le générateur et le résolveur ne se contredisent jamais ; en moyenne, plus d’une étape ratée par menu', () => {
    gi4Disagreements();
    for (let i = 0; i < 1000; i++) generateGI(1 + (i % 5), i * 7);
    expect(gi4Disagreements()).toEqual([]);
    const menus = all.flatMap((q) => q.blanks).filter((b) => b.match === 'closest');
    const named = menus.flatMap((b) => b.errors).filter((e) => e && e !== 'misread-scale').length;
    expect(named / menus.length).toBeGreaterThan(1.7);
  });

  it('niveaux 3+ : pièges d’échelle (axe ne partant pas de zéro, unités en milliers) présents', () => {
    const hard = all.filter((q) => q.level >= 3 && q.chart.type !== 'scatter' && q.chart.type !== 'pie');
    expect(hard.some((q) => q.chart.yMin > 0)).toBe(true);
    expect(hard.some((q) => q.chart.unit.startsWith('thousands'))).toBe(true);
    expect(all.filter((q) => q.level <= 2 && q.chart.type !== 'scatter').every((q) => q.chart.yMin === 0)).toBe(true);
  });

  it('distracteur « oubli de l’unité (milliers) » présent aux niveaux 3 à 5', () => {
    const rate = (L: number) => {
      const qs = all.filter((q) => q.level === L);
      return qs.filter((q) => q.blanks.some((b) => b.errors.includes('units'))).length / qs.length;
    };
    for (const L of [3, 4, 5]) expect(rate(L), `niveau ${L}`).toBeGreaterThan(0.03);
    expect(rate(1) + rate(2)).toBe(0); // pas d'axe en milliers aux niveaux 1–2
    // L'option « units » est la valeur lue sans le × 1 000 (affichée telle quelle, jamais arrondie à 0).
    for (const q of all.filter((x) => x.level >= 3)) {
      for (const b of q.blanks) {
        const k = b.errors.indexOf('units');
        if (k < 0) continue;
        expect(q.chart.unit.startsWith('thousands')).toBe(true);
        expect(b.values[k]).toBeGreaterThan(0);
        expect(b.values[k]! * 100).toBeLessThan(b.values[b.answer]!); // ordre de grandeur : ≈ 1 000 fois plus petit
      }
    }
  });

  it('questions GI créées avant la correction (identifiant v1) : rejouées à l’identique, sans « units »', () => {
    for (let i = 0; i < 300; i++) {
      const L = 3 + (i % 3);
      const v1 = generateGI(L, seedOf(L, i), 20, 1)!.q;
      expect(v1.id).toMatch(/^gen:gi:1:/);
      expect(regenerate(v1.id)).toEqual(v1);
      expect(v1.blanks.some((b) => b.errors.includes('units'))).toBe(false);
    }
    expect(generateGI(3, 1)!.q.id).toMatch(/^gen:gi:4:/);
  });

  it('menus « approximately » (v3) : la bonne option est à moins de 10 % de la vraie valeur, et pas toujours au même rang', () => {
    const ranks = [0, 0, 0, 0];
    for (const q of all) {
      for (const b of q.blanks.filter((x) => x.match === 'closest')) {
        const v = solveGI(q.chart, b.spec).value;
        expect(Math.abs(b.values[b.answer]! - v) / v, `${q.id} : ${b.options[b.answer]} pour ${v}`).toBeLessThanOrEqual(MAX_OPTION_ERROR + 1e-9);
        ranks[b.answer]!++;
        if (b.spec.op === 'stack-share' || b.spec.op === 'pie-share') expect(Math.max(...b.values)).toBeLessThan(100);
      }
    }
    const total = ranks.reduce((s, x) => s + x, 0);
    for (const n of ranks) expect(n / total).toBeGreaterThan(0.05);
    expect(Math.max(...ranks) / total).toBeLessThan(0.55);
  });

  it('nuages (v3) : aucun point superposé, tous les points annoncés sont visibles', () => {
    const scatters = all.filter((q) => q.chart.type === 'scatter');
    expect(scatters.length).toBeGreaterThan(500);
    for (const q of scatters) expect(new Set(q.chart.points!.map(String)).size, q.id).toBe(q.chart.points!.length);
  });

  it('versions 1 à 3 : contenu figé (empreintes calculées avec le code d’avant)', () => {
    const print = (version: number) => {
      const h = createHash('sha256');
      for (let i = 1; i <= 500; i++) h.update(JSON.stringify(generateGI(1 + (i % 5), seedOf(1 + (i % 5), i), 20, version)!.q));
      return h.digest('hex').slice(0, 16);
    };
    expect(print(1)).toBe('359c348b0358c332');
    expect(print(2)).toBe('73d928b730389c92');
    expect(print(3)).toBe('de193a5dd6dead21');
  });

  it('rapide : moins de 5 ms par question en moyenne', () => {
    expect(ms / all.length).toBeLessThan(5);
  });
});

describe('Graphics Interpretation — rejets voulus', () => {
  const chart: Chart = {
    type: 'bar',
    title: 't',
    categories: ['a', 'b', 'c'],
    series: [{ name: 's', values: [20, 40, 60] }],
    xLabel: '',
    yLabel: '',
    yMin: 0,
    yMax: 80,
    yStep: 20,
    unit: 'units',
    readTol: 5,
  };

  it('valeur sur le seuil (ou à moins d’une tolérance) : comptage rejeté', () => {
    expect(solveGI(chart, { op: 'count-above', s: 0, t: 40 }).invalid).toBeDefined();
    expect(solveGI(chart, { op: 'count-above', s: 0, t: 43 }).invalid).toBeDefined(); // à 3 < 5 de 40
    expect(solveGI(chart, { op: 'count-above', s: 0, t: 50 })).toMatchObject({ value: 1 });
  });

  it('options trop serrées pour l’incertitude de lecture : pas de réponse unique', () => {
    const v = solveGI(chart, { op: 'ratio', a: [0, 0], b: [0, 1] }); // 50 % ± 37,5 (lecture à ±5)
    expect(uniqueAnswer({ match: 'closest', values: [45, 50, 55, 60] }, v)).toBeNull();
    expect(uniqueAnswer({ match: 'closest', values: [50, 150, 250] }, v)).toBe(0);
  });
});

describe('intégration : carnet, statistiques séparées, niveau automatique', () => {
  const settings = defaultSettings(new Date('2026-12-02T12:00:00Z'));
  const q = generateTA(3, 777)!.q;
  const att = (over: Partial<Attempt> = {}): Attempt => ({
    id: `g${Math.random()}`,
    questionId: q.id,
    ref: q.id,
    sessionId: 's',
    at: '2026-12-18T08:00:00Z',
    localDate: '2026-12-18',
    answer: null,
    correct: false,
    guessed: false,
    seconds: 90,
    targetSec: 135,
    status: 'faux',
    type: 'TA',
    diff: 'M',
    source: 'generated',
    level: 3,
    response: { kind: 'TA', answers: [true, true, true] },
    ...over,
  });

  it('erreur sur une question générée : ligne de carnet marquée « générée », J+3 programmé', () => {
    const [e] = syncLog([], [att()], () => undefined, settings);
    expect(e).toMatchObject({ source: 'generated', ref: q.id, book: 'Générateur', section: 'DI', type: 'TA', family: 'TA' });
    expect(e!.notion).toBe('Table Analysis généré, niveau 3');
    expect(pending(e!)).toEqual({ step: 'J+3', due: '2026-12-21' });
  });

  it('jamais « faites » au sens du plan (statistiques officielles séparées)', () => {
    const m = doneMap([att(), att({ id: 'o1', questionId: 'og:620', ref: 'og:620', source: undefined, type: 'CR', diff: 'E' })]);
    expect([...m.keys()]).toEqual(['og:620']);
    expect(groupsOf([att()]).length + genGroupsOf([att()]).length).toBe(2); // séparés dès le calcul
  });

  it('niveau automatique : 70 % sur 2 séances → niveau suivant ; < 50 % → niveau inférieur ; < 5 questions : rien', () => {
    const g = (acc: number, n = 10) => ({ key: 'TA', n, right: Math.round(acc * n), acc });
    expect(adviseGenerators([g(0.8)], () => [g(0.7)], { TA: 2 }, settings)).toMatchObject([{ type: 'TA', from: 2, to: 3 }]);
    expect(adviseGenerators([g(0.8)], () => [], { TA: 2 }, settings)).toEqual([]); // une seule séance
    expect(adviseGenerators([g(0.4)], () => [], { TA: 2 }, settings)).toMatchObject([{ from: 2, to: 1 }]);
    expect(adviseGenerators([g(0.4)], () => [], { TA: 1 }, settings)).toEqual([]); // déjà au niveau 1
    expect(adviseGenerators([g(0.9)], () => [g(0.9)], { TA: 5 }, settings)).toEqual([]); // déjà au niveau 5
    expect(adviseGenerators([g(0.2, 4)], () => [], { TA: 3 }, settings)).toEqual([]); // moins de 5 questions
  });
});

describe('correction et identifiants', () => {
  it('sans point partiel : juste seulement si tout est juste', () => {
    const ta = generateTA(2, 99)!.q;
    const right = ta.statements.map((s) => s.answer);
    expect(gradeGenerated(ta, { kind: 'TA', answers: right })).toBe(true);
    expect(gradeGenerated(ta, { kind: 'TA', answers: [!right[0], right[1]!, right[2]!] })).toBe(false);
    const gi = generateGI(2, 99)!.q;
    expect(gradeGenerated(gi, { kind: 'GI', answers: [gi.blanks[0].answer, gi.blanks[1].answer] })).toBe(true);
    expect(gradeGenerated(gi, { kind: 'GI', answers: [gi.blanks[0].answer, (gi.blanks[1].answer + 1) % gi.blanks[1].options.length] })).toBe(false);
  });

  it('identifiant « gen:<modèle>:<version>:<niveau>:<graine> »', () => {
    const q = generateTA(4, 2026)!.q;
    expect(isGenRef(q.id)).toBe(true);
    expect(parseGenRef(q.id)).toMatchObject({ model: 'ta', type: 'TA', version: 2, level: 4 });
    expect(parseGenRef('og:620')).toBeNull();
    expect(() => regenerate('gen:ta:99:1:1')).toThrow(/version antérieure/);
  });
});

// ---------------------------------------------------------------------------
// Multi-Source Reasoning (V2.1b)
// ---------------------------------------------------------------------------

const MSR_PER_LEVEL = 10_000; // 10 000 ensembles par niveau (plan 2.1b validé le 3/12)
const tabText = (s: MSRSet) => s.tabs.map((t) => [...(t.meta ?? []), ...t.paragraphs].join('\n')).join('\n');

describe('Multi-Source Reasoning — 10 000 ensembles par niveau', () => {
  for (const L of [1, 2, 3, 4, 5]) {
    it(`niveau ${L} : ensembles valides, texte ↔ données, rejouables, sans doublons`, () => {
      const seen = new Set<string>();
      const kinds = new Map<string, number>();
      const fam = new Map<string, number>();
      let fails = 0;
      let truths = 0;
      let statements = 0;
      let corrections = 0;
      let dup = 0;
      const t0 = performance.now();
      for (let i = 0; i < MSR_PER_LEVEL; i++) {
        const g = generateMSRSet(L, seedOf(L, i));
        if (!g) {
          fails++;
          continue;
        }
        const s = g.set;
        fam.set(s.family, (fam.get(s.family) ?? 0) + 1);
        if (s.hasCorrection) corrections++;
        // Onglets : 2 aux niveaux 1–2, 3 ensuite (hypothèse signalée : 2–3 onglets).
        expect(s.tabs.map((t) => t.id)).toEqual(L <= 2 ? ['table', 'email'] : ['table', 'email', 'policy']);
        // 3 questions, chacune valide ; au moins 2 exigent un 2e onglet.
        expect(s.items).toHaveLength(3);
        for (const it of s.items) {
          expect(checkItem(it)).toBeNull();
          kinds.set(it.kind, (kinds.get(it.kind) ?? 0) + 1);
          for (const e of it.errors) if (e) expect(NAMED_ERRORS[e]).toBeTruthy();
          for (const st of it.statements) {
            expect(NAMED_ERRORS[st.trap]).toBeTruthy();
            statements++;
            if (st.answer) truths++;
          }
        }
        expect(s.items.filter((it) => it.sources.length >= 2).length).toBeGreaterThanOrEqual(2);
        if (L >= 4) expect(s.items.some((it) => it.format === 'determined')).toBe(true);
        else expect(s.items.some((it) => it.format === 'determined')).toBe(false);
        // Aller-retour texte ↔ données : chaque nombre utilisé par le calcul figure dans le texte.
        const text = tabText(s);
        for (const f of s.facts) expect(text, `${f} absent du texte`).toContain(f);
        // Rejouable à l'identique (échantillon) : mêmes onglets, même question.
        if (i % 25 === 0) {
          const k = i % 3;
          const again = regenerate(msrQuestion(s, k).id);
          expect(again).toEqual(msrQuestion(s, k));
        }
        const sig = JSON.stringify(s.tabs[0]!.table!.rows) + s.items.map((it) => it.prompt).join('|');
        if (seen.has(sig)) dup++;
        seen.add(sig);
      }
      const ms = (performance.now() - t0) / MSR_PER_LEVEL;
      expect(fails).toBe(0);
      expect(dup / MSR_PER_LEVEL).toBeLessThan(0.005);
      expect(fam.get('offers')! / MSR_PER_LEVEL).toBeGreaterThan(0.3);
      expect(fam.get('screen')! / MSR_PER_LEVEL).toBeGreaterThan(0.3);
      expect(truths / statements).toBeGreaterThan(0.35);
      expect(truths / statements).toBeLessThan(0.65);
      if (L === 5) expect(corrections).toBe(MSR_PER_LEVEL); // correction par courriel toujours au niveau 5
      if (L === 4) expect(corrections / MSR_PER_LEVEL).toBeGreaterThan(0.75);
      if (L <= 3) expect(corrections).toBe(0);
      // Toutes les familles prévues à ce niveau sortent vraiment, dont au moins 5 par scénario.
      for (const plan of [MSR_PLANS_V2.offers[L]!, MSR_PLANS_V2.screen[L]!]) {
        expect(plan.must.length + plan.pool.length).toBeGreaterThanOrEqual(5);
        for (const k of [...plan.must, ...plan.pool]) expect(kinds.get(k) ?? 0, `famille ${k}`).toBeGreaterThan(0);
      }
      expect(ms).toBeLessThan(5);
    }, 120_000);
  }
});

describe('Multi-Source Reasoning — version 2', () => {
  it('version 1 : contenu figé (empreinte calculée avec le code d’avant la v2) et rejouable', () => {
    const h = createHash('sha256');
    for (const L of [1, 2, 3, 4, 5])
      for (let i = 0; i < 200; i++) {
        const s = generateMSRSet(L, (i * 7919 + L * 104729) >>> 0, 40, {}, 1)!.set;
        for (let k = 0; k < 3; k++) {
          const q = msrQuestion(s, k);
          h.update(JSON.stringify(q));
          if (i % 20 === 0) expect(regenerate(q.id)).toEqual(q);
        }
      }
    expect(h.digest('hex')).toBe('05fa06081ec0a9ae5d475d423041bd4fc6b4f75ea06a577176ffc9eff663101e');
  });

  it('moins de lignes à lire : 5 à 8, même au niveau 5 ; 12 scénarios', () => {
    const contexts = new Set<string>();
    for (const L of [1, 2, 3, 4, 5])
      for (let i = 0; i < 400; i++) {
        const s = generateMSRSet(L, seedOf(L, i))!.set;
        contexts.add(s.context);
        const n = s.tabs[0]!.table!.rows.length;
        expect(n).toBeGreaterThanOrEqual(5);
        expect(n).toBeLessThanOrEqual(8);
      }
    expect(contexts.size).toBe(12);
  }, 60_000);

  it('deux ensembles qui se suivent changent de scénario', () => {
    let same = 0;
    for (let i = 0; i < 100; i++) {
      const refs = composeGenerated(['MSR'], 6, () => 3);
      const [a, b] = [refs[0]!, refs[3]!].map((r) => (regenerate(r) as { context: string }).context);
      if (a === b) same++;
    }
    expect(same).toBeLessThanOrEqual(1);
  });
});

describe('Multi-Source Reasoning — résolveur indépendant (relit le texte affiché)', () => {
  const clone = (s: MSRSet): MSRSet => JSON.parse(JSON.stringify(s));
  const examples: string[] = [];

  for (const L of [1, 2, 3, 4, 5]) {
    it(`niveau ${L} : 10 000 ensembles bruts (sans filtre) — taux de désaccord mesuré`, () => {
      let bad = 0;
      for (let i = 0; i < MSR_PER_LEVEL; i++) {
        const g = generateMSRSet(L, seedOf(L, i), 40, { independent: false })!;
        const c = checkMSRSet(g.set.tabs, g.set.items);
        if (!c.ok) {
          bad++;
          if (examples.length < 10) examples.push(`niveau ${L} : ${c.issues.join(' / ')}`);
        }
      }
      console.log(`MSR niveau ${L} : ${bad} désaccord(s) sur ${MSR_PER_LEVEL} (${((bad / MSR_PER_LEVEL) * 100).toFixed(2)} %)`);
      if (examples.length) console.log(examples.join('\n'));
      expect(bad).toBe(0);
      // Filtre actif (comportement de l'appli) : tout ensemble montré concorde.
      for (let i = 0; i < 500; i++) expect(checkMSRSet(generateMSRSet(L, seedOf(L, i))!.set.tabs, generateMSRSet(L, seedOf(L, i))!.set.items).ok).toBe(true);
    }, 120_000);
  }

  it('il détecte les erreurs volontaires (mutations) — exemples de désaccords', () => {
    const shown: string[] = [];
    const keep = (label: string, r: { ok: boolean; issues: string[] }) => {
      if (!r.ok && shown.filter((x) => x.startsWith(label)).length < 2) shown.push(`${label} → ${r.issues[0]}`);
      return r.ok;
    };
    let n = 0;
    let corrections = 0;
    let rulesChanged = 0;
    let rulesCaught = 0;
    for (let i = 0; i < 400; i++) {
      const L = 1 + (i % 5);
      const s = generateMSRSet(L, seedOf(L, i))!.set;
      // 1) Mauvaise option marquée juste, 2) affirmation inversée : toujours détecté.
      for (const [k, it] of s.items.entries()) {
        const m = clone(s);
        if (it.format === 'mc') m.items[k]!.answer = (it.answer + 1) % 5;
        else m.items[k]!.statements[0]!.answer = !it.statements[0]!.answer;
        expect(keep(it.format === 'mc' ? 'option marquée fausse' : 'affirmation inversée', checkMSRSet(m.tabs, m.items))).toBe(false);
        n++;
      }
      // 3) Correction du courriel retirée : la réponse change toujours (elle compte, par construction).
      if (s.hasCorrection) {
        const m = clone(s);
        const email = m.tabs.find((t) => t.id === 'email')!;
        email.paragraphs = email.paragraphs.filter((p) => !p.startsWith('Correction:'));
        expect(keep('correction retirée', checkMSRSet(m.tabs, m.items))).toBe(false);
        corrections++;
      }
      // 4) Un seuil de la règle modifié dans le texte (remise, plafond, minimum) : souvent détecté.
      const m = clone(s);
      let changed = false;
      for (const t of m.tabs)
        t.paragraphs = t.paragraphs.map((p) => {
          if (changed) return p;
          const q = p.replace(/at least (\d+)%|at most \$(\d+)|(\d+)% for orders|at least (\d+\.\d) may/, (x) => x.replace(/\d+/, (d) => String(Number(d) + 7)));
          if (q !== p) changed = true;
          return q;
        });
      if (changed) {
        rulesChanged++;
        if (!keep('seuil modifié dans le texte', checkMSRSet(m.tabs, m.items))) rulesCaught++;
      }
    }
    // 5) Texte illisible : signalé, jamais accepté.
    const s = clone(generateMSRSet(3, 99)!.set);
    s.tabs.find((t) => t.id === 'email')!.paragraphs = ['Hello.'];
    expect(keep('courriel illisible', checkMSRSet(s.tabs, s.items))).toBe(false);
    console.log(`Mutations : ${n} réponses faussées, toutes détectées ; ${corrections} corrections retirées, toutes détectées ; ${rulesCaught}/${rulesChanged} seuils modifiés détectés.`);
    console.log(shown.join('\n'));
    expect(corrections).toBeGreaterThan(50);
    expect(rulesCaught / rulesChanged).toBeGreaterThan(0.5);
  });
});

describe('Multi-Source Reasoning — rejets voulus et correction', () => {
  const it0 = () => generateMSRSet(3, 12345)!.set.items.find((x) => x.format === 'mc')!;
  it('options en double, bonne réponse non marquée, affirmations toutes identiques : refusées', () => {
    const mc = it0();
    expect(checkItem({ ...mc, options: [mc.options[0]!, ...mc.options.slice(0, 4)] })).toMatch(/double/);
    expect(checkItem({ ...mc, errors: mc.errors.map(() => 'miscount' as const) })).toMatch(/bonne réponse/);
    const st = generateMSRSet(4, 777)!.set.items.find((x) => x.format !== 'mc')!;
    expect(checkItem({ ...st, statements: st.statements.map((s) => ({ ...s, answer: true })) })).toMatch(/identiques/);
    expect(checkItem({ ...st, statements: st.statements.slice(0, 2) })).toMatch(/3 affirmations/);
  });

  it('« Can / Cannot be determined » : chaque affirmation explique toutes les valeurs du domaine énuméré', () => {
    for (let i = 0; i < 300; i++) {
      const s = generateMSRSet(5, seedOf(5, i))!.set;
      const d = s.items.find((x) => x.format === 'determined')!;
      expect(d.prompt).toMatch(/Suppose instead/);
      for (const st of d.statements) {
        expect(st.explanation).toMatch(st.answer ? /always the same, so it can be determined/ : /not always the same, so it cannot be determined/);
        expect(st.trap).toBe(st.answer ? 'overlooked-invariance' : 'assumed-value');
        // Au moins deux valeurs énumérées (séparées par « ; »).
        expect(st.explanation.split(';').length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('correction sans point partiel : choix multiple et affirmations', () => {
    const s = generateMSRSet(4, 2026)!.set;
    for (let k = 0; k < 3; k++) {
      const q = msrQuestion(s, k);
      const it = q.item;
      if (it.format === 'mc') {
        expect(gradeGenerated(q, { kind: 'MSR', answers: [it.answer] })).toBe(true);
        expect(gradeGenerated(q, { kind: 'MSR', answers: [(it.answer + 1) % 5] })).toBe(false);
        expect(isComplete(q, { kind: 'MSR', answers: [null] })).toBe(false);
        expect(partsOf(q)).toBe(1);
      } else {
        const right = it.statements.map((x) => x.answer);
        expect(gradeGenerated(q, { kind: 'MSR', answers: right })).toBe(true);
        expect(gradeGenerated(q, { kind: 'MSR', answers: [!right[0], right[1]!, right[2]!] })).toBe(false);
        expect(partsRight(q, { kind: 'MSR', answers: [!right[0], right[1]!, right[2]!] })).toBe(2);
        expect(isComplete(q, { kind: 'MSR', answers: [true, null, false] })).toBe(false);
      }
      expect(gradeGenerated(q, { kind: 'TA', answers: [true, true, true] })).toBe(false);
    }
  });

  it('identifiant « gen:msr:<version>:<niveau>:<graine>:<rang> » ; rang obligatoire pour MSR seulement', () => {
    const s = generateMSRSet(2, 99)!.set;
    const id = msrQuestion(s, 2).id;
    expect(parseGenRef(id)).toMatchObject({ model: 'msr', type: 'MSR', level: 2, index: 2 });
    expect(parseGenRef(id.slice(0, id.lastIndexOf(':')))).toBeNull(); // sans rang
    expect(parseGenRef('gen:ta:1:2:5:1')).toBeNull(); // rang interdit hors MSR
    expect(parseGenRef(id.slice(0, -1) + '3')).toBeNull(); // rang 0–2
    expect(genLabel(id)).toMatch(/MSR généré · niv\. 2 · #.* · q3\/3/);
    expect(refLabel(id)).toMatch(/· q3\/3$/);
  });
});

describe('séances générées : composition et chrono', () => {
  const lv = () => 2;
  const set = (r: string) => r.slice(0, r.lastIndexOf(':'));
  it('vendredi : 1 ensemble MSR (3 questions consécutives) + 7 TA/GI en alternance = 10', () => {
    const refs = composeGenerated(['TA', 'GI', 'MSR'], 10, lv);
    expect(refs).toHaveLength(10);
    const msr = refs.filter((r) => r.startsWith('gen:msr:'));
    expect(msr).toHaveLength(3);
    expect(new Set(msr.map(set)).size).toBe(1);
    const at = refs.indexOf(msr[0]!);
    expect(refs.slice(at, at + 3)).toEqual(msr); // groupées
    const others = refs.filter((r) => !r.startsWith('gen:msr:')).map((r) => parseGenRef(r)!.type);
    expect(others).toEqual(['TA', 'GI', 'TA', 'GI', 'TA', 'GI', 'TA']);
    expect(generatedSplit(['TA', 'GI', 'MSR'], 10)).toEqual({ sets: 1, singles: 7, total: 10 });
  });

  it('MSR seule : ensembles complets ; 20 questions mêlées : 2 ensembles', () => {
    expect(composeGenerated(['MSR'], 5, lv)).toHaveLength(6);
    expect(generatedSplit(['MSR'], 10)).toEqual({ sets: 4, singles: 0, total: 12 });
    const r20 = composeGenerated(['TA', 'GI', 'MSR'], 20, lv);
    expect(r20).toHaveLength(20);
    expect(new Set(r20.filter((r) => r.startsWith('gen:msr:')).map(set)).size).toBe(2);
    expect(composeGenerated(['TA', 'GI'], 5, lv).every((r) => !r.startsWith('gen:msr:'))).toBe(true);
  });

  it('+60 s à la 1re question de chaque ensemble MSR seulement', () => {
    const settings = defaultSettings(new Date('2026-12-03T12:00:00Z'));
    const refs = composeGenerated(['TA', 'MSR'], 8, lv);
    const targets = refs.map((_, i) => targetFor(refs, i, settings, new Map()));
    refs.forEach((r, i) => {
      const first = r.startsWith('gen:msr:') && (i === 0 || set(refs[i - 1]!) !== set(r));
      expect(targets[i]).toBe(135 + (first ? 60 : 0));
    });
    expect(targets.filter((t) => t === 195)).toHaveLength(generatedSplit(['TA', 'MSR'], 8).sets);
  });

  it('erreur MSR au carnet : notion « Multi-Source Reasoning généré », marquée « générée »', () => {
    const s = generateMSRSet(3, 4242)!.set;
    const q = msrQuestion(s, 0);
    const settings = defaultSettings(new Date('2026-12-03T12:00:00Z'));
    const a = {
      id: 'm1', questionId: q.id, ref: q.id, sessionId: 's', at: '2026-12-18T08:00:00Z', localDate: '2026-12-18',
      answer: null, correct: false, guessed: false, seconds: 100, targetSec: 195, status: 'faux', type: 'MSR', diff: 'M',
      source: 'generated', level: 3, response: { kind: 'MSR', answers: [0] },
    } as Attempt;
    const [e] = syncLog([], [a], () => undefined, settings);
    expect(e).toMatchObject({ source: 'generated', book: 'Générateur', section: 'DI', type: 'MSR', notion: 'Multi-Source Reasoning généré, niveau 3' });
  });
});

// ---------------------------------------------------------------------------
// Data Sufficiency
// ---------------------------------------------------------------------------

describe('Data Sufficiency', () => {
  const PER_LEVEL = 1500;
  for (const L of [1, 2, 3, 4, 5]) {
    it(`niveau ${L} : ${PER_LEVEL} questions valides, réponses A à E équilibrées, au moins 5 familles`, () => {
      const letters = [0, 0, 0, 0, 0];
      const families = new Map<string, number>();
      const seen = new Set<string>();
      for (let i = 0; i < PER_LEVEL; i++) {
        const g = generateDS(L, seedOf(L, i));
        expect(g).not.toBeNull();
        const q = g!.q;
        letters[q.answer]!++;
        families.set(q.family, (families.get(q.family) ?? 0) + 1);
        seen.add(q.stem + q.statements.join('|'));
        expect(q.options).toEqual(DS_OPTIONS);
        expect(q.statements[0]).not.toBe(q.statements[1]);
        // Chaque mauvaise option vient d'une étape nommée.
        q.errors.forEach((e, k) => (k === q.answer ? expect(e).toBeNull() : expect(NAMED_ERRORS[e!]).toBeTruthy()));
        expect(JSON.stringify(q)).not.toMatch(/undefined|NaN|null,null/);
        if (i % 25 === 0) expect(regenerate(q.id)).toEqual(q);
      }
      for (const n of letters) {
        expect(n / PER_LEVEL).toBeGreaterThan(0.12);
        expect(n / PER_LEVEL).toBeLessThan(0.3);
      }
      const planned = Object.entries(DS_FAMILIES).filter(([, f]) => f.levels[0] <= L && L <= f.levels[1]).map(([k]) => k);
      expect(planned.length).toBeGreaterThanOrEqual(5);
      expect([...families.keys()].sort()).toEqual(planned.sort());
      for (const n of families.values()) expect(n / PER_LEVEL).toBeLessThan(0.45);
      expect(seen.size / PER_LEVEL).toBeGreaterThan(0.95); // peu de valeurs possibles pour les chiffres et les signes
    }, 120_000);
  }

  it('résolveur indépendant : même réponse sur un domaine encore deux fois plus large', () => {
    let raw = 0;
    for (const L of [1, 2, 3, 4, 5])
      for (let i = 0; i < 250; i++) {
        const q = generateDS(L, seedOf(L, i))!.q;
        expect(checkDS(q, 2), `${q.stem} (1) ${q.statements[0]} (2) ${q.statements[1]}`).toMatchObject({ ok: true });
        if (!checkDS(generateDS(L, seedOf(L, i), 200, 1, false)!.q).ok) raw++;
      }
    // Sans le filtre, les désaccords (domaine trop étroit) restent rares ; avec lui, aucun n'est montré.
    expect(raw).toBeLessThan(15);
  }, 300_000);

  it('il refuse une mauvaise réponse, un énoncé modifié ou illisible', () => {
    let changed = 0;
    for (let i = 0; i < 200; i++) {
      const q = generateDS(1 + (i % 5), seedOf(3, i))!.q;
      expect(checkDS({ ...q, answer: (q.answer + 1 + (i % 4)) % 5 }).ok).toBe(false);
      if (!checkDS({ ...q, statements: [q.statements[1], q.statements[1]] }).ok) changed++;
    }
    expect(changed).toBeGreaterThan(100);
    const q = generateDS(3, 5)!.q;
    expect(checkDS({ ...q, statements: ['Hello.', q.statements[1]] })).toMatchObject({ ok: false, found: null });
  }, 120_000);

  it('correction, texte brut et séance : une seule réponse, type DS, plan inchangé', () => {
    const q = generateDS(3, 4242)!.q;
    expect(gradeGenerated(q, { kind: 'DS', answers: [q.answer] })).toBe(true);
    expect(gradeGenerated(q, { kind: 'DS', answers: [(q.answer + 1) % 5] })).toBe(false);
    expect(isComplete(q, { kind: 'DS', answers: [null] })).toBe(false);
    expect(partsOf(q)).toBe(1);
    expect(parseGenRef(q.id)).toMatchObject({ model: 'ds', type: 'DS', version: 1, level: 3 });
    const refs = composeGenerated(['DS'], 10, () => 4);
    expect(refs).toHaveLength(10);
    const ctx = refs.map((r) => (regenerate(r) as { context: string }).context);
    expect(ctx.filter((c, i) => i > 0 && c === ctx[i - 1]).length).toBeLessThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// Two-Part Analysis
// ---------------------------------------------------------------------------

describe('Two-Part Analysis', () => {
  const PER_LEVEL = 5000;
  for (const L of [1, 2, 3, 4, 5]) {
    it(`niveau ${L} : ${PER_LEVEL} questions valides, au moins 5 familles, résolveur d’accord`, () => {
      const families = new Map<string, number>();
      let ambiguous = 0;
      for (let i = 0; i < PER_LEVEL; i++) {
        const q = generateTPA(L, seedOf(L, i))!.q;
        families.set(q.family, (families.get(q.family) ?? 0) + 1);
        expect(new Set(q.options).size).toBe(q.options.length);
        expect(q.options.length).toBe(q.family === 'order' ? 5 : 6);
        expect(q.answers[0]).not.toBe(q.answers[1]);
        for (const c of [0, 1] as const) q.errors[c].forEach((e, k) => (k === q.answers[c] ? expect(e).toBeNull() : expect(NAMED_ERRORS[e!]).toBeTruthy()));
        expect(checkTPA(q)).toEqual({ ok: true, issue: '' });
        expect(JSON.stringify(q)).not.toMatch(/undefined|NaN/);
        if (i % 50 === 0) expect(regenerate(q.id)).toEqual(q);
        // Sans le filtre : le seul rejet possible est une deuxième paire d'options qui convient (achats).
        const raw = generateTPA(L, seedOf(L, i), 400, 1, false)!.q;
        const c = checkTPA(raw);
        if (!c.ok) {
          expect(raw.family).toBe('budget');
          expect(c.issue).toMatch(/^\d paires conviennent$/);
          ambiguous++;
        }
      }
      expect(ambiguous / PER_LEVEL).toBeLessThan(0.1);
      const planned = Object.entries(TPA_FAMILIES).filter(([, f]) => f.levels[0] <= L && L <= f.levels[1]).map(([k]) => k);
      expect(planned.length).toBeGreaterThanOrEqual(5);
      expect([...families.keys()].sort()).toEqual(planned.sort());
      for (const n of families.values()) expect(n / PER_LEVEL).toBeLessThan(0.4);
    }, 120_000);
  }

  it('le résolveur refuse toute autre paire et tout texte illisible', () => {
    for (let i = 0; i < 300; i++) {
      const q = generateTPA(1 + (i % 5), seedOf(2, i))!.q;
      expect(checkTPA({ ...q, answers: [q.answers[1], q.answers[0]] }).ok).toBe(false);
      expect(checkTPA({ ...q, answers: [(q.answers[0] + 1) % 5, q.answers[1]] }).ok).toBe(false);
    }
    expect(checkTPA({ ...generateTPA(2, 5)!.q, stem: 'Hello.' }).ok).toBe(false);
    expect(evalExpr('m(p(1 + r/100) − d)', { m: 2, p: 50, r: 10, d: 5 })).toBeCloseTo(100);
    expect(evalExpr('40w + 1.5w(h − 40)', { w: 10, h: 50 })).toBeCloseTo(550);
  });

  it('correction : les deux colonnes doivent être justes', () => {
    const q = generateTPA(3, 4242)!.q;
    const [a, b] = q.answers;
    expect(gradeGenerated(q, { kind: 'TPA', answers: [a, b] })).toBe(true);
    expect(gradeGenerated(q, { kind: 'TPA', answers: [a, a] })).toBe(false);
    expect(partsRight(q, { kind: 'TPA', answers: [a, a] })).toBe(1);
    expect(isComplete(q, { kind: 'TPA', answers: [a, null] })).toBe(false);
    expect(parseGenRef(q.id)).toMatchObject({ model: 'tpa', type: 'TPA', level: 3 });
  });
});
