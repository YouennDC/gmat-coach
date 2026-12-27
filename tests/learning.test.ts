import { describe, expect, it } from 'vitest';
import {
  VARIANT_MODULES,
  calcBlock,
  cardId,
  diagnosticText,
  errorTypes,
  familyLabel,
  pickRules,
  redoList,
  reviewCard,
  ruleCards,
  trendOf,
  weeklyReview,
  weeklyText,
  type Card,
} from '../src/domain/learning';
import type { Attempt } from '../src/domain/session';
import type { DrillRecord } from '../src/domain/drills';
import type { LogEntry } from '../src/domain/log';
import { emptyData, mergeData } from '../src/domain/backup';
import { DRILL_MODULES } from '../src/gen/drill';

const TODAY = '2026-12-20';
let n = 0;
const entry = (over: Partial<LogEntry>): LogEntry => ({
  id: `e${++n}`,
  attemptId: `a${n}`,
  questionId: `og:${600 + n}`,
  ref: `og:${600 + n}`,
  source: 'official',
  date: '2026-12-18',
  book: 'OG 2024-2025',
  n: 600 + n,
  section: 'Quant',
  type: 'PS',
  notion: 'Percent change',
  family: 'pct',
  result: 'Faux',
  cause: 'Concept',
  trap: null,
  trapOther: '',
  minutes: 2,
  broke: '',
  rule: '',
  j3DoneAt: null,
  j10DoneAt: null,
  updatedAt: '2026-12-18T10:00:00Z',
  ...over,
});
const drill = (over: Partial<DrillRecord>): DrillRecord => ({
  id: `d${++n}`,
  ref: 'gen:drill:calc:1:1:1',
  module: 'calc',
  sub: 'x',
  level: 1,
  at: '2026-12-18T10:00:00Z',
  localDate: '2026-12-18',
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

describe('Mes erreurs types', () => {
  it('couples famille × cause, 14 jours et depuis le début, tendance, notions en détail', () => {
    const list = [
      entry({ date: '2026-12-19', notion: 'Successive changes' }),
      entry({ date: '2026-12-10' }),
      entry({ date: '2026-12-01' }), // 14 jours d'avant
      entry({ date: '2026-12-02' }),
      entry({ date: '2026-12-03' }),
      entry({ family: 'Argument Evaluation', section: 'Verbal', type: 'CR', cause: 'Lecture', date: '2026-12-19' }),
      entry({ family: 'Argument Evaluation', section: 'Verbal', type: 'CR', cause: 'Lecture', date: '2026-12-15' }),
      entry({ family: 'Argument Evaluation', section: 'Verbal', type: 'CR', cause: 'Lecture', date: '2026-12-14' }),
      entry({ cause: null, date: '2026-12-19' }), // sans cause : compté à part
      entry({ doubtful: true, date: '2026-12-19' }), // douteuse : exclue
      entry({ book: 'Entraîneur', family: 'calcul mental', date: '2026-12-19' }), // bloc Calcul mental à part
      entry({ cause: 'Piège', trap: 'pct-of-vs-change', date: '2026-12-19' }),
    ];
    const t = errorTypes(list, TODAY);
    expect(t.recent.map((x) => [x.label, x.recent, x.trend])).toEqual([
      ['Argument Evaluation × Lecture', 3, 'new'],
      ['Pourcentages × Concept', 2, 'down'],
      ['Pourcentages × Piège', 1, 'new'],
    ]);
    expect(t.allTime[0]).toMatchObject({ label: 'Pourcentages × Concept', total: 5, previous: 3 });
    expect(t.allTime[0]!.notions).toEqual([
      { notion: 'Percent change', count: 4 },
      { notion: 'Successive changes', count: 1 },
    ]);
    expect(t.noCause).toEqual({ recent: 1, total: 1 });
    expect(t.traps).toEqual([{ trap: 'pct-of-vs-change', label: '« Pourcentage de » vs « variation en % »', recent: 1, total: 1 }]);
  });

  it('top 5 au plus ; tendance', () => {
    const fams = ['alg', 'app', 'nb', 'pct', 'stat', 'graph', 'logic'];
    const t = errorTypes(fams.map((f) => entry({ family: f })), TODAY);
    expect(t.recent).toHaveLength(5);
    expect(trendOf(2, 1)).toBe('up');
    expect(trendOf(1, 2)).toBe('down');
    expect(trendOf(1, 1)).toBe('flat');
    expect(trendOf(1, 0)).toBe('new');
    expect(familyLabel('TA', 'TA')).toBe('Table Analysis (généré)');
  });

  it('Calcul mental : taux d’erreur par module, au moins 10 réponses, classé, hors douteuses', () => {
    const list: DrillRecord[] = [];
    for (let i = 0; i < 10; i++) list.push(drill({ module: 'pct', correct: i >= 4 })); // 40 %
    for (let i = 0; i < 12; i++) list.push(drill({ module: 'num', correct: i >= 2 })); // 2/12
    for (let i = 0; i < 9; i++) list.push(drill({ module: 'alg', correct: false })); // 9 : insuffisant
    const bad = drill({ module: 'calc', correct: false });
    const rows = calcBlock([...list, bad], new Set([bad.id]), TODAY);
    expect(rows[0]).toMatchObject({ module: 'pct', recentN: 10, recentRate: 0.4 });
    expect(rows[1]).toMatchObject({ module: 'num', recentRate: 2 / 12 });
    expect(rows.find((r) => r.module === 'alg')).toMatchObject({ recentN: 9, recentRate: null });
    expect(rows.find((r) => r.module === 'calc')!.total).toBe(0);
    expect(rows).toHaveLength(DRILL_MODULES.length);
  });
});

describe('Mes règles (répétition espacée)', () => {
  const iv = [1, 3, 7, 14, 30];
  const c0: Card = { id: 'card-e1', entryId: 'e1', box: 1, due: TODAY, reviews: 0, lapses: 0, lastAt: null, updatedAt: '' };
  it('Je savais → boîte suivante ; À revoir → boîte 1 ; plafond 5', () => {
    const now = new Date('2026-12-20T09:00:00Z');
    let c = reviewCard(c0, true, TODAY, iv, now);
    expect([c.box, c.due]).toEqual([2, '2026-12-23']);
    c = reviewCard(c, true, '2026-12-23', iv, now);
    expect([c.box, c.due]).toEqual([3, '2026-12-30']);
    c = reviewCard(c, false, '2026-12-30', iv, now);
    expect([c.box, c.due, c.lapses, c.reviews]).toEqual([1, '2026-12-31', 1, 3]);
    let top = { ...c0, box: 5 };
    top = reviewCard(top, true, TODAY, iv, now);
    expect([top.box, top.due]).toEqual([5, '2027-01-19']);
  });

  it('une carte par ligne avec règle (pas douteuse), nouvelles dues aujourd’hui', () => {
    const a = entry({ rule: 'Toujours repartir de la base' });
    const b = entry({ rule: '' });
    const c = entry({ rule: 'Lire la question', doubtful: true });
    const d = entry({ rule: 'Écrire le coefficient' });
    const later: Card = { ...c0, id: cardId(d.id), entryId: d.id, due: '2026-12-25', box: 2 };
    const r = ruleCards([a, b, c, d], [later], TODAY);
    expect(r.due.map((x) => x.entry.id)).toEqual([a.id]);
    expect(r.later.map((x) => x.entry.id)).toEqual([d.id]);
  });

  it('« Tes 3 règles » : type travaillé, cartes dues d’abord, puis famille la plus faible, puis récentes', () => {
    const weakFam = entry({ type: 'CR', family: 'Argument Evaluation', section: 'Verbal', rule: 'R-faible', date: '2026-12-01' });
    const errs = [1, 2, 3].map(() => entry({ type: 'CR', family: 'Argument Evaluation', section: 'Verbal', date: '2026-12-18' }));
    const recent = entry({ type: 'CR', family: 'Argument Construction', section: 'Verbal', rule: 'R-récente', date: '2026-12-19' });
    const due = entry({ type: 'CR', family: 'Evaluation of a Plan', section: 'Verbal', rule: 'R-due', date: '2026-11-30' });
    const other = entry({ type: 'PS', rule: 'R-quant' });
    const cards: Card[] = [
      { ...c0, id: cardId(weakFam.id), entryId: weakFam.id, due: '2026-12-30' },
      { ...c0, id: cardId(recent.id), entryId: recent.id, due: '2026-12-30' },
      { ...c0, id: cardId(due.id), entryId: due.id, due: '2026-12-19' },
    ];
    const picked = pickRules([weakFam, ...errs, recent, due, other], cards, ['CR'], TODAY);
    expect(picked.map((p) => p.entry.rule)).toEqual(['R-due', 'R-faible', 'R-récente']);
    expect(pickRules([other], [], ['CR'], TODAY)).toEqual([]);
  });

  it('cartes fusionnées entre appareils : la révision la plus récente l’emporte', () => {
    const mine = { ...c0, box: 2, updatedAt: '2026-12-20T09:00:00Z' };
    const theirs = { ...c0, box: 4, updatedAt: '2026-12-20T10:00:00Z' };
    expect(mergeData({ ...emptyData(), cards: [mine] }, { ...emptyData(), cards: [theirs] }).data.cards[0]!.box).toBe(4);
    expect(mergeData({ ...emptyData(), cards: [theirs] }, { ...emptyData(), cards: [mine] }).data.cards[0]!.box).toBe(4);
  });
});

describe('Revue de la semaine et diagnostic', () => {
  it('7 derniers jours : section × cause, par type, par livre, calcul mental ; texte pour Claude', () => {
    const list = [
      entry({ date: '2026-12-19' }),
      entry({ date: '2026-12-14', section: 'Verbal', type: 'CR', cause: 'Lecture', family: 'Argument Evaluation', book: 'Verbal Review 2025-2026', rule: 'Relire la conclusion', broke: 'Conclusion mal lue' }),
      entry({ date: '2026-12-13' }), // hors semaine
      entry({ date: '2026-12-18', cause: null, section: 'DI', type: 'TA', family: 'TA', book: 'Générateur', source: 'generated' }),
    ];
    const drills = [drill({ module: 'pct', correct: false, localDate: '2026-12-19' }), drill({ module: 'pct', localDate: '2026-12-19' })];
    const w = weeklyReview(list, drills, new Set(), TODAY);
    expect([w.from, w.to, w.total]).toEqual(['2026-12-14', TODAY, 3]);
    expect(w.matrix.Quant!.Concept).toBe(1);
    expect(w.matrix.Verbal!.Lecture).toBe(1);
    expect(w.matrix.DI!['Sans cause']).toBe(1);
    expect(w.byBook.map((b) => b.book).sort()).toEqual(['Générateur', 'OG 2024-2025', 'Verbal Review 2025-2026']);
    expect(w.calc).toEqual([{ module: 'pct', label: 'Pourcentages et finance', n: 2, errors: 1 }]);
    const txt = weeklyText(w, list);
    for (const s of ['du 2026-12-14 au 2026-12-20', 'Quant : Concept 1', 'Pourcentages et finance 1/2', 'Relire la conclusion']) expect(txt).toContain(s);
  });

  it('diagnostic : section, type, ma réponse, bonne réponse, raisonnement, temps ; énoncé à coller (officiel) ou inclus (généré)', () => {
    const e = entry({ broke: 'J’ai pris 20 % de la nouvelle valeur', rule: 'Variation = (nouveau − ancien) / ancien', minutes: 3.2, cause: 'Piège', trap: 'pct-of-vs-change' });
    const t = diagnosticText(e, { label: 'OG 612', myAnswer: 'B', expected: 'D' });
    for (const s of ['OG 612', 'Section : Quant', 'Problem Solving', 'Ma réponse : B', 'Bonne réponse : D', 'Temps : 3.2 min', 'J’ai pris 20 %', 'Énoncé (je le colle moi-même)']) expect(t).toContain(s);
    expect(diagnosticText(e, { label: 'TA', myAnswer: '', expected: '', question: 'Table…' })).toContain('question générée par le code');
  });

  it('variantes : familles calculables seulement', () => {
    expect(Object.keys(VARIANT_MODULES).sort()).toEqual(['alg', 'app', 'nb', 'pct', 'stat']);
    for (const mods of Object.values(VARIANT_MODULES)) for (const m of mods) expect(DRILL_MODULES).toContain(m);
  });
});

describe('« Refaire » : les plus anciennes d’abord', () => {
  const att = (id: string, ref: string, localDate: string, over: Partial<Attempt> = {}): Attempt => ({
    id, ref, questionId: ref, sessionId: 's', at: `${localDate}T18:00:00Z`, localDate, answer: 'A', correct: false, guessed: false,
    seconds: 100, targetSec: 120, status: 'faux', type: 'PS', diff: 'M', ...over,
  });

  it('date de la dernière tentative, puis ordre du livre ; erreurs du jour à part', () => {
    const l = redoList(
      [att('1', 'og:100', TODAY), att('2', 'og:900', '2026-12-01'), att('3', 'og:300', '2026-12-10'), att('4', 'og:40', '2026-12-10')],
      new Set(),
      TODAY,
    );
    expect(l.older.map((a) => a.ref)).toEqual(['og:900', 'og:40', 'og:300']);
    expect(l.todays.map((a) => a.ref)).toEqual(['og:100']);
  });

  it('seule la dernière tentative compte ; devinée = à refaire ; générées et douteuses écartées', () => {
    const l = redoList(
      [
        att('1', 'og:1', '2026-12-01'),
        att('2', 'og:1', '2026-12-05', { correct: true, status: 'ok' }), // réussie depuis
        att('3', 'og:2', '2026-12-01'),
        att('4', 'og:2', '2026-12-08'), // ratée à nouveau : date du 8
        att('5', 'og:3', '2026-12-06', { correct: true, guessed: true, status: 'hasard' }),
        att('6', 'og:4', '2026-12-02'),
        att('7', 'gen:ds:1:1:5', '2026-12-02', { source: 'generated', type: 'DS' }),
      ],
      new Set(['6']),
      TODAY,
    );
    expect(l.older.map((a) => a.id)).toEqual(['5', '4']);
    expect(l.todays).toEqual([]);
  });
});
