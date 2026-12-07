import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECO,
  ageWeight,
  errorValue,
  planRenfort,
  renfortMinutes,
  weakFamiliesOf,
  weakestType,
  weakness,
  type NotionInfo,
} from '../src/domain/weakness';
import { buildPlan, cutTierOf, defaultPlanState, type PlanContext } from '../src/domain/schedule';
import { buildToday, withRecommendations, type TodayView } from '../src/domain/today';
import { defaultSettings } from '../src/domain/settings';
import type { Attempt } from '../src/domain/session';
import type { QType } from '../src/domain/books';
import { fakeCatalog } from './fixtures/fakeAtelier';
import { TRAP_VARIANTS, chosenErrors, generateDrillForOps, generateWithTrap, trapsOf } from '../src/gen/variants';
import { regenerate } from '../src/gen/index';
import { rng } from '../src/gen/rng';
import { TRAPS } from '../src/domain/log';

const S = DEFAULT_RECO;
const TODAY = '2026-12-20';
let n = 0;
const att = (over: Partial<Attempt>): Attempt => ({
  id: `a${++n}`,
  questionId: 'og:1',
  ref: 'og:1',
  sessionId: 's',
  at: `${over.localDate ?? '2026-12-18'}T10:${String(n % 60).padStart(2, '0')}:00Z`,
  localDate: '2026-12-18',
  answer: 'A',
  correct: true,
  guessed: false,
  seconds: 60,
  targetSec: 128,
  status: 'ok',
  type: 'PS',
  diff: 'E',
  ...over,
});

describe('faiblesse pondérée', () => {
  it('valeur d’erreur : faux 1, au hasard 0,75, lent 0,5, +0,25 au-delà de 1,4 × la cible, plafond 1', () => {
    expect(errorValue({ correct: false, guessed: false, seconds: 10, targetSec: 100 }, S)).toBe(1);
    expect(errorValue({ correct: true, guessed: true, seconds: 10, targetSec: 100 }, S)).toBe(0.75);
    expect(errorValue({ correct: true, guessed: false, seconds: 120, targetSec: 100 }, S)).toBe(0.5);
    expect(errorValue({ correct: true, guessed: false, seconds: 150, targetSec: 100 }, S)).toBe(0.75);
    expect(errorValue({ correct: false, guessed: false, seconds: 150, targetSec: 100 }, S)).toBe(1);
    expect(errorValue({ correct: true, guessed: false, seconds: 90, targetSec: 100 }, S)).toBe(0);
  });

  it('demi-vie de 14 jours', () => {
    expect(ageWeight(TODAY, TODAY, S)).toBe(1);
    expect(ageWeight('2026-12-06', TODAY, S)).toBeCloseTo(0.5);
    expect(ageWeight('2026-11-22', TODAY, S)).toBeCloseTo(0.25);
  });

  it('notion d’index dès 5 tentatives, sinon la famille ; données insuffisantes sous 5 ; douteuses exclues', () => {
    const info = (ref: string): NotionInfo => (Number(ref.split(':')[1]) <= 20 ? { notion: 'Percent change', family: 'pct' } : { notion: `N${ref}`, family: 'alg' });
    const list = [
      ...Array.from({ length: 6 }, (_, i) => att({ ref: `og:${i + 1}`, correct: i > 3 })), // Percent change : 6 tentatives, 4 fausses
      ...Array.from({ length: 4 }, (_, i) => att({ ref: `og:${30 + i}`, correct: i > 1 })), // 4 notions alg différentes : 4 tentatives au total
      att({ ref: 'og:40', correct: false, id: 'douteuse' }),
    ];
    const w = weakness(list, new Set(['douteuse']), info, TODAY, S);
    expect(w.units.map((u) => [u.level, u.label, u.n])).toEqual([['notion', 'Percent change (Pourcentages)', 6]]);
    expect(w.units[0]!.rate).toBeCloseTo(4 / 6);
    expect(w.insufficient).toEqual([{ label: 'Algèbre', n: 4 }]);
  });

  it('faible si ≥ 40 % OU ≥ 10 points au-dessus de ma moyenne au même niveau', () => {
    const info = (ref: string): NotionInfo => ({ notion: Number(ref.split(':')[1]) <= 10 ? 'A' : 'B', family: 'nb' });
    // A : 2 fausses / 6 (33 %) ; B : 0 / 10 → moyenne Easy = 2/16 = 12,5 % → A est 21 points au-dessus.
    const list = [...Array.from({ length: 6 }, (_, i) => att({ ref: `og:${i + 1}`, correct: i > 1 })), ...Array.from({ length: 10 }, (_, i) => att({ ref: `og:${20 + i}` }))];
    const w = weakness(list, new Set(), info, TODAY, S);
    const a = w.units.find((u) => u.notion === 'A')!;
    expect(a.rate).toBeCloseTo(1 / 3);
    expect(a.baseline).toBeCloseTo(2 / 16);
    expect(a.reasons).toEqual(['above']);
    expect(a.weak).toBe(true);
    expect(w.units.find((u) => u.notion === 'B')!.weak).toBe(false);
    expect(weakness(list, new Set(), info, TODAY, { ...S, aboveAverage: 0.5 }).weak).toEqual([]);
  });

  it('questions générées : une unité par générateur ; type officiel le plus faible ; familles faibles', () => {
    const list = [
      ...Array.from({ length: 5 }, () => att({ ref: 'gen:ta:1:2:3', questionId: 'gen:ta:1:2:3', source: 'generated', type: 'TA', correct: false })),
      ...Array.from({ length: 5 }, (_, i) => att({ ref: `og:${700 + i}`, type: 'CR', correct: i > 2 })),
      ...Array.from({ length: 5 }, (_, i) => att({ ref: `og:${1 + i}`, type: 'PS' })),
    ];
    const info = (ref: string): NotionInfo => (ref.startsWith('og:7') ? { notion: 'Assumption', family: 'Argument Construction' } : { notion: 'Ratio', family: 'alg' });
    const w = weakness(list, new Set(), info, TODAY, S);
    expect(w.units[0]).toMatchObject({ level: 'generated', label: 'Table Analysis (généré)', rate: 1 });
    expect([...weakFamiliesOf(w)]).toEqual(['Argument Construction']);
    expect(weakestType(list, new Set(), TODAY, S)).toMatchObject({ type: 'CR', n: 5 });
  });

  it('réglages par défaut = paramètres de CLAUDE.md', () => {
    expect(defaultSettings().reco).toEqual(DEFAULT_RECO);
  });
});

