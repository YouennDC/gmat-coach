import { describe, expect, it } from 'vitest';
import {
  alertsFor,
  planCancellation,
  replayDecisions,
  type Decision,
  propose,
  strongestWeakest,
  timeShareShift,
  validateMock,
  weakSection,
  type DecisionContext,
  type Mock,
} from '../src/domain/mocks';
import { applyDecision, buildPlan, defaultPlanState, type PlanContext } from '../src/domain/schedule';
import { defaultSettings } from '../src/domain/settings';
import { buildToday } from '../src/domain/today';
import { fakeCatalog } from './fixtures/fakeAtelier';

const settings = defaultSettings(new Date('2026-11-30T12:00:00Z'));
const NOW = new Date('2026-12-13T12:00:00Z');
const free: DecisionContext = { locked: false, arbiterPending: false, schoolPriority: null };
const mock = (n: number, total: number, q = 80, v = 80, di = 80, extra: Partial<Mock> = {}): Mock => ({
  id: `m${n}`,
  n,
  date: '2026-12-12',
  total,
  quant: q,
  verbal: v,
  di,
  order: ['Quant', 'DI', 'Verbal'],
  notes: '',
  updatedAt: '',
  ...extra,
});
const kind = (n: number, total: number, c: Partial<DecisionContext> = {}) => propose({ n, total }, { ...free, ...c }, settings).kind;

describe('saisie : valeurs impossibles refusées', () => {
  const ok = { n: 1, date: '2026-12-12', total: 605, quant: 80, verbal: 81, di: 79, order: ['Quant', 'DI', 'Verbal'] as const, notes: '' };
  it('accepte un mock valide', () => {
    expect(validateMock({ ...ok, order: [...ok.order] }, settings)).toEqual([]);
  });
  it('refuse un total hors bornes ou qui ne finit pas par 5', () => {
    expect(validateMock({ ...ok, order: [...ok.order], total: 600 }, settings).join()).toMatch(/finit toujours par 5/);
    expect(validateMock({ ...ok, order: [...ok.order], total: 815 }, settings).join()).toMatch(/entre 205 et 805/);
    expect(validateMock({ ...ok, order: [...ok.order], total: 195 }, settings).join()).toMatch(/entre 205 et 805/);
    expect(validateMock({ ...ok, order: [...ok.order], total: NaN }, settings).length).toBe(1);
  });
  it('refuse une section hors 60–90, un numéro, une date ou un ordre impossibles', () => {
    expect(validateMock({ ...ok, order: [...ok.order], quant: 91 }, settings).join()).toMatch(/Quant/);
    expect(validateMock({ ...ok, order: [...ok.order], di: 59 }, settings).join()).toMatch(/Data Insights/);
    expect(validateMock({ ...ok, order: [...ok.order], verbal: 80.5 }, settings).join()).toMatch(/Verbal/);
    expect(validateMock({ ...ok, order: [...ok.order], n: 7 }, settings).join()).toMatch(/1 à 6/);
    expect(validateMock({ ...ok, order: [...ok.order], date: '2026-02-30' }, settings).join()).toMatch(/Date/);
    expect(validateMock({ ...ok, order: ['Quant', 'Quant', 'DI'] }, settings).join()).toMatch(/Ordre/);
  });
});

describe('mock 1 (12 déc.)', () => {
  it('605 → « Garder le 6 févr., décision au mock 2 » (critère de fin de V1)', () => {
    const p = propose({ n: 1, total: 605 }, free, settings);
    expect(p.kind).toBe('keep-feb');
    expect(p.title).toBe('Garder le 6 févr., décision au mock 2');
    expect(p.scenario).toBeUndefined();
  });
  it('frontières 575/585 et 615/625 : décision reportée au mock 2', () => {
    for (const s of [575, 585, 615, 625]) expect(kind(1, s), String(s)).toBe('defer-mock2');
  });
  it('hors frontières : < 585 → B verrouillé ; 585–615 → garder le 6 févr. ; ≥ 625 → A probable', () => {
    expect(kind(1, 565)).toBe('B-locked');
    expect(propose({ n: 1, total: 565 }, free, settings).scenario).toBe('B');
    expect(kind(1, 595)).toBe('keep-feb');
    expect(kind(1, 605)).toBe('keep-feb');
    expect(kind(1, 635)).toBe('A-probable');
    expect(propose({ n: 1, total: 635 }, free, settings).scenario).toBeUndefined(); // pas de bascule avant le mock 2
  });
});

