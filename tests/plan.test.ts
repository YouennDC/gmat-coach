import { describe, expect, it } from 'vitest';
import { addDays, compareLocal, isoWeekday } from '../src/domain/dates';
import { ITEMS, PLAN_START, WEEKS, itemsFor, weeksFor, type Scenario } from '../src/domain/plan';
import {
  acceptCuts,
  buildPlan,
  canonical,
  chunkSizes,
  decideCuts,
  planCapacity,
  MAX_ADVANCE_DAYS,
  sessionMinutes,
  cutTierOf,
  defaultPlanState,
  markItemDone,
  proposeCuts,
  refuseCuts,
  switchScenario,
  type PlanContext,
  type PlanState,
} from '../src/domain/schedule';
import { defaultSettings } from '../src/domain/settings';
import { buildToday, offerF13 } from '../src/domain/today';
import { fakeCatalog } from './fixtures/fakeAtelier';
import { composeSession } from '../src/domain/session';

const catalog = fakeCatalog();
const settings = defaultSettings(new Date('2026-11-30T12:00:00Z'));
const NOW = new Date('2026-11-30T12:00:00Z');

function ctx(today: string, over: Partial<PlanContext> = {}, state: Partial<PlanState> = {}): PlanContext {
  return {
    today,
    settings,
    catalog,
    state: { ...defaultPlanState(NOW), ...state },
    done: new Map(),
    ...over,
  };
}

const allRefs = (p: ReturnType<typeof buildPlan>) => p.sessions.flatMap((s) => s.refs ?? []);

