import { describe, expect, it } from 'vitest';
import { initialCalc, press } from '../src/domain/calculator';
import { localDateOf } from '../src/domain/dates';
import { applyBackToCourse, applyLevelUp, buildPlan, canonical, defaultPlanState, type PlanContext } from '../src/domain/schedule';
import {
  adviseRule,
  composeSession,
  grade,
  groupsOf,
  needsLogEntry,
  parseRange,
  ruleRight,
  statusOf,
  summarize,
  targetFor,
  uuid,
  type Attempt,
} from '../src/domain/session';
import { defaultSettings } from '../src/domain/settings';
import { fakeCatalog, fakePack } from './fixtures/fakeAtelier';

const settings = defaultSettings(new Date('2026-11-30T12:00:00Z'));
const catalog = fakeCatalog();
const pack = fakePack();

function att(p: Partial<Attempt>): Attempt {
  return {
    id: uuid(),
    questionId: 'og:620',
    ref: 'og:620',
    sessionId: 's',
    at: '2026-11-30T10:00:00Z',
    localDate: '2026-11-30',
    answer: 'A',
    correct: true,
    guessed: false,
    seconds: 100,
    targetSec: 117,
    status: 'ok',
    type: 'CR',
    diff: 'E',
    ...p,
  };
}
const group = (n: number, right: number, extra: Partial<Attempt> = {}) =>
  Array.from({ length: n }, (_, i) => att({ correct: i < right, ...extra }));

describe('statut, carnet et règle 70/50 (décisions du 30/11)', () => {
  it('slowLogSec vaut 180 par défaut', () => {
    expect(settings.slowLogSec).toBe(180);
  });

  it('statuts : Faux / Juste au hasard / Juste mais lent (au-delà de la cible) / Juste', () => {
    expect(statusOf(false, false, 50, 117)).toBe('faux');
    expect(statusOf(false, true, 50, 117)).toBe('faux');
    expect(statusOf(true, true, 50, 117)).toBe('hasard');
    expect(statusOf(true, false, 118, 117)).toBe('lent');
    expect(statusOf(true, false, 117, 117)).toBe('ok');
  });

  it('carnet : seulement faux, deviné ou plus de 180 s ; dépasser la cible ne suffit pas', () => {
    expect(needsLogEntry({ correct: false, guessed: false, seconds: 30 }, settings)).toBe(true);
    expect(needsLogEntry({ correct: true, guessed: true, seconds: 30 }, settings)).toBe(true);
    expect(needsLogEntry({ correct: true, guessed: false, seconds: 181 }, settings)).toBe(true);
    expect(needsLogEntry({ correct: true, guessed: false, seconds: 180 }, settings)).toBe(false);
    expect(needsLogEntry({ correct: true, guessed: false, seconds: 150 }, settings)).toBe(false); // > cible 117 s : stat seulement
  });

  it('règle 70/50 : juste ET deviné = faux ; juste mais lent = juste', () => {
    expect(ruleRight({ correct: true, guessed: true })).toBe(false);
    expect(ruleRight({ correct: true, guessed: false })).toBe(true);
    const g = groupsOf([att({ correct: true, guessed: true }), att({ correct: true, seconds: 400, status: 'lent' }), att({ correct: false })]);
    expect(g[0]).toMatchObject({ key: 'CR|E', n: 3, right: 1 });
  });

  const advise = (cur: Attempt[], hist: number[] = []) =>
    adviseRule(groupsOf(cur), () => hist.map((acc) => ({ key: 'CR|E', n: 10, right: acc * 10, acc })), settings, cur, () => 'Argument');

  it('frontières : 70 % sur 2 séances → niveau suivant ; 69 % → on continue', () => {
    expect(advise(group(10, 7), [0.7])[0]!.outcome).toBe('level-up');
    expect(advise(group(10, 7), [0.6])[0]!.outcome).toBe('continue');
    expect(advise(group(10, 7))[0]!.outcome).toBe('continue'); // une seule séance
    expect(advise(group(100, 69), [0.9])[0]!.outcome).toBe('continue');
  });

  it('frontières : 50 % → on continue ; 49 % → retour au cours + 10 questions du niveau inférieur', () => {
    expect(advise(group(10, 5))[0]!.outcome).toBe('continue');
    const a = advise(group(100, 49))[0]!;
    expect(a.outcome).toBe('back-to-course');
    expect(a.text).toMatch(/OG ch\.7/);
  });

  it('une réponse devinée peut faire passer sous 50 %', () => {
    const cur = [...group(5, 5), ...group(5, 0)];
    cur[0]!.guessed = true;
    expect(advise(cur)[0]!.outcome).toBe('back-to-course');
  });

  it('moins de 5 questions : la règle ne s’applique pas ; Hard : pas de niveau suivant', () => {
    expect(advise(group(4, 0))[0]!.outcome).toBe('too-few');
    const hard = group(10, 9, { diff: 'H' });
    const a = adviseRule(groupsOf(hard), () => [{ key: 'CR|H', n: 10, right: 9, acc: 0.9 }], settings, hard, () => undefined);
    expect(a[0]!.outcome).toBe('continue');
  });

  it('résumé de séance', () => {
    const s = summarize([att({ seconds: 100 }), att({ correct: false, seconds: 200 }), att({ guessed: true, seconds: 60 })]);
    expect(s).toMatchObject({ n: 3, correct: 2, ruleRight: 1, avgSec: 120 });
  });
});