describe('mock 2 (2 janv.)', () => {
  it('frontières 605/615 et 635/645 : le mock 3 arbitre ; question « école prioritaire » posée', () => {
    for (const s of [605, 615, 635, 645]) {
      const p = propose({ n: 2, total: s }, free, settings);
      expect(p.kind, String(s)).toBe('arbiter-mock3');
      expect(p.asksPriority).toBe(true);
      expect(p.title).toMatch(/mardi 5 janv/);
    }
  });
  it('≥ 645 (hors frontière) → test le 9 janv.', () => {
    expect(propose({ n: 2, total: 655 }, free, settings)).toMatchObject({ kind: 'test-jan9', scenario: 'A' });
  });
  it('615–635 (hors frontières : 625) → A sécurité si école prioritaire, sinon B', () => {
    expect(propose({ n: 2, total: 625 }, { ...free, schoolPriority: true }, settings)).toMatchObject({ kind: 'A-safety', scenario: 'A-retest' });
    expect(propose({ n: 2, total: 625 }, { ...free, schoolPriority: false }, settings)).toMatchObject({ kind: 'B', scenario: 'B' });
    expect(propose({ n: 2, total: 625 }, free, settings).kind).toBe('B'); // non renseigné : B (la question est posée à la validation)
  });
  it('< 615 (hors frontière) → B', () => {
    expect(propose({ n: 2, total: 595 }, free, settings)).toMatchObject({ kind: 'B', scenario: 'B' });
  });
  it('B verrouillé au mock 1 : le mock 2 ne change rien', () => {
    expect(propose({ n: 2, total: 685 }, { ...free, locked: true }, settings).kind).toBe('record-only');
  });
});

describe('mock 3 arbitre : seuils du mock 2, sans garde-fou', () => {
  const arb = { ...free, arbiterPending: true };
  it('aux anciennes frontières, décision stricte', () => {
    expect(propose({ n: 3, total: 645 }, arb, settings)).toMatchObject({ kind: 'test-jan9', scenario: 'A' });
    expect(propose({ n: 3, total: 635 }, { ...arb, schoolPriority: true }, settings)).toMatchObject({ kind: 'A-safety' });
    expect(propose({ n: 3, total: 615 }, { ...arb, schoolPriority: false }, settings)).toMatchObject({ kind: 'B' });
    expect(propose({ n: 3, total: 605 }, arb, settings)).toMatchObject({ kind: 'B' });
    expect(propose({ n: 3, total: 645 }, arb, settings).asksPriority).toBe(true);
  });
  it('un mock 3 ordinaire (pas d’arbitrage en cours) ne décide rien', () => {
    expect(kind(3, 655)).toBe('record-only');
    expect(kind(4, 655)).toBe('record-only');
  });
});

describe('garde-fous et part du temps', () => {
  it('section très en dessous des deux autres (≥ 5 points sous leur moyenne)', () => {
    expect(weakSection({ quant: 85, verbal: 75, di: 80 }, settings)).toBe('Verbal'); // 75 ≤ 82,5 − 5
    expect(weakSection({ quant: 85, verbal: 77, di: 82 }, settings)).toBe('Verbal'); // 77 ≤ 83,5 − 5
    expect(weakSection({ quant: 85, verbal: 79, di: 82 }, settings)).toBeNull(); // 79 > 78,5
  });
  it('moins de 15 points entre mock 1 et mock 2 → « problème de méthode, pas de volume »', () => {
    const m1 = mock(1, 605);
    expect(alertsFor(mock(2, 615), [m1], settings).map((a) => a.kind)).toContain('slow-progress');
    expect(alertsFor(mock(2, 625), [m1], settings).map((a) => a.kind)).not.toContain('slow-progress');
    expect(alertsFor(mock(2, 615), [m1], settings).find((a) => a.kind === 'slow-progress')!.text).toMatch(/problème de méthode, pas de volume/);
  });
  it('+10 points de part du temps pour la section la plus basse, pris sur la plus haute, si l’écart dépasse 3', () => {
    const s = timeShareShift({ quant: 84, verbal: 79, di: 81 }, settings.timeShare, settings)!;
    expect(s).toMatchObject({ from: 'Quant', to: 'Verbal', points: 10 });
    expect(s.next.Verbal).toBeCloseTo(0.433, 3);
    expect(s.next.Quant).toBeCloseTo(0.233, 3);
    expect(timeShareShift({ quant: 82, verbal: 79, di: 81 }, settings.timeShare, settings)).toBeNull(); // écart 3 : pas plus de 3
  });
  it('sections la plus forte et la plus faible', () => {
    expect(strongestWeakest({ quant: 84, verbal: 79, di: 81 })).toEqual({ strongest: 'Quant', weakest: 'Verbal' });
  });
});