describe('renfort et Aujourd’hui', () => {
  const catalog = fakeCatalog();
  const settings = defaultSettings(new Date('2026-12-01T12:00:00Z'));
  const ps = catalog.filter((q) => q.type === 'PS' && q.diff === 'E');
  const pctRefs = new Set(ps.slice(0, 30).map((q) => q.refs[0]!.ref));
  const info = (ref: string): NotionInfo => (pctRefs.has(ref) ? { notion: 'Percent change', family: 'pct' } : { notion: 'Other', family: 'alg' });

  it('plafond : 30 % de la séance, sur le temps libre, rien sous 5 min', () => {
    expect(renfortMinutes(90, 60, S)).toBe(27);
    expect(renfortMinutes(90, 10, S)).toBe(10);
    expect(renfortMinutes(90, 4, S)).toBe(0);
    expect(renfortMinutes(0, 60, S)).toBe(0);
  });

  it('critère de fin de V2 : 10 erreurs sur « variation en % » → renfort proposé sur cette notion, expliqué', () => {
    const tenErrors = ps.slice(0, 10).map((q) => att({ ref: q.refs[0]!.ref, questionId: q.id, correct: false, localDate: '2026-12-15' }));
    const w = weakness(tenErrors, new Set(), info, '2026-12-18', S);
    expect(w.weak[0]).toMatchObject({ level: 'notion', notion: 'Percent change', n: 10, rate: 1 });
    // Vendredi 18 déc. (télétravail, le plan y laisse du temps libre) : vue du jour réelle, puis recommandations.
    const ctx: PlanContext = { today: '2026-12-18', settings, catalog, state: { ...defaultPlanState(), rebaseOn: '2026-12-04', overflowAck: 1e9 }, done: new Map(tenErrors.map((a) => [a.questionId, a.localDate])) };
    const base = buildToday(buildPlan(ctx), ctx);
    const view = withRecommendations(base, {
      weakness: w,
      catalog,
      infoOf: info,
      done: new Set(ctx.done.keys()),
      targetSec: (t: QType) => settings.targetSec[t],
      settings: S,
      renfortDone: false,
      calcSeconds: 0,
    });
    const r = view.items.find((i) => i.kind === 'renfort');
    expect(r, JSON.stringify(view.items.map((i) => [i.kind, i.minutes]))).toBeTruthy();
    expect(r!.title).toBe('Renfort : Percent change (Pourcentages)');
    expect(r!.why.join(' ')).toContain('100 % d’erreurs pondérées sur 10 tentatives');
    expect(r!.why.join(' ')).toContain('le plan n’est pas touché');
    // Questions non faites de la même notion, niveau courant (Easy), jamais déjà faites ni prévues aujourd'hui.
    const refs = r!.renfort!.refs;
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(pctRefs.has(ref)).toBe(true);
      expect(tenErrors.some((a) => a.ref === ref)).toBe(false);
    }
    const planned = new Set(base.items.flatMap((i) => i.session?.refs ?? []));
    for (const ref of refs) expect(planned.has(ref)).toBe(false);
    // Ordre : séance du plan, puis renfort, puis calcul mental (télétravail), puis le temps libre restant.
    const kinds = view.items.map((i) => i.kind).filter((k) => k !== 'info');
    expect(kinds.indexOf('renfort')).toBeGreaterThan(kinds.lastIndexOf('session'));
    expect(kinds.indexOf('calc')).toBeGreaterThan(kinds.indexOf('renfort'));
    // Le plan n'est pas touché : mêmes séances, mêmes minutes.
    expect(view.items.filter((i) => i.kind === 'session').map((i) => i.minutes)).toEqual(base.items.filter((i) => i.kind === 'session').map((i) => i.minutes));
    // Renfort ≤ 30 % de la séance.
    const sessionMin = base.items.filter((i) => i.kind === 'session').reduce((t, i) => t + i.minutes, 0);
    expect(r!.minutes).toBeLessThanOrEqual(Math.floor(sessionMin * 0.3));
  });

  it('calcul mental les jours de télétravail seulement ; coché dès 5 min', () => {
    const mk = (dayKind: TodayView['dayKind'], free: number): TodayView => ({
      date: TODAY,
      dateLabel: '',
      dayKind,
      dayLabel: '',
      availableMinutes: 120,
      slots: [],
      weekId: 'S4',
      scenarioLabel: '',
      items: free ? [{ key: 'free', kind: 'free', title: '', detail: '', minutes: free, why: [], manualDone: false, done: false }] : [],
      late: [],
      proposal: null,
      notices: [],
    });
    const reco = { weakness: { units: [], weak: [], insufficient: [], baseline: { E: null, M: null, H: null } }, catalog, infoOf: info, done: new Set<string>(), targetSec: () => 120, settings: S, renfortDone: false, calcSeconds: 0 };
    const remote = withRecommendations(mk('remote', 30), reco);
    expect(remote.items.map((i) => [i.kind, i.minutes])).toEqual([
      ['calc', 10],
      ['free', 20],
    ]);
    expect(withRecommendations(mk('remote', 30), { ...reco, calcSeconds: 300 }).items[0]!.done).toBe(true);
    expect(withRecommendations(mk('weekend', 30), reco).items.map((i) => i.kind)).toEqual(['free']);
    expect(withRecommendations(mk('onsite', 0), reco).items).toEqual([]);
  });

  it('renfort de questions générées ; plus de question officielle : entraîneur', () => {
    const gen = Array.from({ length: 6 }, () => att({ ref: 'gen:gi:1:3:5', questionId: 'gen:gi:1:3:5', source: 'generated', type: 'GI', correct: false }));
    const wg = weakness(gen, new Set(), info, TODAY, S);
    const rg = planRenfort(wg, { catalog, infoOf: info, done: new Set(), planned: new Set(), targetSec: () => 135 }, 20, 60, S)!;
    expect(rg).toMatchObject({ source: 'generator', gen: { type: 'GI', count: 8 } });
    // Toutes les questions de la notion faites : modules de l'entraîneur.
    const all = new Set(catalog.map((q) => q.id));
    const ten = ps.slice(0, 10).map((q) => att({ ref: q.refs[0]!.ref, questionId: q.id, correct: false }));
    const rd = planRenfort(weakness(ten, new Set(), info, TODAY, S), { catalog, infoOf: info, done: all, planned: new Set(), targetSec: () => 128 }, 20, 60, S)!;
    expect(rd).toMatchObject({ source: 'drill', drillModules: ['pct', 'frac'] });
  });
});