describe('correction', () => {
  it('compare à la réponse du livre joué (doublon : chaque livre garde sa réponse)', () => {
    const q = pack.questions.find((x) => x.id === 'og:667')!;
    const [og, vr] = q.refs;
    expect(grade(og!.key, { answer: og!.key, guessed: false, seconds: 1, attemptId: 'x' })).toBe(true);
    // Même si les lettres diffèrent d'un livre à l'autre, chacune est jugée avec la sienne.
    expect(grade('D', { answer: 'D', guessed: false, seconds: 1, attemptId: 'x' })).toBe(true);
    expect(grade('C', { answer: 'D', guessed: false, seconds: 1, attemptId: 'x' })).toBe(false);
    expect(canonical(vr!.ref)).toBe('og:667');
    // VRv 239 / OG 741 : deux questions distinctes (décision du 3/12).
    expect(canonical('vr:239')).toBe('vr:239');
  });

  it('TPA : juste seulement si les deux colonnes sont justes (pas de point partiel)', () => {
    const a = (col1: boolean, col2: boolean) => ({ answer: null, tpa: { col1, col2 }, guessed: false, seconds: 1, attemptId: 'x' });
    expect(grade(null, a(true, true))).toBe(true);
    expect(grade(null, a(true, false))).toBe(false);
    expect(grade(null, a(false, false))).toBe(false);
  });

  it('cible : +90 s sur la 1re question de chaque passage RC de la séance', () => {
    const refs = ['og:456', 'og:457', 'og:458', 'og:459'];
    const p = new Map([['og:456', 'og:456-458'], ['og:457', 'og:456-458'], ['og:458', 'og:456-458'], ['og:459', 'og:459-461']]);
    expect(refs.map((_, i) => targetFor(refs, i, settings, p))).toEqual([207, 117, 117, 207]);
    expect(targetFor(['og:620'], 0, settings, p)).toBe(117);
    expect(targetFor(['og:1'], 0, settings, p)).toBe(128);
    expect(targetFor(['og:300'], 0, settings, p)).toBe(135);
  });

  it('une réponse à 23 h 30 (Paris) compte pour le jour même', () => {
    expect(localDateOf(new Date('2026-12-01T22:30:00Z'))).toBe('2026-12-01');
  });

  it('UUID sans crypto.randomUUID (adresse locale en HTTP)', () => {
    const id = uuid({ getRandomValues: <T extends ArrayBufferView | null>(a: T) => globalThis.crypto.getRandomValues(a as never) as T });
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('composition d’une séance', () => {
  it('plage « 620-634 » : 15 questions, sans les faites', () => {
    expect(parseRange('620-634')).toHaveLength(15);
    expect(parseRange('1-3, 7; 2')).toEqual([1, 2, 3, 7]);
    const done = new Set(['og:621', 'og:622']);
    const r = composeSession({ book: 'og', mode: 'range', range: '620-634', onlyNew: true, onlyFailed: false }, catalog, done, new Set());
    expect(r).toHaveLength(13);
    expect(r).not.toContain('og:621');
  });

  it('filtres : type, difficulté, ratées ; passages RC jamais coupés', () => {
    const failed = new Set(['og:625']);
    expect(composeSession({ book: 'og', mode: 'filter', types: ['CR'], onlyNew: false, onlyFailed: true, count: 10 }, catalog, new Set(), failed)).toEqual(['og:625']);
    const rc = composeSession({ book: 'og', mode: 'filter', types: ['RC'], diffs: ['E'], onlyNew: true, onlyFailed: false, count: 10 }, catalog, new Set(), new Set());
    const passageOf = new Map(catalog.flatMap((q) => q.refs.map((x) => [x.ref, x.passage] as const)));
    const passages = new Set(rc.map((r) => passageOf.get(r)));
    for (const p of passages) {
      const members = catalog.flatMap((q) => q.refs).filter((x) => x.passage === p).map((x) => x.ref);
      expect(members.every((m) => rc.includes(m)), p).toBe(true);
    }
    expect(rc.length).toBeLessThanOrEqual(10);
  });
});

describe('règle 70/50 appliquée au plan (après validation)', () => {
  const ctx = (over: Partial<PlanContext> = {}): PlanContext => ({
    today: '2026-12-08',
    settings,
    catalog,
    state: { ...defaultPlanState(), rebaseOn: '2026-12-08' },
    done: new Map(),
    ...over,
  });

  it('niveau suivant : le reste des CR Easy part en réserve et n’est plus planifié', () => {
    const c = ctx({ done: new Map([['og:620', '2026-12-01'], ['og:621', '2026-12-01']]) });
    const st = applyLevelUp(c, buildPlan(c), 'CR', 'E');
    expect(st.reserveRefs).toContain('og:665');
    expect(st.reserveRefs).not.toContain('og:620');
    expect(st.reserveRefs.every((r) => Number(r.split(':')[1]) >= 620 && Number(r.split(':')[1]) <= 679)).toBe(true);
    const plan = buildPlan({ ...c, state: st });
    const refs = plan.sessions.flatMap((s) => s.refs ?? []);
    expect(refs.some((r) => st.reserveRefs.includes(canonical(r)))).toBe(false);
    const item = plan.weeks.find((w) => w.week.id === 'S3')!.items.find((i) => i.item.id === 'S3-CR-OG-665-679')!;
    expect(item.state).toBe('en réserve');
    expect(item.reserve).toBe(15);
  });

  it('retour au cours : cours + 10 questions du niveau inférieur, non faites, en tête de la semaine', () => {
    const c = ctx();
    const st = applyBackToCourse(c, 'CR', 'M', 'alg', 'OG ch.7 (Verbal Review)');
    expect(st.extraItems).toHaveLength(2);
    const q = st.extraItems.find((i) => i.refs)!;
    expect(q.week).toBe('S3');
    expect(q.refs!.length).toBeLessThanOrEqual(10);
    const plan = buildPlan({ ...c, state: st });
    const s3 = plan.sessions.filter((s) => s.week === 'S3' && !s.fixedDate);
    expect(s3[0]!.itemId).toBe(st.extraItems[0]!.id);
    expect(st.log.at(-1)!.action).toBe('back-to-course');
  });
});

describe('calculatrice de base', () => {
  const run = (keys: string | string[]) => [...keys].reduce(press, initialCalc).display;
  it('quatre opérations, de gauche à droite', () => {
    expect(run('12+7=')).toBe('19');
    expect(run('2+3×4=')).toBe('20');
    expect(run('7÷2=')).toBe('3.5');
    expect(run('1÷3=')).toBe('0.333333333333');
    expect(run('5−8=')).toBe('-3');
  });
  it('AC efface tout, CE efface seulement la saisie en cours', () => {
    expect(run(['1', '2', '+', '3', 'CE', '4', '='])).toBe('16'); // 12 + 4
    expect(run(['5', '+', 'AC', '2', '='])).toBe('2'); // opération en attente oubliée
    expect(run(['8', '×', '3', '=', 'AC'])).toBe('0');
    expect([...'4÷0='].concat('CE').reduce(press, initialCalc)).toEqual(initialCalc); // CE sort de l'erreur
  });

  it('division par zéro, correction, effacement', () => {
    expect([...'4÷0='].reduce(press, initialCalc).error).toBe(true);
    expect(run('123←')).toBe('12');
    expect(run('9C')).toBe('0');
  });
});