describe('validation : seule elle change le plan', () => {
  const catalog = fakeCatalog();
  const ctx = (state = defaultPlanState(NOW), extra: Partial<PlanContext> = {}): PlanContext => ({
    today: '2027-01-03',
    settings,
    catalog,
    state,
    done: new Map(),
    ...extra,
  });

  it('proposer ne change rien ; valider « test le 9 janv. » passe en scénario A', () => {
    const st = defaultPlanState(NOW);
    propose({ n: 2, total: 665 }, free, settings);
    expect(buildPlan(ctx(st)).scenario).toBe('undecided');
    const next = applyDecision(st, propose({ n: 2, total: 665 }, free, settings), '2027-01-03', NOW);
    expect(next.scenario).toBe('A');
    expect(next.rebaseOn).toBe('2027-01-03');
  });

  it('B verrouillé au mock 1 : scénario B et verrou', () => {
    const next = applyDecision(defaultPlanState(NOW), propose({ n: 1, total: 555 }, free, settings), '2026-12-13', NOW);
    expect(next).toMatchObject({ scenario: 'B', scenarioLocked: true });
  });

  it('mock 2 sur une frontière : le mock 3 du 16 janv. est avancé au mardi 5 janv.', () => {
    const next = applyDecision(defaultPlanState(NOW), propose({ n: 2, total: 615 }, free, settings), '2027-01-03', NOW);
    expect(next.arbiterMock3).toBe(true);
    expect(next.scenario).toBe('undecided');
    const plan = buildPlan(ctx(next));
    const mocks = plan.sessions.filter((s) => s.kind === 'mock').map((s) => `${s.label}@${s.date}`);
    expect(mocks).toContain('Examen blanc n° 3 (arbitre)@2027-01-05');
    expect(mocks.some((m) => m.endsWith('@2027-01-16'))).toBe(false);
    expect(mocks).toContain('Examen blanc n° 4@2027-01-23');
    // Le 5 janv. (mardi) est occupé par le mock : aucune autre séance ce jour-là.
    expect(plan.sessions.filter((s) => s.date === '2027-01-05').map((s) => s.kind)).toEqual(['mock']);
  });

  it('section la plus faible : S7-B commence par elle, S4 et S11-B résolus', () => {
    const plan = buildPlan(ctx(defaultPlanState(NOW), { today: '2026-12-13', weakestSection: 'Quant' }));
    const s7 = plan.weeks.find((w) => w.week.id === 'S7-B')!.items.filter((i) => i.item.kind === 'range');
    expect(s7[0]!.item.type).toBe('PS');
    const s4 = plan.weeks.find((w) => w.week.id === 'S4')!.items.find((i) => i.item.id === 'S4-WEAKEST-SECTION')!;
    expect(s4.refs!.length).toBe(30);
    expect(s4.refs!.every((r) => r.startsWith('og:'))).toBe(true);
    const s11 = plan.weeks.find((w) => w.week.id === 'S11-B')!.items.find((i) => i.item.id === 'S11-B-HARD-REVIEWS')!;
    expect(s11.refs!.every((r) => r.startsWith('qr:') && Number(r.split(':')[1]) >= 152)).toBe(true);
    expect(s11.refs!.length).toBeLessThanOrEqual(35);
  });

  it('rappel « vérifier sur mba.com les frais et délais de report » avant le 13 déc.', () => {
    const c = ctx(defaultPlanState(NOW), { today: '2026-12-01' });
    const t = buildToday(buildPlan(c), c);
    expect(t.items.some((i) => i.title === 'Vérifier sur mba.com les frais et délais de report du test')).toBe(true);
    const after = ctx(defaultPlanState(NOW), { today: '2026-12-14' });
    expect(buildToday(buildPlan(after), after).items.some((i) => i.title.startsWith('Vérifier sur mba.com'))).toBe(false);
  });
});