describe('branchements dans le plan', () => {
  const catalog = fakeCatalog();
  const settings = defaultSettings(new Date('2026-11-30T12:00:00Z'));
  const ctx = (over: Partial<PlanContext> = {}): PlanContext => ({ today: '2026-11-30', settings, catalog, state: defaultPlanState(), done: new Map(), ...over });

  it('S3 « pairs sur notions faibles » : familles faibles, QR OG Easy pairs, ≤ 10 ; sans données : en attente', () => {
    // Famille qui a des QR OG Easy pairs encore libres (l'algèbre est déjà prise par S1).
    const evens = catalog.filter((q) => q.type === 'PS' && q.diff === 'E' && q.refs[0]!.book === 'og' && q.refs[0]!.n % 2 === 0 && q.refs[0]!.family !== 'alg');
    const fam = evens[0]!.refs[0]!.family;
    const s3 = (c: PlanContext) => buildPlan(c).sessions.filter((s) => s.itemId === 'S3-QR-OG-EVEN-WEAK');
    expect(s3(ctx()).flatMap((s) => s.refs ?? [])).toEqual([]);
    const refs = s3(ctx({ weakFamilies: new Set([fam]) })).flatMap((s) => s.refs ?? []);
    expect(refs.length).toBeGreaterThan(0);
    expect(refs.length).toBeLessThanOrEqual(10);
    for (const r of refs) {
      const q = catalog.find((x) => x.refs.some((y) => y.ref === r))!;
      expect(q.refs[0]!.family).toBe(fam);
      expect(Number(r.split(':')[1]) % 2).toBe(0);
      expect(q.diff).toBe('E');
    }
  });

  it('S7-A « 20 Hard OG du type le plus faible » ; S11-B Data Insights : questions générées', () => {
    const a = buildPlan(ctx({ state: { ...defaultPlanState(), scenario: 'A' }, weakestType: 'CR' }));
    const s7 = a.sessions.filter((s) => s.itemId === 'S7-A-HARD-WEAKEST-TYPE').flatMap((s) => s.refs ?? []);
    expect(s7).toHaveLength(20);
    for (const r of s7) expect(catalog.find((q) => q.refs.some((y) => y.ref === r))).toMatchObject({ type: 'CR', diff: 'H' });
    const b = buildPlan(ctx({ state: { ...defaultPlanState(), scenario: 'B' }, weakestSection: 'DI' }));
    const s11 = b.sessions.filter((s) => s.itemId === 'S11-B-HARD-REVIEWS');
    expect(s11.length).toBeGreaterThan(0);
    expect(s11.every((s) => s.gen && s.gen.types.join() === 'TA,GI,MSR')).toBe(true);
  });

  it('coupe n° 1 : les Easy des Reviews d’une notion faible ne sont pas coupés', () => {
    const q = catalog.find((x) => x.refs[0]!.book === 'qr' && x.diff === 'E')!;
    const fam = q.refs[0]!.family;
    expect(cutTierOf(q.refs[0]!.ref, { catalog, strongestSection: null, weakFamilies: new Set() }, fam)).toBe(1);
    expect(cutTierOf(q.refs[0]!.ref, { catalog, strongestSection: null, weakFamilies: new Set([fam]) }, fam)).not.toBe(1);
  });
});