describe('plan — structure', () => {
  it('semaines contiguës, sans trou ni chevauchement, pour chaque scénario', () => {
    for (const sc of ['A', 'B', 'undecided'] as Scenario[]) {
      const w = weeksFor(sc);
      expect(w[0]!.start).toBe(PLAN_START);
      for (let i = 1; i < w.length; i++) expect(addDays(w[i - 1]!.end, 1)).toBe(w[i]!.start);
    }
    expect(weeksFor('A').at(-1)!.id).toBe('S7-A');
    expect(weeksFor('B').at(-1)!.id).toBe('S11-B');
    expect(weeksFor('A-retest').map((w) => w.id)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7-A', 'S8-B', 'S9-B', 'S10-B', 'S11-B']);
  });

  it('dates des mocks, de l’analyse, du jalon de réservation et des tests', () => {
    const dates = Object.fromEntries(ITEMS.filter((i) => i.date).map((i) => [i.id, i.date]));
    expect(dates).toMatchObject({
      'S3-MOCK1': '2026-12-12',
      'S3-ANALYSE-MOCK1': '2026-12-13',
      'S3-RESERVER-9-JANV': '2026-12-13',
      'S6-MOCK2': '2027-01-02',
      'S6-DECISION': '2027-01-03',
      'S7-A-MOCK3': '2027-01-05',
      'S7-A-TEST': '2027-01-09',
      'S8-B-MOCK3': '2027-01-16',
      'S9-B-MOCK4': '2027-01-23',
      'S10-B-MOCK5': '2027-01-30',
      'S11-B-TEST': '2027-02-06',
    });
    // Mocks et tests : samedi, sauf le mock 3 du scénario A (mardi 5 janv.).
    for (const i of ITEMS.filter((x) => x.kind === 'mock' || x.kind === 'test')) {
      expect(isoWeekday(i.date!), i.id).toBe(i.id === 'S7-A-MOCK3' ? 2 : 6);
    }
    // Chaque élément daté tombe dans sa semaine.
    for (const i of ITEMS.filter((x) => x.date && x.kind !== 'test')) {
      const w = WEEKS.find((x) => x.id === i.week)!;
      expect(compareLocal(i.date!, w.start) >= 0 && compareLocal(i.date!, w.end) <= 0, i.id).toBe(true);
    }
  });

  it('mocks, analyses, tests, révisions, DS, TPA et CR sont protégés', () => {
    for (const i of ITEMS) {
      if (['mock', 'analysis', 'test', 'review', 'milestone'].includes(i.kind)) expect(i.protected, i.id).toBe(true);
      if (i.type && ['DS', 'TPA', 'CR'].includes(i.type)) expect(i.protected, i.id).toBe(true);
    }
  });

  it('paquets de 12 à 15 questions', () => {
    expect(chunkSizes(15)).toEqual([15]);
    expect(chunkSizes(30)).toEqual([15, 15]);
    expect(chunkSizes(35)).toEqual([12, 12, 11]);
    expect(chunkSizes(43)).toEqual([15, 14, 14]);
    expect(chunkSizes(95)).toEqual([14, 14, 14, 14, 13, 13, 13]);
  });
});

describe('plan — calendrier de référence (rien de fait)', () => {
  const plan = buildPlan(ctx('2026-11-28'));

  it('aucune question n’est prévue deux fois', () => {
    const refs = allRefs(plan).map(canonical);
    expect(new Set(refs).size).toBe(refs.length);
  });

  it('QR OG 1–100 impairs « restants » excluent les questions d’algèbre déjà prévues en S1', () => {
    const s1 = plan.weeks[0]!.items.find((i) => i.item.id === 'S1-QR-OG-EASY-ALG')!;
    const s2 = plan.weeks[1]!.items.find((i) => i.item.id === 'S2-PS-OG-1-100-odd')!;
    const algAvailable = catalog.filter((q) => q.type === 'PS' && q.diff === 'E' && q.refs[0]!.book === 'og' && q.refs[0]!.family === 'alg').length;
    expect(s1.total).toBe(Math.min(15, algAvailable));
    expect(s1.refs!.every((r) => catalog.find((q) => q.id === canonical(r))!.refs[0]!.family === 'alg')).toBe(true);
    const s1odd = s1.refs!.filter((r) => Number(r.split(':')[1]) % 2 === 1).length;
    expect(s2.total).toBe(50 - s1odd);
    expect(s2.refs!.some((r) => s1.refs!.includes(r))).toBe(false);
  });

  it('un passage RC n’est jamais coupé entre deux séances ou deux semaines', () => {
    const passageOf = new Map(catalog.flatMap((q) => q.refs.map((r) => [r.ref, r.passage] as const)));
    const where = new Map<string, Set<string>>();
    for (const s of plan.sessions) {
      for (const r of s.refs ?? []) {
        const p = passageOf.get(r);
        if (!p) continue;
        where.set(p, (where.get(p) ?? new Set()).add(s.id));
      }
    }
    for (const [p, ids] of where) expect(ids.size, p).toBe(1);
  });

  it('aucune séance les 24 et 25 déc., ni les jours sur site (lun., mer.)', () => {
    for (const s of plan.sessions.filter((x) => x.date && !x.fixedDate)) {
      expect(['2026-12-24', '2026-12-25']).not.toContain(s.date);
      expect([1, 3], `${s.id} le ${s.date}`).not.toContain(isoWeekday(s.date!));
    }
  });

  it('S1 est planifiée sur le week-end des 28–29 nov.', () => {
    const s1 = plan.sessions.filter((s) => s.week === 'S1' && s.date && !s.carried);
    expect(s1.length).toBeGreaterThan(0);
    expect(new Set(s1.map((s) => s.date))).toEqual(new Set(['2026-11-28', '2026-11-29']));
  });

  it('un mock occupe toute la journée', () => {
    for (const d of ['2026-12-12', '2027-01-02', '2027-01-16']) {
      const that = plan.sessions.filter((s) => s.date === d);
      expect(that.map((s) => s.kind), d).toEqual(['mock']);
    }
  });

  it('la capacité d’une journée n’est jamais dépassée (sauf séance seule ou date imposée)', () => {
    const byDay = new Map<string, number[]>();
    for (const s of plan.sessions.filter((x) => x.date && !x.fixedDate)) {
      byDay.set(s.date!, [...(byDay.get(s.date!) ?? []), s.minutes]);
    }
    for (const [d, mins] of byDay) {
      const cap = settings.week[isoWeekday(d) as 1].minutes;
      if (mins.length > 1) expect(mins.reduce((a, b) => a + b, 0), d).toBeLessThanOrEqual(cap);
    }
  });
});

describe('plan — retard et ordre de coupe', () => {
  // Rien de fait au 1er déc. : les séances du 28–29 nov. sont en retard.
  const base = ctx('2026-12-01');
  const plan0 = buildPlan(base);

  it('détecte les séances passées non faites (hors dates imposées)', () => {
    expect(plan0.late.length).toBeGreaterThan(1);
    expect(plan0.late.every((s) => compareLocal(s.date!, '2026-12-01') < 0 && !s.fixedDate)).toBe(true);
  });

  it('retard de 3 séances : la proposition ne touche jamais aux éléments protégés', () => {
    // On marque faites toutes les séances en retard sauf 3.
    const done = new Map<string, string>();
    for (const s of plan0.late.slice(3)) for (const r of s.refs ?? []) done.set(canonical(r), '2026-11-29');
    const state = plan0.late.slice(3).filter((s) => !s.refs).reduce((st, s) => markItemDone(st, s.id, '2026-11-29', true), base.state);
    const c = { ...base, done, state };
    const plan = buildPlan(c);
    expect(plan.late).toHaveLength(3);
    const p = proposeCuts(plan, { ...c, strongestSection: 'Quant' })!;
    expect(p.lateCount).toBe(3);
    const protectedIds = new Set(plan.sessions.filter((s) => s.protected).map((s) => s.id));
    for (const g of p.groups) {
      for (const r of g.refs) {
        const t = cutTierOf(r, { strongestSection: 'Quant', catalog });
        expect(t, r).not.toBeNull();
        const type = catalog.find((q) => q.refs.some((x) => x.ref === r))!.type;
        expect(['DS', 'TPA', 'CR']).not.toContain(type);
      }
      for (const id of g.items) expect(protectedIds.has(id)).toBe(false);
    }
    // Tiers dans l'ordre de coupe.
    const tiers = p.groups.map((g) => g.tier);
    expect([...tiers].sort((a, b) => a - b)).toEqual(tiers);
    expect(p.freedMinutes).toBeGreaterThanOrEqual(Math.min(p.needMinutes, p.freedMinutes));
  });

  it('une seule séance en retard : rattrapage, sans proposition de coupe', () => {
    const done = new Map<string, string>();
    for (const s of plan0.late.slice(1)) for (const r of s.refs ?? []) done.set(canonical(r), '2026-11-29');
    const state = plan0.late.slice(1).filter((s) => !s.refs).reduce((st, s) => markItemDone(st, s.id, '2026-11-29', true), base.state);
    // Débordement neutralisé : ce test isole la règle du retard.
    const c = { ...base, done, state: { ...state, overflowAck: 1e9 } };
    const plan = buildPlan(c);
    expect(plan.late).toHaveLength(1);
    expect(proposeCuts(plan, c)).toBeNull();
    const today = buildToday(plan, c);
    expect(today.items.some((i) => i.kind === 'catchup')).toBe(true);
  });

  it('ordre de coupe : niveaux 3 et 4 indisponibles tant que la section la plus forte est inconnue', () => {
    const p = proposeCuts(plan0, base)!;
    expect(p.unavailable.map((u) => u.tier)).toEqual([3, 3.5, 4]);
    expect(p.groups.every((g) => g.tier <= 2)).toBe(true);
  });

  it('rang de coupe de chaque type de question', () => {
    const c = { strongestSection: 'Verbal' as const, catalog };
    expect(cutTierOf('qr:10', c)).toBe(1); // Easy Reviews
    expect(cutTierOf('og:40', c)).toBe(2); // QR Easy pair OG
    expect(cutTierOf('og:41', c)).toBeNull(); // QR Easy impair OG
    expect(cutTierOf('vr:60', c)).toBe(3); // Medium Reviews, section forte
    expect(cutTierOf('vr:120', c)).toBe(3.5); // Hard Reviews (RC), section forte
    expect(cutTierOf('og:562', c)).toBe(4); // Hard OG RC pair, section forte : coupé
    expect(cutTierOf('og:561', c)).toBeNull(); // Hard OG impair : gardé
    expect(cutTierOf('og:790', c)).toBeNull(); // CR : jamais
    expect(cutTierOf('og:300', c)).toBeNull(); // DS : jamais
    expect(cutTierOf('og:410', c)).toBeNull(); // TPA : jamais
    expect(cutTierOf('vr:250', c)).toBeNull(); // CR des Reviews : jamais
    expect(cutTierOf('qr:10', { ...c, weakFamilies: new Set(['alg']) }, 'alg')).toBeNull(); // notion faible
  });

  it('accepter : questions coupées retirées, plan replanifié à partir d’aujourd’hui, protégés intacts', () => {
    const p = proposeCuts(plan0, base)!;
    const state = acceptCuts(base.state, p, '2026-12-01', NOW);
    const plan = buildPlan({ ...base, state });
    expect(plan.late).toHaveLength(0);
    const cut = new Set(state.cutRefs);
    expect(allRefs(plan).some((r) => cut.has(canonical(r)))).toBe(false);
    const prot = (x: ReturnType<typeof buildPlan>) =>
      x.sessions.filter((s) => s.protected).flatMap((s) => s.refs ?? [s.id]).sort();
    expect(prot(plan)).toEqual(prot(plan0));
    expect(state.log.at(-1)!.action).toBe('cut');
  });

  it('refuser : rien n’est coupé, la suite est décalée et le retard disparaît', () => {
    const state = refuseCuts(base.state, '2026-12-01', NOW);
    const plan = buildPlan({ ...base, state });
    // Les éléments à date fixe ne bougent pas.
    const fixed = (x: ReturnType<typeof buildPlan>) => x.sessions.filter((s) => s.fixedDate).map((s) => `${s.id}@${s.date}`).sort();
    expect(fixed(plan)).toEqual(fixed(plan0));
    expect(plan.sessions.filter((s) => s.fixedDate).every((s) => s.date === s.fixedDate)).toBe(true);
    expect(plan.late).toHaveLength(0);
    expect(allRefs(plan).length).toBe(allRefs(plan0).length);
    expect(plan.sessions.filter((s) => s.date && !s.fixedDate).every((s) => compareLocal(s.date!, '2026-12-01') >= 0)).toBe(true);
  });
});

describe('plan — changement de scénario', () => {
  it('bascule A → B le 3 janv. : S7 à S11 reconstruits sans reproposer les questions faites', () => {
    const done = new Map<string, string>();
    // Faites avant la bascule : S1–S6 entiers + quelques questions des futures plages B.
    const planA = buildPlan(ctx('2027-01-03', {}, { scenario: 'A' }));
    for (const s of planA.sessions) for (const r of s.refs ?? []) done.set(canonical(r), '2026-12-20');
    for (const n of [190, 191, 192, 60, 61, 85, 87]) {
      done.set(canonical(n < 100 && n !== 85 && n !== 87 ? `vr:${n}` : n === 85 || n === 87 ? `qr:${n}` : `vr:${n}`), '2026-12-28');
    }
    const st = switchScenario({ ...defaultPlanState(NOW), scenario: 'A' }, 'B', '2027-01-03', NOW);
    const planB = buildPlan({ ...ctx('2027-01-03'), state: st, done });
    const weeks = planB.weeks.map((w) => w.week.id);
    expect(weeks).toContain('S7-B');
    expect(weeks).not.toContain('S7-A');
    const reproposed = allRefs(planB).filter((r) => done.has(canonical(r)));
    expect(reproposed).toEqual([]);
    // Les plages B restent complètes hormis les questions faites.
    const s7b = planB.weeks.find((w) => w.week.id === 'S7-B')!;
    const cr = s7b.items.find((i) => i.item.id === 'S7-B-CR-VR-188-235')!;
    expect(cr.total).toBe(48);
    expect(cr.done).toBe(3);
    expect(cr.sessions.flatMap((s) => s.refs!)).toHaveLength(45);
    // Rien n'est planifié avant la date de bascule.
    expect(planB.sessions.filter((s) => s.date && !s.fixedDate).every((s) => compareLocal(s.date!, '2027-01-03') >= 0)).toBe(true);
  });

  it('A puis retest : S8-B à S11-B après le test du 9 janv., sans S7-B', () => {
    const done = new Map<string, string>([['og:365', '2027-01-07'], ['og:366', '2027-01-07']]);
    const st = switchScenario({ ...defaultPlanState(NOW), scenario: 'A' }, 'A-retest', '2027-01-10', NOW);
    const plan = buildPlan({ ...ctx('2027-01-10'), state: st, done });
    expect(plan.weeks.map((w) => w.week.id)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7-A', 'S8-B', 'S9-B', 'S10-B', 'S11-B']);
    expect(allRefs(plan)).not.toContain('og:365');
    expect(allRefs(plan)).not.toContain('og:366');
  });

  it('l’appli ne change jamais de scénario seule', () => {
    const c = ctx('2027-01-04');
    expect(buildPlan(c).scenario).toBe('undecided');
    expect(buildToday(buildPlan(c), c).scenarioLabel).toMatch(/non décidé/);
  });
});

describe('Aujourd’hui', () => {
  it('jour de télétravail : séances du plan avec « Pourquoi ? » et temps disponible', () => {
    const c = ctx('2026-12-01', {}, { rebaseOn: '2026-12-01', overflowAck: 1e9 });
    const t = buildToday(buildPlan(c), c);
    expect(t.dayKind).toBe('remote');
    expect(t.availableMinutes).toBe(120);
    const sessions = t.items.filter((i) => i.kind === 'session');
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions[0]!.why.join(' ')).toMatch(/Plan S\d/);
    expect(t.proposal).toBeNull();
  });

  it('24 et 25 déc. : rien à faire', () => {
    for (const d of ['2026-12-24', '2026-12-25']) {
      const c = ctx(d, {}, { rebaseOn: d });
      const t = buildToday(buildPlan(c), c);
      expect(t.dayKind).toBe('blackout');
      expect(t.availableMinutes).toBe(0);
      expect(t.items.filter((i) => i.kind !== 'milestone').map((i) => i.kind)).toEqual(['info']);
    }
  });

  it('jour du mock 1 : le jalon passe avant les séances ; les révisions dues passent avant tout', () => {
    const c = ctx('2026-12-12', {}, { rebaseOn: '2026-12-12' });
    const due = Array.from({ length: 4 }, (_, i) => ({
      entry: { id: `e${i}`, ref: `og:${620 + i}`, date: '2026-12-09', type: 'CR' } as never,
      step: 'J+3' as const,
      due: '2026-12-12',
      late: 0,
      minutes: 4,
    }));
    const t = buildToday(buildPlan(c), c, due);
    expect(t.items[0]!.kind).toBe('reviews');
    expect(t.items[1]!.title).toBe('Examen blanc n° 1');
    expect(t.items.some((i) => i.title.startsWith('Réserver le test'))).toBe(true);
  });

  it('rappel « Réserver le 9 janv. » : chaque jour jusqu’au 13 déc., sauf une fois coché', () => {
    const show = (d: string, state: Partial<PlanState> = {}) => {
      const c = ctx(d, {}, { rebaseOn: d, ...state });
      return buildToday(buildPlan(c), c).items.some((i) => i.title.startsWith('Réserver le test du 9 janv.'));
    };
    expect(show('2026-11-30')).toBe(true);
    expect(show('2026-12-13')).toBe(true);
    expect(show('2026-12-14')).toBe(false);
    expect(show('2026-12-10', { doneItems: { 'S3-RESERVER-9-JANV': '2026-12-09' } })).toBe(false);
    expect(show('2026-12-09', { doneItems: { 'S3-RESERVER-9-JANV': '2026-12-09' } })).toBe(true); // coché aujourd'hui
  });

  it('rappel « Réserver le 6 févr. » : chaque jour, quel que soit le scénario, jusqu’à ce qu’il soit coché', () => {
    const show = (d: string, state: Partial<PlanState> = {}) => {
      const c = ctx(d, {}, { rebaseOn: d, ...state });
      return buildToday(buildPlan(c), c).items.some((i) => i.title.startsWith('Réserver le test du 6 févr.'));
    };
    for (const d of ['2026-11-28', '2026-11-30', '2026-12-24', '2027-01-20']) expect(show(d), d).toBe(true);
    expect(show('2027-01-05', { scenario: 'A' })).toBe(true);
    expect(show('2026-12-02', { doneItems: { 'S1-RESERVER-6-FEVR': '2026-12-01' } })).toBe(false);
    const c = ctx('2026-12-02', {}, { rebaseOn: '2026-12-02' });
    const plan = buildPlan(c);
    expect(plan.weeks[0]!.items.find((i) => i.item.id === 'S1-RESERVER-6-FEVR')!.state).toBe('à venir');
  });

  it('jour sur site sans révision : message dédié', () => {
    const c = ctx('2026-12-02', {}, { rebaseOn: '2026-12-02' });
    const t = buildToday(buildPlan(c), c);
    expect(t.dayKind).toBe('onsite');
    expect(t.items.find((i) => i.kind === 'info')!.title).toMatch(/révisions J\+3/);
  });

  it('sans pack : les plages restent planifiées, les filtres sont signalés', () => {
    const c = ctx('2026-11-28', { catalog: null });
    const plan = buildPlan(c);
    expect(plan.sessions.some((s) => s.itemId === 'S1-CR-OG-620-634' && s.refs?.length === 15)).toBe(true);
    expect(buildToday(plan, c).notices[0]).toMatch(/Pack privé non importé/);
  });
});

describe('décision du 30/11 : notion, blocs de fin de créneau, débordement', () => {
  it('20 min de notion en S1–S3 seulement ; la revue reste aussi longue que la résolution', () => {
    const cr15 = Array.from({ length: 15 }, (_, i) => `og:${680 + i}`);
    expect(sessionMinutes(cr15, 15, 'CR', settings, 0, 20)).toBe(80); // 20 + 2 × 15 × 117 s = 78,5 → 80
    expect(sessionMinutes(cr15, 15, 'CR', settings, 0, 0)).toBe(60); // 2 × 29,25 min = 58,5 → 60
    const plan = buildPlan(ctx('2026-11-28'));
    const byWeek = (w: string) => plan.sessions.filter((s) => s.week === w && s.refs && !s.isBlock);
    expect(byWeek('S2').every((s) => s.notionMin === 20)).toBe(true);
    expect(byWeek('S4').every((s) => s.notionMin === 0)).toBe(true);
    expect(byWeek('S9-B').every((s) => s.notionMin === 0)).toBe(true);
  });

  it('fins de créneau : blocs de 5 (S1–S3) ou 10 (S4+), sans notion, sans doublon ni dépassement', () => {
    const plan = buildPlan(ctx('2026-11-28'));
    const blocks = plan.sessions.filter((s) => s.isBlock);
    expect(blocks.length).toBeGreaterThan(5);
    for (const b of blocks) {
      const early = ['S1', 'S2', 'S3'].includes(b.week);
      expect(b.count, b.id).toBeLessThanOrEqual(early ? 5 : 10);
      expect(b.notionMin).toBe(0);
      expect(b.date).not.toBeNull();
    }
    const refs = allRefs(plan).map(canonical);
    expect(new Set(refs).size).toBe(refs.length);
    // Un bloc est toujours fait avant le reste de sa séance (ordre du livre conservé).
    for (const b of blocks) {
      const parentId = b.id.split('.b')[0]!;
      const parent = plan.sessions.find((s) => s.id === parentId)!;
      if (parent.date) expect(compareLocal(b.date!, parent.date) <= 0, b.id).toBe(true);
    }
  });

  it('le remplissage réduit fortement le débordement', () => {
    const plan = buildPlan(ctx('2026-12-01', {}, { rebaseOn: '2026-12-01' }));
    const overflowMin = plan.overflow.reduce((s, x) => s + x.minutes, 0);
    // Les 7 vendredis générés (45 min, décision du 2/12) ajoutent ≈ 5 h 15 : le débordement reste borné
    // et passe par l'ordre de coupe ; il ne touche que la fin du plan.
    expect(overflowMin).toBeLessThan(13 * 60);
    expect(plan.overflow.every((s) => ['S9-B', 'S10-B', 'S11-B'].includes(s.week))).toBe(true);
  });

  it('vendredis S4 à S10 : 10 questions TA/GI générées, Data Insights, jamais coupées', () => {
    const plan = buildPlan(ctx('2026-11-28'));
    const gen = plan.sessions.filter((s) => s.kind === 'generated');
    expect(gen.map((s) => s.week)).toEqual(['S4', 'S5', 'S6', 'S7-B', 'S8-B', 'S9-B', 'S10-B']);
    expect(gen.map((s) => s.date)).toEqual(['2026-12-18', '2026-12-26', '2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29']);
    // Le 25 déc. (sans GMAT) glisse au samedi 26.
    expect(gen.every((s) => s.protected && s.minutes === 45 && s.gen?.count === 10 && s.gen.types.join() === 'TA,GI,MSR')).toBe(true);
    for (const s of gen.filter((x) => x.date !== '2026-12-26')) expect(isoWeekday(s.date!)).toBe(5);
    // Scénario A : rien le vendredi 8 janv. (veille du test : relecture du carnet seulement, décision du 3/12).
    const a = buildPlan(ctx('2026-11-28', {}, { scenario: 'A' }));
    expect(a.sessions.filter((s) => s.kind === 'generated').map((s) => s.week)).toEqual(['S4', 'S5', 'S6']);
    expect(a.sessions.filter((s) => s.date === '2027-01-08').map((s) => s.kind)).not.toContain('generated');
    // Jamais proposé à la coupe.
    const p = proposeCuts(buildPlan(ctx('2026-12-01')), ctx('2026-12-01'));
    expect(p?.groups.flatMap((g) => g.items).some((id) => id.includes('GEN-DI')) ?? false).toBe(false);
  });

  it('débordement : proposé à la coupe, puis plus reproposé après refus tant qu’il n’augmente pas', () => {
    const c = ctx('2026-12-01', {}, { rebaseOn: '2026-12-01' });
    const plan = buildPlan(c);
    expect(plan.overflow.length).toBeGreaterThan(0);
    const p = proposeCuts(plan, c)!;
    expect(p.lateCount).toBe(0);
    expect(p.overflowMinutes).toBe(plan.overflow.reduce((s, x) => s + x.minutes, 0));
    const refused = decideCuts(c, p, false, NOW);
    expect(refused.rebaseOn).toBe('2026-12-01');
    expect(refused.overflowAck).toBe(p.overflowMinutes);
    expect(proposeCuts(buildPlan({ ...c, state: refused }), { ...c, state: refused })).toBeNull();
    // S'il augmente (ex. une semaine perdue), on repropose.
    const later = { ...c, today: '2026-12-15', state: { ...refused, rebaseOn: '2026-12-15' } };
    expect(proposeCuts(buildPlan(later), later)).not.toBeNull();
  });

  it('accepter une coupe de débordement : questions retirées, reste signalé sans relance', () => {
    const c = ctx('2026-12-01', {}, { rebaseOn: '2026-12-01' });
    const p = proposeCuts(buildPlan(c), c)!;
    const st = decideCuts(c, p, true, NOW);
    const after = buildPlan({ ...c, state: st });
    expect(st.cutRefs.length).toBe(p.groups.reduce((s, g) => s + g.refs.length, 0));
    expect(st.overflowAck).toBe(after.overflow.reduce((s, x) => s + x.minutes, 0));
    expect(proposeCuts(after, { ...c, state: st })).toBeNull();
  });

  it('Aujourd’hui affiche le temps restant du créneau pour les révisions ou le calcul mental', () => {
    let found = false;
    for (let d = '2026-12-01'; d <= '2026-12-20' && !found; d = addDays(d, 1)) {
      const c = ctx(d, {}, { rebaseOn: '2026-12-01', overflowAck: 1e9 });
      const free = buildToday(buildPlan(c), c).items.find((i) => i.kind === 'free');
      if (free) {
        found = true;
        expect(free.minutes).toBeGreaterThanOrEqual(10);
        expect(free.detail).toMatch(/Révisions J\+3 \/ J\+10.*calcul mental/);
      }
    }
    expect(found).toBe(true);
  });
});

describe('Aujourd’hui : révisions dans le créneau du jour (décision du 30/11)', () => {
  const dueN = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      entry: { id: `e${i}`, ref: `og:${620 + i}`, date: '2026-11-25', type: 'CR' } as never,
      step: 'J+3' as const,
      due: addDays('2026-11-28', i % 3),
      late: 3,
      minutes: 4,
    }));

  it('jour sur site : 45 min de révisions, le reste reporté et montré', () => {
    const c = ctx('2026-12-02', {}, { rebaseOn: '2026-12-02', overflowAck: 1e9 });
    const t = buildToday(buildPlan(c), c, dueN(15));
    const r = t.items.find((i) => i.kind === 'reviews')!;
    expect(r.reviews!.budget).toBe(45);
    expect(r.reviews!.fit).toHaveLength(11); // 11 × 4 min = 44 min
    expect(r.reviews!.carried).toHaveLength(4);
    expect(r.detail).toBe('11 tiennent aujourd’hui (≈ 44 min) · 4 reportées');
    expect(r.why.join(' ')).toMatch(/Reportées : OG 631/);
    expect(t.items[0]!.kind).toBe('reviews'); // toujours en premier
  });

  it('jour de télétravail avec révisions dues : 15 min réservées, le plan en tient compte', () => {
    const c = ctx('2026-12-01', { reviewDays: new Set(['2026-12-01']) }, { rebaseOn: '2026-12-01', overflowAck: 1e9 });
    const plan = buildPlan(c);
    const planned = plan.sessions.filter((s) => s.date === '2026-12-01' && !s.fixedDate).reduce((a, s) => a + s.minutes, 0);
    expect(planned).toBeLessThanOrEqual(105); // 2 h − 15 min
    const r = buildToday(plan, c, dueN(5)).items.find((i) => i.kind === 'reviews')!;
    expect(r.reviews!.budget).toBe(15 + Math.max(0, 105 - planned));
    expect(r.reviews!.fit.length).toBeGreaterThanOrEqual(3); // 3 × 4 min tiennent dans 15 min
    expect(r.why.join(' ')).toMatch(/15 min réservées/);
  });

  it('sans révision due, rien n’est réservé', () => {
    const c = ctx('2026-12-01', { reviewDays: new Set() }, { rebaseOn: '2026-12-01', overflowAck: 1e9 });
    expect(planCapacity('2026-12-01', settings, new Set())).toBe(120);
    expect(planCapacity('2026-12-01', settings, new Set(['2026-12-01']))).toBe(105);
    expect(planCapacity('2026-12-05', settings, new Set(['2026-12-05']))).toBe(210); // week-end : pas de réserve
    expect(buildToday(buildPlan(c), c, []).items.some((i) => i.kind === 'reviews')).toBe(false);
  });

  it('bug du 6 déc. : révisions reportées de l’entraîneur (sans référence) et d’un générateur → pas de plantage, libellés lisibles', () => {
    const odd = [
      { entry: { id: 't1', ref: '', book: 'Entraîneur', notion: 'Statistiques — Median', date: '2026-12-03', type: 'PS' }, step: 'J+3' as const, due: '2026-12-06', late: 0, minutes: 4 },
      { entry: { id: 'g1', ref: 'gen:ta:1:2:12345', book: 'Générateur TA', notion: 'TA niveau 2', date: '2026-12-03', type: 'TA' }, step: 'J+3' as const, due: '2026-12-06', late: 0, minutes: 4 },
    ] as never[];
    // 24 déc. : aucun temps GMAT, tout est reporté et listé dans le « Pourquoi ? ».
    const c = ctx('2026-12-24', {}, { rebaseOn: '2026-12-24', overflowAck: 1e9 });
    const r = buildToday(buildPlan(c), c, [...dueN(2), ...odd]).items.find((i) => i.kind === 'reviews')!;
    expect(r.reviews!.carried).toHaveLength(4);
    const why = r.why.join(' ');
    expect(why).toContain('Entraîneur · Statistiques — Median (J+3');
    expect(why).toContain('TA généré · niv. 2');
    expect(why).toContain('OG 620');
  });

  it('24 déc. : rien ne tient, tout est reporté', () => {
    const c = ctx('2026-12-24', {}, { rebaseOn: '2026-12-24', overflowAck: 1e9 });
    const r = buildToday(buildPlan(c), c, dueN(3)).items.find((i) => i.kind === 'reviews')!;
    expect(r.reviews!.fit).toHaveLength(0);
    expect(r.reviews!.carried).toHaveLength(3);
  });
});

