import { describe, expect, it } from 'vitest';
import { closestFloor, generateGI, solveGI, uniqueAnswer, validateGI } from '../src/gen/gi';
import { gradeGenerated, isGenRef, parseGenRef, regenerate } from '../src/gen/index';
import { rng } from '../src/gen/rng';
import { generateTA, requiredMargin, solveTA, validateTA } from '../src/gen/ta';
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
      expect(q.rows.length).toBeLessThanOrEqual(25);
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

  it('toutes les familles et les trois formats (dont Consistent / Inconsistent) sont représentés', () => {
    const ops = new Set(all.flatMap((q) => q.statements.map((s) => s.spec.op)));
    expect([...ops].sort()).toEqual(['all-imply', 'argmax-is-argmin', 'count-at-least', 'median-gt', 'more-than-half', 'pct-change-gt', 'rank-top', 'share-gt']);
    const formats = new Set(all.map((q) => q.format));
    expect(formats).toEqual(new Set(['yes-no', 'true-false', 'consistent']));
    expect(all.filter((q) => q.level <= 3).every((q) => q.format !== 'consistent')).toBe(true);
    const contexts = new Set(all.map((q) => q.context));
    expect(contexts.size).toBeGreaterThanOrEqual(8); // économie, santé, éducation, environnement, sciences…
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
    const ops = new Set(all.flatMap((q) => q.blanks.map((b) => b.spec.op)));
    expect(ops.size).toBe(11);
  });

  it('niveaux 3+ : pièges d’échelle (axe ne partant pas de zéro, unités en milliers) présents', () => {
    const hard = all.filter((q) => q.level >= 3 && q.chart.type !== 'scatter' && q.chart.type !== 'pie');
    expect(hard.some((q) => q.chart.yMin > 0)).toBe(true);
    expect(hard.some((q) => q.chart.unit.startsWith('thousands'))).toBe(true);
    expect(all.filter((q) => q.level <= 2).every((q) => q.chart.yMin === 0)).toBe(true);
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
    expect(parseGenRef(q.id)).toMatchObject({ model: 'ta', type: 'TA', version: 1, level: 4 });
    expect(parseGenRef('og:620')).toBeNull();
    expect(() => regenerate('gen:ta:99:1:1')).toThrow(/version antérieure/);
  });
});