describe('variantes qui ciblent le piège précis', () => {
  const seeded = (k: number) => {
    const r = rng(k);
    return () => Math.floor(r.next() * 4294967296);
  };

  it('le piège voulu est présent, la question se rejoue depuis son identifiant', () => {
    for (const [type, level, trap] of [
      ['TA', 2, 'strict-vs-inclusive'],
      ['GI', 3, 'misread-scale'],
      ['GI', 4, 'baseline'],
      ['GI', 3, 'units'], // réactivé par la correction du générateur GI (v2)
      ['GI', 5, 'units'],
      ['MSR', 5, 'override-missed'],
    ] as const) {
      const refs = generateWithTrap(type, level, trap, 400, seeded(level));
      expect(refs.length, `${type} ${trap}`).toBeGreaterThan(0);
      expect(refs.some((r) => trapsOf(regenerate(r)).has(trap))).toBe(true);
    }
  });

  it('erreurs nommées dans lesquelles je suis tombé (réponses fausses seulement)', () => {
    const q = regenerate(generateWithTrap('GI', 3, 'misread-scale', 400, seeded(9))[0]!);
    if (q.kind !== 'GI') throw new Error('GI attendu');
    const b = q.blanks.findIndex((x) => x.errors.includes('misread-scale'));
    const answers = q.blanks.map((x) => x.answer) as Array<number | null>;
    answers[b] = q.blanks[b]!.errors.indexOf('misread-scale');
    expect(chosenErrors(q, { kind: 'GI', answers })).toEqual(['misread-scale']);
    expect(chosenErrors(q, { kind: 'GI', answers: q.blanks.map((x) => x.answer) })).toEqual([]);
  });

  it('entraîneur : sous-type imposé ; chaque piège du carnet a une variante ou une raison', () => {
    const q = generateDrillForOps('pct', 3, ['change', 'reverse'], 400, seeded(3))!;
    expect(['change', 'reverse']).toContain(q.spec.op);
    expect(generateDrillForOps('calc', 2, ['quad'], 50, seeded(1))).toBeNull(); // ce module n'a pas ce sous-type
    for (const t of Object.keys(TRAPS) as Array<keyof typeof TRAPS>) expect(TRAP_VARIANTS[t]).toBeTruthy();
    expect(TRAP_VARIANTS['gi-axes']).toMatchObject({ kind: 'gen', type: 'GI', traps: ['baseline', 'units', 'misread-scale'] });
  });
});
