import { describe, expect, it } from 'vitest';
import { DEFAULT_RECO, weakness, type NotionInfo } from '../src/domain/weakness';
import { buildFreeToday, buildToday, FREE_RENFORT_MIN, withRecommendations } from '../src/domain/today';
import { buildPlan, defaultPlanState, type PlanContext } from '../src/domain/schedule';
import { defaultSettings, resolvePlanMode, withDefaults } from '../src/domain/settings';
import { dueReviews, entryFromDrill } from '../src/domain/log';
import { DRILL_LABEL, generateDrill, plainText } from '../src/gen/drill';
import type { Attempt } from '../src/domain/session';
import { fakeCatalog } from './fixtures/fakeAtelier';

// Mode libre (9/12) : choix du mode, et Aujourd'hui « Sans plan » (révisions dues, renfort, calcul, générateurs).
const S = DEFAULT_RECO;
const settings = defaultSettings(new Date('2026-12-01T12:00:00Z'));
const noInfo = (): NotionInfo | undefined => undefined;
let n = 0;
const genErr = (localDate: string): Attempt => ({
  id: `g${++n}`,
  questionId: 'gen:gi:1:3:5',
  ref: 'gen:gi:1:3:5',
  sessionId: 's',
  at: `${localDate}T10:00:00Z`,
  localDate,
  answer: null,
  correct: false,
  guessed: false,
  seconds: 60,
  targetSec: 135,
  status: 'faux',
  type: 'GI',
  diff: 'M',
  source: 'generated',
});

function drillEntry(localDate: string) {
  const q = generateDrill('stat', 1, 4242)!;
  return entryFromDrill(
    { id: 'd1', ref: q.id, localDate, seconds: 20, given: '0' },
    { moduleLabel: DRILL_LABEL[q.module], sub: q.sub, question: plainText(q.text), expected: q.display },
    new Date(`${localDate}T12:00:00Z`),
  );
}

describe('choix du mode', () => {
  it('par défaut : rien de choisi', () => {
    expect(defaultSettings().planMode).toBeNull();
    expect(withDefaults({ planMode: 'free' } as never).planMode).toBe('free');
  });

  it('appareil déjà utilisé : plan personnel sans rien demander (aucun changement) ; premier lancement : choix demandé', () => {
    expect(resolvePlanMode(null, true)).toEqual({ mode: 'personal', ask: false });
    expect(resolvePlanMode(undefined, true)).toEqual({ mode: 'personal', ask: false });
    expect(resolvePlanMode(null, false)).toEqual({ mode: 'personal', ask: true });
    expect(resolvePlanMode('free', false)).toEqual({ mode: 'free', ask: false });
    expect(resolvePlanMode('free', true)).toEqual({ mode: 'free', ask: false });
    expect(resolvePlanMode('personal', false)).toEqual({ mode: 'personal', ask: false });
  });
});

describe('Aujourd’hui sans plan', () => {
  const reco = (over: Partial<Parameters<typeof withRecommendations>[1]> = {}) => ({
    weakness: weakness([], new Set(), noInfo, '2026-12-12', S),
    catalog: null,
    infoOf: noInfo,
    done: new Set<string>(),
    targetSec: () => 135,
    settings: S,
    renfortDone: false,
    calcSeconds: 0,
    ...over,
  });

  it('samedi du mock 1 : aucun jalon ni séance du plan ; révisions dues (toutes), calcul, générateurs', () => {
    const today = '2026-12-12';
    const entries = [drillEntry('2026-12-09')]; // J+3 due le 12
    const due = dueReviews(entries, today, settings);
    expect(due).toHaveLength(1);
    // Le plan personnel, ce même jour, a un jalon (mock 1) : le mode libre n'en montre rien.
    const ctx: PlanContext = { today, settings, catalog: fakeCatalog(), state: defaultPlanState(), done: new Map() };
    expect(buildToday(buildPlan(ctx), ctx, due).items.some((i) => i.kind === 'milestone' || i.kind === 'session')).toBe(true);

    const view = withRecommendations(buildFreeToday(today, due, false), reco());
    expect(view.dayKind).toBe('noplan');
    expect(view.weekId).toBeNull();
    expect(view.proposal).toBeNull();
    expect(view.items.map((i) => i.kind)).toEqual(['reviews', 'calc', 'gen']);
    expect(view.items[0]!.reviews!.fit).toHaveLength(1);
    expect(view.items[0]!.reviews!.carried).toHaveLength(0);
    expect(view.items.find((i) => i.kind === 'calc')!.why[0]).toContain('Chaque jour');
    expect(view.notices[0]).toContain('Pack privé non importé');
  });

  it('beaucoup de révisions dues : aucune reportée (pas de budget du plan)', () => {
    const entries = Array.from({ length: 30 }, (_, i) => ({ ...drillEntry('2026-12-01'), id: `e${i}`, questionId: `gen:drill:x:${i}` }));
    const due = dueReviews(entries, '2026-12-14', settings);
    const view = buildFreeToday('2026-12-14', due, true);
    expect(view.items[0]!.reviews!.fit).toHaveLength(30);
    expect(view.notices).toEqual([]);
  });

  it('renfort sans pack (questions générées), durée fixe, avant le calcul et les générateurs', () => {
    const errs = Array.from({ length: 6 }, () => genErr('2026-12-08'));
    const view = withRecommendations(buildFreeToday('2026-12-10', [], false), reco({ weakness: weakness(errs, new Set(), noInfo, '2026-12-10', S) }));
    expect(view.items.map((i) => i.kind)).toEqual(['renfort', 'calc', 'gen']);
    const r = view.items[0]!;
    expect(r.minutes).toBe(FREE_RENFORT_MIN);
    expect(r.renfort).toMatchObject({ source: 'generator', gen: { type: 'GI' } });
    expect(r.why.join(' ')).toContain('sans plan : durée fixe');
    expect(r.why.join(' ')).not.toContain('30 %');
  });

  it('calcul coché dès 5 min faites', () => {
    const view = withRecommendations(buildFreeToday('2026-12-13', [], true), reco({ calcSeconds: 300 }));
    expect(view.items.find((i) => i.kind === 'calc')!.done).toBe(true);
  });
});