describe('avance des séances (décision du 30/11)', () => {
  // Créneaux plus larges que le plan : la file se vide, les séances de la semaine suivante avancent.
  const roomy = defaultSettings(NOW);
  for (const k of [2, 4, 5] as const) roomy.week[k].minutes = 240;
  const plan = buildPlan({ ...ctx('2026-11-28'), settings: roomy });
  const weekStart = Object.fromEntries(WEEKS.map((w) => [w.id, w.start]));
  const rank = { E: 0, M: 1, H: 2 } as const;
  const dated = plan.sessions.filter((s) => s.date && !s.fixedDate).sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0));

  it('des séances sont avancées, jamais de plus de 7 jours', () => {
    const adv = plan.sessions.filter((s) => s.advanced);
    expect(adv.length).toBeGreaterThan(0);
    for (const s of adv) {
      const lead = daysBetweenLocal(s.date!, weekStart[s.week]!);
      expect(lead, s.id).toBeGreaterThan(0);
      expect(lead, s.id).toBeLessThanOrEqual(MAX_ADVANCE_DAYS);
    }
  });

  it('les éléments à date fixe ne bougent jamais', () => {
    for (const s of plan.sessions.filter((x) => x.fixedDate)) expect(s.date, s.id).toBe(s.fixedDate);
  });

  it('ordre Easy → Medium → Hard d’un même type respecté', () => {
    for (const t of ['PS', 'DS', 'TPA', 'RC', 'CR'] as const) {
      const seq = dated.filter((s) => s.type === t && s.diff && s.refs?.every((r) => r.startsWith('og:')));
      for (let i = 1; i < seq.length; i++) {
        expect(rank[seq[i]!.diff!] >= rank[seq[i - 1]!.diff!], `${t} : ${seq[i - 1]!.id} (${seq[i - 1]!.date}) puis ${seq[i]!.id} (${seq[i]!.date})`).toBe(true);
      }
    }
  });

  it('ordre cours → série : une série ne passe jamais avant le cours qui la prépare', () => {
    for (const c of plan.sessions.filter((s) => s.kind === 'course' && s.covers && s.date)) {
      const sameWeekSeries = plan.sessions.filter((s) => s.week === c.week && s.type && c.covers!.includes(s.type) && s.date);
      for (const s of sameWeekSeries) expect(s.date! >= c.date!, `${s.id} (${s.date}) avant ${c.id} (${c.date})`).toBe(true);
    }
  });

  it('une série ne passe jamais devant une autre du même type (plages dans l’ordre du plan)', () => {
    const real = buildPlan(ctx('2026-11-30', {}, { rebaseOn: '2026-11-30' }));
    const order = real.sessions.filter((s) => s.refs?.length && s.date && !s.fixedDate);
    for (const t of ['PS', 'DS', 'TPA', 'RC', 'CR'] as const) {
      const seq = order.filter((s) => s.type === t).sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0));
      const firstRefs = seq.map((s) => s.refs![0]!);
      const planOrder = real.sessions.filter((s) => s.type === t && s.refs?.length && s.date && !s.fixedDate).map((s) => s.refs![0]!);
      // L'ordre des dates suit l'ordre du plan (même date : indifférent).
      for (let i = 1; i < seq.length; i++) {
        const prev = planOrder.indexOf(firstRefs[i - 1]!);
        const cur = planOrder.indexOf(firstRefs[i]!);
        if (seq[i]!.date !== seq[i - 1]!.date) expect(cur > prev, `${t} : ${seq[i - 1]!.id} puis ${seq[i]!.id}`).toBe(true);
      }
    }
  });
});

