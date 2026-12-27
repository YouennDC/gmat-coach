import { describe, expect, it } from 'vitest';
import { DRILL_MODULES, generateDrill, generateDrillOnce, isRight, parseAnswer, parseDrillRef, plainText, regenerateDrill, type DrillModule, type DrillQuestion } from '../src/gen/drill';
import { checkDrill } from '../src/gen/drill-check';
import { enrich } from '../src/gen/drill-explain';
import { answerText, expectedText, questionText } from '../src/gen/describe';
import { generateMSRSet, msrQuestion } from '../src/gen/msr';
import { generateGI } from '../src/gen/gi4';
import { generateTA } from '../src/gen/ta2';
import {
  SERIES_LENGTH,
  SPRINT_MS,
  accuracyOf,
  applyAnswer,
  chooseModule,
  dayStats,
  defaultProgress,
  drillErrors,
  dueRetry,
  moduleStats,
  runOver,
  scheduleRetry,
  type DrillRecord,
} from '../src/domain/drills';
import { describeRef, excludedIds, flagIdFor, flagsReport, type Flag } from '../src/domain/flags';
import { dueReviews, entryFromDrill, pending, stepLabel, type LogEntry } from '../src/domain/log';
import { emptyData, mergeData, readBackup, buildBackup } from '../src/domain/backup';
import { defaultSettings } from '../src/domain/settings';
import { refLabel } from '../src/domain/books';

const PER_MODULE = 10_000; // 10 000 questions par module (5 niveaux × 2 000)
const seedOf = (L: number, i: number) => (i * 7919 + L * 104729) >>> 0;
const num = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 4 });