describe('modifier ou effacer un mock : annulation des décisions qui en dépendent', () => {
  const share = settings.timeShare;
  let t = 0;
  const dec = (mockId: string, n: number, total: number, kind: string, scenario?: string, extra: Partial<Decision> = {}): Decision => ({
    id: `d-${mockId}`,
    mockId,
    n,
    total,
    proposal: { kind: kind as never, scenario: scenario as never, title: `titre ${kind}`, detail: '', asksPriority: false },
    priority: null,
    alerts: [],
    shift: null,
    shiftApplied: false,
    status: 'validated',
    createdAt: '',
    decidedAt: `2027-01-0${++t}T10:00:00Z`,
    ...extra,
  });

  it('aucune décision validée : rien à annuler', () => {
    expect(planCancellation('m1', [dec('m1', 1, 605, 'keep-feb', undefined, { status: 'pending' })], replayDecisions([], share), share)).toBeNull();
  });

  it('rejouer les décisions restantes redonne l’état exact', () => {
    const shift = { from: 'Quant' as const, to: 'Verbal' as const, points: 10, next: share };
    const st = replayDecisions(
      [dec('m1', 1, 565, 'B-locked', 'B'), dec('m2', 2, 615, 'record-only', undefined, { shift, shiftApplied: true })],
      share,
    );
    expect(st).toMatchObject({ scenario: 'B', scenarioLocked: true, arbiterMock3: false });
    expect(st.timeShare.Verbal).toBeCloseTo(0.433, 3);
  });

  it('annuler l’arbitrage du mock 2 annule aussi la décision du mock 3 arbitre, qui sera reproposée', () => {
    t = 0;
    const all = [dec('m1', 1, 605, 'keep-feb'), dec('m2', 2, 615, 'arbiter-mock3'), dec('m3', 3, 625, 'A-safety', 'A-retest')];
    const current = replayDecisions(all, share);
    expect(current).toMatchObject({ scenario: 'A-retest', arbiterMock3: true });
    const p = planCancellation('m2', all, current, share)!;
    expect(p.cancel.map((d) => d.mockId)).toEqual(['m2', 'm3']);
    expect(p.after).toMatchObject({ scenario: 'undecided', arbiterMock3: false });
    expect(p.repropose).toEqual(['m3']);
    const text = p.changes.join(' | ');
    expect(text).toMatch(/Scénario : A puis retest le 6 févr\. → non décidé/);
    expect(text).toMatch(/mock 3 arbitre du 5 janv\. est retiré ; le mock 3 du 16 janv\. est rétabli/);
    expect(text).toMatch(/Décision annulée : mock 2 \(615\)/);
    expect(text).toMatch(/Décision annulée : mock 3 \(625\)/);
  });

  it('annuler un B verrouillé lève le verrou et rend la part du temps', () => {
    t = 0;
    const shift = { from: 'Quant' as const, to: 'DI' as const, points: 10, next: share };
    const all = [dec('m1', 1, 565, 'B-locked', 'B', { shift, shiftApplied: true })];
    const p = planCancellation('m1', all, replayDecisions(all, share), share)!;
    expect(p.after).toMatchObject({ scenario: 'undecided', scenarioLocked: false });
    expect(p.after.timeShare).toEqual(share);
    expect(p.changes.join(' ')).toMatch(/verrou « scénario B » est levé/);
    expect(p.changes.join(' ')).toMatch(/Part du temps/);
  });
});

it('deux décisions validées au même instant : seule la postérieure (n° plus grand) est annulée avec la cible', () => {
  const share = settings.timeShare;
  const same = '2027-01-03T10:00:00.000Z';
  const d = (mockId: string, n: number, kind: string): Decision => ({
    id: `d-${mockId}`, mockId, n, total: 605, proposal: { kind: kind as never, title: kind, detail: '', asksPriority: false },
    priority: null, alerts: [], shift: null, shiftApplied: false, status: 'validated', createdAt: '', decidedAt: same,
  });
  const all = [d('m2', 2, 'arbiter-mock3'), d('m1', 1, 'keep-feb')];
  expect(planCancellation('m2', all, replayDecisions(all, share), share)!.cancel.map((x) => x.mockId)).toEqual(['m2']);
  expect(planCancellation('m1', all, replayDecisions(all, share), share)!.cancel.map((x) => x.mockId)).toEqual(['m1', 'm2']);
});