function daysBetweenLocal(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

describe('VRv 239 / OG 741 : deux entrées distinctes (décision du 3/12)', () => {
  it('OG 741 planifiée normalement dans sa plage, sans blocage', () => {
    const p = buildPlan(ctx('2026-11-28'));
    const it = p.weeks.flatMap((w) => w.items).find((i) => i.item.id === 'S8-B-CR-OG-738-770')!;
    expect(it.blocked ?? []).toEqual([]);
    expect(it.total).toBe(33);
    expect(p.sessions.flatMap((s) => s.refs ?? [])).toContain('og:741');
  });

  it('chacune est sa propre question : faire l’une ne rend pas l’autre « faite »', () => {
    expect(canonical('vr:239')).toBe('vr:239');
    expect(canonical('vr:155')).toBe('og:667'); // le vrai doublon reste fusionné
    const r = composeSession({ book: 'vr', mode: 'range', range: '236-240', onlyNew: true, onlyFailed: false }, catalog, new Set(['og:741']), new Set());
    expect(r).toContain('vr:239');
    const o = composeSession({ book: 'og', mode: 'range', range: '738-745', onlyNew: true, onlyFailed: false }, catalog, new Set(['vr:239']), new Set());
    expect(o).toContain('og:741');
  });
});

describe('plan reconstruit : les cours déjà faits ne reprennent pas de temps', () => {
  const courses = ['S1-COURS-OG2', 'S1-COURS-OG5-DS', 'S2-COURS-OG3', 'S2-COURS-OG7', 'S3-COURS-OG5-TPA'];
  const doneItems = Object.fromEntries(courses.map((id) => [id, '2026-12-08']));
  const at = (items: Record<string, string>) => buildPlan(ctx('2026-12-28', {}, { rebaseOn: '2026-12-28', doneItems: items }));

  it('ils gardent leur date et restent faits', () => {
    const p = at(doneItems);
    for (const id of courses) {
      const s = p.sessions.find((x) => x.id === id)!;
      expect(s.date, id).toBe('2026-12-08');
      expect(p.isDone(s), id).toBe(true);
    }
    expect(p.late).toEqual([]);
  });

  it('le temps libéré sert à la suite du plan', () => {
    const minutes = (p: ReturnType<typeof buildPlan>) => p.overflow.reduce((s, x) => s + x.minutes, 0);
    expect(minutes(at(doneItems))).toBeLessThan(minutes(at({})));
  });

  it('un cours pas encore fait reste planifié', () => {
    const s = at({}).sessions.find((x) => x.id === 'S1-COURS-OG2')!;
    expect(compareLocal(s.date!, '2026-12-28')).toBeGreaterThanOrEqual(0);
  });
});

describe('plan du 13 févr. (décision du 27/12)', () => {
  const weeks = weeksFor('F13');
  const items = itemsFor('F13');
  const state = switchScenario(defaultPlanState(NOW), 'F13', '2026-12-28', NOW);
  const plan = buildPlan(ctx('2026-12-28', {}, state));

  it('semaines contiguës S1 à S12, test le samedi 13 févr.', () => {
    expect(weeks.map((w) => w.id)).toEqual(Array.from({ length: 12 }, (_, i) => `S${i + 1}`));
    for (let i = 1; i < weeks.length; i++) expect(addDays(weeks[i - 1]!.end, 1)).toBe(weeks[i]!.start);
    expect(items.filter((i) => i.kind === 'test').map((i) => i.date)).toEqual(['2027-02-13']);
    expect(isoWeekday('2027-02-13')).toBe(6);
  });

  it('mocks 1 à 5, sans rappel ni mock de l’ancien plan', () => {
    expect(items.filter((i) => i.kind === 'mock').map((i) => i.date)).toEqual(['2026-12-12', '2027-01-09', '2027-01-23', '2027-01-30', '2027-02-06']);
    expect(items.filter((i) => /6-FEVR|9-JANV|DECISION|-[AB]-/.test(i.id))).toEqual([]);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it('30 questions Data Insights générées par semaine du 28 déc. au 7 févr., 20 la semaine du test', () => {
    const count = (id: string) => items.filter((i) => i.week === id && i.gen).reduce((s, i) => s + i.gen!.count, 0);
    for (const id of ['S6', 'S7', 'S8', 'S9', 'S10', 'S11']) expect(count(id), id).toBe(30);
    expect(count('S12')).toBe(20);
    for (const i of items.filter((x) => x.gen && x.date)) {
      const w = weeks.find((x) => x.id === i.week)!;
      expect(compareLocal(i.date!, w.start) >= 0 && compareLocal(i.date!, w.end) <= 0, i.id).toBe(true);
    }
  });

  it('les séances du lundi et du mercredi ne prennent rien au reste du plan', () => {
    const extra = plan.sessions.filter((s) => /-GEN-DI-(LUN|MER)$/.test(s.id));
    expect(extra).toHaveLength(14);
    for (const s of extra) expect(planCapacity(s.date!, settings), s.id).toBe(0);
  });

  it('mêmes questions des livres que l’ancien plan B', () => {
    const refs = (sc: Scenario) =>
      buildPlan(ctx('2026-11-28', {}, { scenario: sc })).weeks.flatMap((w) => w.items.flatMap((i) => (i.item.kind === 'range' ? i.refs ?? [] : []))).sort();
    expect(refs('F13')).toEqual(refs('B'));
  });

  it('proposé à partir du 27 déc. seulement, jamais imposé ; l’ancien plan ne change pas', () => {
    expect(offerF13('undecided', '2026-12-26')).toBe(false);
    expect(offerF13('undecided', '2026-12-27')).toBe(true);
    expect(offerF13('F13', '2026-12-28')).toBe(false);
    expect(offerF13('B', '2027-02-13')).toBe(false);
    expect(itemsFor('B').filter((i) => i.kind === 'test').map((i) => i.date)).toEqual(['2027-02-06']);
    expect(itemsFor('B').some((i) => /-(LUN|MER)$/.test(i.id))).toBe(false);
  });

  it('lundi sur site : la séance générée est proposée', () => {
    const c = ctx('2026-12-28', {}, state);
    const v = buildToday(buildPlan(c), c);
    expect(v.items.find((i) => i.key === 'S6-GEN-DI-LUN')?.why.join(' ')).toContain('30 questions Data Insights par semaine');
  });
});