describe('entraîneur — 10 000 questions par module, résolveur indépendant', () => {
  const examples: string[] = [];
  for (const m of DRILL_MODULES) {
    it(`${m} : 0 désaccord, texte ↔ données, anglais, rejouable`, () => {
      let bad = 0;
      const subs = new Set<string>();
      for (let L = 1; L <= 5; L++)
        for (let i = 0; i < PER_MODULE / 5; i++) {
          // Brut (sans filtre) : mesure du désaccord entre générateur et résolveur indépendant.
          const q = generateDrill(m, L, seedOf(L, i), 1, { independent: false })!;
          const c = checkDrill(q);
          if (!c.ok) {
            bad++;
            if (examples.length < 10) examples.push(`${m} niv. ${L} : « ${plainText(q.text)} » générateur ${q.answer} ≠ indépendant ${c.independent} ${c.error ?? ''}`);
          }
          subs.add(q.sub);
          const text = plainText(q.text);
          for (const x of q.inputs) expect(text.includes(num(x)) || text.includes(String(x)), `${x} absent de « ${text} »`).toBe(true);
          // Anglais : aucun mot français courant ni symbole euro.
          expect(`${q.text} ${q.explanation} ${q.sub} ${q.hint ?? ''}`).not.toMatch(/€|\b(de|et|le|la|les|une|des|ou|puis|valeur|nombre)\b/);
          expect(Number.isFinite(q.answer)).toBe(true);
          expect(q.target).toBeGreaterThan(0);
          expect(isRight(q, q.answer)).toBe(true);
          if (i % 50 === 0) expect(regenerateDrill(generateDrill(m, L, seedOf(L, i))!.id)).toEqual(generateDrill(m, L, seedOf(L, i)));
        }
      console.log(`Entraîneur ${m} : ${bad} désaccord(s) sur ${PER_MODULE} (${((bad / PER_MODULE) * 100).toFixed(2)} %) · ${subs.size} sous-types`);
      if (examples.length) console.log(examples.join('\n'));
      expect(bad).toBe(0);
    }, 120_000);
  }

  it('il détecte les erreurs volontaires (réponse faussée, donnée changée)', () => {
    let n = 0;
    for (const m of DRILL_MODULES)
      for (let i = 0; i < 200; i++) {
        const q = generateDrill(m, 1 + (i % 5), seedOf(3, i))!;
        expect(checkDrill({ ...q, answer: q.answer + 1 }).ok).toBe(false);
        expect(checkDrill({ ...q, answer: q.answer + 0.37 }).ok).toBe(false);
        n += 2;
      }
    expect(n).toBe(3600);
    // Exemple : multiplication dont l'énoncé changerait (spec) sans que la réponse suive.
    const q = generateDrillOnce('calc', 1, 1);
    if (q.spec.op === 'mult') expect(checkDrill({ ...q, spec: { ...q.spec, b: q.spec.b + 1 } }).ok).toBe(false);
  });

  it('corrections de l’original : distance entière (minutes) et pourcentages exacts (« x % of N »)', () => {
    for (let i = 0; i < 3000; i++) {
      const q = generateDrill('rate', 1 + (i % 5), seedOf(2, i))!;
      if (q.spec.op === 'minutes') expect(Number.isInteger(q.spec.d)).toBe(true);
      const f = generateDrill('frac', 1 + (i % 5), seedOf(4, i))!;
      if (f.spec.op === 'pct-of') expect(f.text).toMatch(/^(\d+(\.\d+)?|33⅓|66⅔|16⅔|83⅓)% of /);
    }
  });

  it('explications : méthode pas à pas et contrôle d’ordre de grandeur sur toutes les questions', () => {
    for (const m of DRILL_MODULES)
      for (let i = 0; i < 600; i++) {
        const q = generateDrill(m, 1 + (i % 5), seedOf(2, i))!;
        expect(q.explanation).toMatch(/\nCheck: .+/);
        expect(q.explanation.split('\n').length).toBeGreaterThanOrEqual(2);
        expect(q.explanation).not.toMatch(/undefined|NaN|Infinity|\[object/);
        if (q.spec.op === 'lcm') {
          expect(q.explanation).toMatch(/^Prime factorization: \d+ = .+ and \d+ = .+\./);
          expect(q.explanation).toContain('with the larger exponent');
          expect(q.explanation).toContain(`at least the larger of the two numbers (${Math.max(q.spec.x, q.spec.y)})`);
        }
        if (q.spec.op === 'gcd') expect(q.explanation).toContain(`at most the smaller one (${Math.min(q.spec.x, q.spec.y)})`);
      }
    // Exemple chiffré : PPCM de 12 et 18 → 2^2 × 3^2 = 36.
    const ex = enrich({ op: 'lcm', x: 12, y: 18 });
    expect(ex.method).toEqual([
      'Prime factorization: 12 = 2^2 × 3 and 18 = 2 × 3^2.',
      'LCM = every prime that appears, with the larger exponent: 2^2 × 3^2 = 36.',
      'Shortcut: LCM = 12 × 18 ÷ GCD (6) = 36.',
    ]);
    expect(ex.check).toBe('the LCM is at least the larger of the two numbers (18) and at most their product (216); it must be a multiple of both.');
  });

  it('identifiants « gen:drill:<module>:<version>:<niveau>:<graine> »', () => {
    const q = generateDrill('num', 3, 42)!;
    expect(parseDrillRef(q.id)).toMatchObject({ module: 'num', version: 1, level: 3 });
    expect(parseDrillRef('gen:drill:xyz:1:3:4')).toBeNull();
    expect(() => regenerateDrill('gen:drill:num:9:3:4')).toThrow(/version antérieure/);
    expect(refLabel(q.id)).toMatch(/^Entraîneur \(num\) · niv\. 3 · #/);
  });
});

describe('entraîneur — saisie', () => {
  it('37.5, 37,5, 3/8, −12, 1,250, 25%, $40, 2 h ; refus des formats inconnus', () => {
    expect(parseAnswer('37.5')).toBe(37.5);
    expect(parseAnswer('37,5')).toBe(37.5);
    expect(parseAnswer(' 3/8 ')).toBe(0.375);
    expect(parseAnswer('−12')).toBe(-12);
    expect(parseAnswer('-12')).toBe(-12);
    expect(parseAnswer('1,250')).toBe(1250); // groupe de milliers
    expect(parseAnswer('12,345,678')).toBe(12345678);
    expect(parseAnswer('1 250')).toBe(1250);
    expect(parseAnswer('25%')).toBe(25);
    expect(parseAnswer('$40')).toBe(40);
    expect(parseAnswer('2 h')).toBe(2);
    for (const bad of ['', 'abc', '3/0', '1..2', '2x']) expect(Number.isNaN(parseAnswer(bad))).toBe(true);
  });

  it('tolérance : valeur exacte, ou arrondi au centième quand l’énoncé le demande', () => {
    expect(isRight({ answer: 14.2857, tol: 0.011 }, 14.29)).toBe(true);
    expect(isRight({ answer: 14.2857, tol: 0.011 }, 14.3)).toBe(false);
    expect(isRight({ answer: 30, tol: 0 }, 29.997)).toBe(false);
  });
});

describe('entraîneur — moteur (règles de l’original)', () => {
  it('niveau : +1 après 3 bonnes réponses dans le temps ; −1 après une erreur ; juste mais lent : rien', () => {
    let p = defaultProgress();
    p = applyAnswer(p, 'calc', true, 5, 8);
    p = applyAnswer(p, 'calc', true, 20, 8); // lent : la série ne bouge pas
    expect(p.streaks.calc).toBe(1);
    p = applyAnswer(p, 'calc', true, 5, 8);
    p = applyAnswer(p, 'calc', true, 5, 8);
    expect(p.levels.calc).toBe(2);
    expect(p.streaks.calc).toBe(0);
    p = applyAnswer(p, 'calc', false, 5, 8);
    expect(p.levels.calc).toBe(1);
    p = applyAnswer(p, 'calc', false, 5, 8);
    expect(p.levels.calc).toBe(1); // jamais sous 1
    let q = { ...defaultProgress(), levels: { ...defaultProgress().levels, num: 5 } };
    for (let i = 0; i < 3; i++) q = applyAnswer(q, 'num', true, 1, 10);
    expect(q.levels.num).toBe(5); // jamais au-dessus de 5
  });

  it('modules faibles plus souvent : poids 1 + 2 × (1 − réussite)', () => {
    const acc = (m: DrillModule) => (m === 'calc' ? 1 : 0);
    const count = { calc: 0, num: 0 } as Record<string, number>;
    for (let i = 0; i < 1000; i++) count[chooseModule(['calc', 'num'], acc, i / 1000)]!++;
    // calc : poids 1, num : poids 3 → 25 % / 75 % (u = 0,25 tombe sur la borne de calc : 251 / 749).
    expect(count.calc).toBe(251);
    expect(count.num).toBe(749);
  });

  it('reprise d’une erreur 4 à 8 questions plus tard, seulement dans un module coché', () => {
    let qd = scheduleRetry([], 'gen:drill:calc:1:1:5', 'calc', 10, 0);
    expect(qd[0]!.due).toBe(14);
    expect(scheduleRetry([], 'x', 'calc', 10, 0.999)[0]!.due).toBe(18);
    expect(dueRetry(qd, 13, ['calc'])).toBeNull();
    expect(dueRetry(qd, 14, ['num'])).toBeNull();
    const d = dueRetry(qd, 14, ['calc'])!;
    expect(d.retry.ref).toBe('gen:drill:calc:1:1:5');
    expect(d.rest).toEqual([]);
    qd = d.rest;
  });

  it('modes : Série de 20 et Sprint 3 min', () => {
    expect(runOver('series', SERIES_LENGTH - 1, 0, 0)).toBe(false);
    expect(runOver('series', SERIES_LENGTH, 0, 0)).toBe(true);
    expect(runOver('sprint', 99, 0, SPRINT_MS - 1)).toBe(false);
    expect(runOver('sprint', 0, 0, SPRINT_MS)).toBe(true);
    expect(runOver('infinite', 10_000, 0, 1e12)).toBe(false);
  });

  const rec = (over: Partial<DrillRecord>): DrillRecord => ({
    id: Math.random().toString(36),
    ref: 'gen:drill:calc:1:1:1',
    module: 'calc',
    sub: 'Multiplication',
    level: 1,
    at: '2026-12-03T10:00:00Z',
    localDate: '2026-12-03',
    given: '1',
    correct: true,
    seconds: 5,
    target: 8,
    mode: 'infinite',
    runId: 'r',
    retry: false,
    levelBefore: 1,
    levelAfter: 1,
    ...over,
  });

  it('statistiques par module et par jour, hors questions douteuses', () => {
    const a = rec({ id: 'a', correct: true });
    const b = rec({ id: 'b', correct: false, localDate: '2026-12-02', at: '2026-12-02T10:00:00Z' });
    const c = rec({ id: 'c', correct: false, module: 'num' });
    const ex = new Set(['c']);
    const st = moduleStats([a, b, c], ex);
    expect(st.find((s) => s.module === 'calc')).toMatchObject({ n: 2, right: 1 });
    expect(st.find((s) => s.module === 'num')).toMatchObject({ n: 0 });
    expect(dayStats([a, b, c], ex, '2026-12-03', 2).map((d) => d.n)).toEqual([1, 1]);
    expect(drillErrors([a, b, c], ex).map((r) => r.id)).toEqual(['b']);
    expect(accuracyOf([a, b], 'calc')).toBe(0.5);
    expect(accuracyOf([], 'num')).toBe(0.5);
  });
});

describe('questions douteuses', () => {
  const flag = (over: Partial<Flag>): Flag => ({
    id: 'flag:a1',
    ref: 'gen:msr:1:4:123:2',
    kind: 'MSR',
    attemptId: 'a1',
    drillId: null,
    sessionId: 's1',
    skipped: false,
    myAnswer: 'B. $1,000.00',
    expected: 'C. $1,100.00',
    question: 'Question 3/3: …',
    at: '2026-12-03T10:00:00Z',
    updatedAt: '2026-12-03T10:00:00Z',
    ...over,
  });

  it('exclusions, identifiants, rapport « Tout copier » (graine, modèle, réponses, texte)', () => {
    expect(excludedIds([flag({}), flag({ id: 'flag:d1', attemptId: null, drillId: 'd1', kind: 'DRILL' })])).toEqual(new Set(['a1', 'd1']));
    expect(flagIdFor({ attemptId: 'a1' })).toBe('flag:a1');
    expect(flagIdFor({ sessionId: 's', index: 3 })).toBe('flag:skip:s:3');
    expect(describeRef('gen:msr:1:4:123:2')).toEqual({ model: 'msr', version: '1', level: '4', seed: '123 (question 3/3)' });
    expect(describeRef('gen:drill:calc:1:2:99')).toEqual({ model: 'drill/calc', version: '1', level: '2', seed: '99' });
    const txt = flagsReport([flag({})]);
    for (const s of ['gen:msr:1:4:123:2', 'graine 123', 'niveau 4', 'Ma réponse : B. $1,000.00', 'Réponse attendue : C. $1,100.00', 'Question 3/3']) expect(txt).toContain(s);
  });

  it('textes copiables de chaque type (TA, GI, MSR, entraîneur), sans « undefined »', () => {
    const ta = generateTA(3, 5)!.q;
    const gi = generateGI(3, 5)!.q;
    const msr = msrQuestion(generateMSRSet(4, 5)!.set, 1);
    const dr = generateDrill('alg', 3, 5)!;
    for (const q of [ta, gi, msr, dr] as Array<typeof ta | typeof gi | typeof msr | DrillQuestion>) {
      const t = questionText(q) + expectedText(q);
      expect(t.length).toBeGreaterThan(10);
      expect(t).not.toMatch(/undefined|NaN|\[object/);
    }
    expect(answerText(ta, { kind: 'TA', answers: [true, false, null] })).toMatch(/1\. (Yes|True|Consistent) ; 2\. (No|False|Inconsistent) ; 3\. —/);
  });

  it('carnet : ligne gardée mais hors « À revoir » ; ligne « Au carnet » de l’entraîneur', () => {
    const settings = defaultSettings(new Date('2026-12-03T12:00:00Z'));
    const e = entryFromDrill(
      { id: 'd1', ref: 'gen:drill:calc:1:2:9', localDate: '2026-12-01', seconds: 42, given: '35' },
      { moduleLabel: 'Calcul mental', sub: 'Multiplication', question: '12 × 3', expected: '36' },
      new Date('2026-12-01T10:00:00Z'),
    );
    expect(e).toMatchObject({ book: 'Entraîneur', ref: '', section: 'Quant', family: 'calcul mental', notion: 'Calcul mental — Multiplication', minutes: 0.7 });
    expect(e.broke).toBe('12 × 3 → répondu 35, attendu 36');
    expect(pending(e)).toEqual({ step: 'J+3', due: '2026-12-04' });
    const d: LogEntry = { ...e, doubtful: true };
    expect(pending(d)).toBeNull();
    expect(stepLabel(d)).toMatch(/douteuse/);
    expect(dueReviews([e, d], '2026-12-10', settings).map((x) => x.entry.doubtful ?? false)).toEqual([false]);
  });

  it('sauvegarde : réponses de l’entraîneur en union, marquages fusionnés, « Retirer » suivi sur l’autre appareil', () => {
    const r1 = { id: 'd1' } as DrillRecord;
    const r2 = { id: 'd2' } as DrillRecord;
    const local = { ...emptyData(), drills: [r1], flags: [flag({})] };
    const incoming = { ...emptyData(), drills: [r1, r2], flags: [flag({ id: 'flag:a2', attemptId: 'a2' })] };
    const { data, report } = mergeData(local, incoming);
    expect(data.drills.map((x) => x.id).sort()).toEqual(['d1', 'd2']);
    expect(data.flags.map((x) => x.id).sort()).toEqual(['flag:a1', 'flag:a2']);
    expect(report.added['entraîneur']).toBe(1);
    // Double import : rien de plus.
    expect(mergeData(data, incoming).data.drills).toHaveLength(2);
    // « Retirer » sur l'autre appareil (trace d'effacement après le marquage) : retiré ici aussi.
    const erased = { ...emptyData(), tombstones: [{ id: 'flags:flag:a1', store: 'flags' as const, key: 'flag:a1', deletedAt: '2026-12-04T00:00:00Z' }] };
    expect(mergeData(data, erased).data.flags.map((x) => x.id)).toEqual(['flag:a2']);
    // Aller-retour : une sauvegarde d'avant V2.1e (sans ces listes) se lit sans erreur.
    const old = buildBackup(emptyData(), 7, 'dev', new Date('2026-12-01T00:00:00Z'));
    const raw = JSON.parse(JSON.stringify(old)) as { data: Record<string, unknown> };
    delete raw.data.drills;
    delete raw.data.flags;
    const read = readBackup(raw, 8);
    expect(read.ok && read.backup.data.drills).toEqual([]);
  });
});
