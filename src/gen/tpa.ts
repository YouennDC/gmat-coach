// Générateur Two-Part Analysis (contenu original, en anglais) : une situation, deux colonnes, une même liste
// d'options. Les bonnes réponses sont revérifiées par tpa-check.ts, qui ne lit que le texte affiché.

import { derive, rng, type Rng } from './rng.ts';
import { checkTPA } from './tpa-check.ts';
import type { NamedError, TPAQuestion } from './types.ts';

export const TPA_VERSION = 1;
export const TPA_SUPPORTED_VERSIONS = [1];

type Value = number | string;

interface Draft {
  context: string;
  stem: string;
  /** Consigne et titres des deux colonnes. */
  ask: string;
  columns: [string, string];
  right: [Value, Value];
  /** Mauvaises options, chacune issue d'une étape ratée ; de la plus utile à la moins utile. */
  wrong: Array<[Value, NamedError]>;
  fmt?: (v: number) => string;
  /** Options fixes (noms, expressions) : ordre conservé. */
  fixed?: string[];
  explanation: string;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
const lcm = (a: number, b: number) => (a * b) / gcd(a, b);
const num = (v: number) => v.toLocaleString('en-US');
const money = (v: number) => `$${num(v)}`;
const SELECT = 'Make only two selections, one in each column.';

// ---------------------------------------------------------------------------
// Familles
// ---------------------------------------------------------------------------

/** Deux quantités compatibles avec un total : une seule paire d'options convient. */
function budget(r: Rng, level: number): Draft | null {
  const [who, A, B] = r.pick([
    ['A school', 'desks', 'chairs'],
    ['A café', 'mugs', 'plates'],
    ['A sports club', 'balls', 'jerseys'],
    ['A hotel', 'lamps', 'pillows'],
  ] as const);
  const [p, q] = r.sample([4, 5, 6, 7, 8, 9, 11, 12, 13, 15], 2) as [number, number];
  const x = r.int(4, 20);
  const y = r.int(4, 20);
  if (x === y) return null;
  const F = level >= 3 ? 5 * r.int(2, 8) : 0;
  const swap = level >= 4;
  const T = p * x + q * y + F;
  const T2 = p * y + q * x + F;
  const wrong: Draft['wrong'] = [];
  const near = (v: number, e: NamedError) => {
    if (v > 0 && v !== x && v !== y && !wrong.some(([w]) => w === v)) wrong.push([v, e]);
  };
  // Valeurs qui « tombent juste » pour un calcul incomplet, puis valeurs voisines.
  if (F) for (const v of [x, y]) near(v + Math.round(F / (v === x ? p : q)), 'fee-misapplied');
  near(Math.round(T / (p + q)), 'tpa-one-check');
  for (const v of r.shuffle([x + 1, y - 1, x - 2, y + 2, x + 3, y - 3])) near(v, 'tpa-one-check');
  // tpa-check rejette la question si une autre paire d'options convient aussi.
  return {
    context: 'Purchases within a total',
    stem: `${who} bought x ${A} at $${p} each and y ${B} at $${q} each${F ? ` and paid a delivery fee of $${F}` : ''}. The total was ${money(T)}.${swap ? ` If it had bought y ${A} and x ${B} instead, the total would have been ${money(T2)}.` : ''}`,
    ask: `Select a value for x and a value for y that are jointly consistent with this information. ${SELECT}`,
    columns: ['x', 'y'],
    right: [x, y],
    wrong,
    explanation: `${p}x + ${q}y = ${num(T - F)}${F ? ` after removing the delivery fee of $${F}` : ''}. ${swap ? `Also, ${p}y + ${q}x = ${num(T2 - F)}. Adding the two equations gives x + y = ${x + y}, and subtracting them gives the difference between x and y. ` : 'Test each option for x and check whether the matching y is in the list. '}With x = ${x} and y = ${y}: ${p} × ${x} + ${q} × ${y} = ${num(T - F)}. No other pair in the list works.`,
  };
}

/** Variations en pourcentage enchaînées ; à rebours au niveau 5. */
function percents(r: Rng, level: number): Draft | null {
  const [who, what] = r.pick([
    ['A bakery', 'revenue'],
    ['A museum', 'ticket revenue'],
    ['A bike shop', 'sales revenue'],
    ['A language school', 'income'],
  ] as const);
  const p = r.pick([10, 20, 25, 30, 40, 50]);
  const q = r.pick([10, 20, 25, 30, 40]);
  const a = 1000 * r.int(4, 40);
  const b = (a * (100 + p)) / 100;
  const c = (b * (100 - q)) / 100;
  if (!Number.isInteger(b) || !Number.isInteger(c) || c === a) return null;
  if (level === 5) {
    const wrong: Draft['wrong'] = [
      [(c * (100 + q)) / 100, 'tpa-reverse-percent'],
      [Math.round((c * (100 + q) * (100 - p)) / 10000), 'tpa-reverse-percent'],
      [Math.round((b * (100 - p)) / 100), 'tpa-reverse-percent'],
      [Math.round((c * 100) / (100 + p - q)), 'tpa-added-percents'],
      [c, 'tpa-stopped-early'],
    ];
    return {
      context: 'Percent changes',
      stem: `${who}'s ${what} increased by ${p}% from 2022 to 2023 and then decreased by ${q}% from 2023 to 2024. In 2024, it was ${money(c)}.`,
      ask: `Select the ${what} in 2022 and the ${what} in 2023. ${SELECT}`,
      columns: ['2022', '2023'],
      right: [a, b],
      wrong,
      fmt: money,
      explanation: `2024 is ${100 - q}% of 2023, so 2023 = ${money(c)} ÷ ${(100 - q) / 100} = ${money(b)}. 2023 is ${100 + p}% of 2022, so 2022 = ${money(b)} ÷ ${(100 + p) / 100} = ${money(a)}.`,
    };
  }
  if (level >= 3) {
    const k = r.pick([60, 70, 75, 80]);
    const [pb, pc] = [(b * (100 - k)) / 100, (c * (100 - k)) / 100];
    if (!Number.isInteger(pb) || !Number.isInteger(pc)) return null;
    return {
      context: 'Percent changes',
      stem: `${who}'s ${what} was ${money(a)} in 2022. It increased by ${p}% from 2022 to 2023 and then decreased by ${q}% from 2023 to 2024. In each year, costs were ${k}% of ${what}, and profit was ${what} minus costs.`,
      ask: `Select the profit in 2023 and the profit in 2024. ${SELECT}`,
      columns: ['Profit in 2023', 'Profit in 2024'],
      right: [pb, pc],
      wrong: [
        [Math.round((a * (100 + p - q) * (100 - k)) / 10000), 'tpa-added-percents'],
        [Math.round((a * (100 - q) * (100 - k)) / 10000), 'tpa-wrong-base'],
        [(b * k) / 100, 'complement'],
        [(a * (100 - k)) / 100, 'tpa-stopped-early'],
        [(c * k) / 100, 'complement'],
      ],
      fmt: money,
      explanation: `2023 ${what}: ${money(a)} × ${(100 + p) / 100} = ${money(b)}. 2024 ${what}: ${money(b)} × ${(100 - q) / 100} = ${money(c)}. Profit is ${100 - k}% of ${what}: ${money(pb)} in 2023 and ${money(pc)} in 2024.`,
    };
  }
  return {
    context: 'Percent changes',
    stem: `${who}'s ${what} was ${money(a)} in 2022. It increased by ${p}% from 2022 to 2023 and then decreased by ${q}% from 2023 to 2024.`,
    ask: `Select the ${what} in 2023 and the ${what} in 2024. ${SELECT}`,
    columns: ['2023', '2024'],
    right: [b, c],
    wrong: [
      [Math.round((a * (100 + p - q)) / 100), 'tpa-added-percents'],
      [Math.round((a * (100 - q)) / 100), 'tpa-wrong-base'],
      [a, 'tpa-stopped-early'],
      [Math.round((b * (100 + q)) / 100), 'tpa-wrong-base'],
      [Math.round((a * (100 - p)) / 100), 'tpa-wrong-base'],
    ],
    fmt: money,
    explanation: `2023: ${money(a)} × ${(100 + p) / 100} = ${money(b)}. 2024: ${q}% less than the 2023 amount, so ${money(b)} × ${(100 - q) / 100} = ${money(c)}.`,
  };
}

/** Moyennes : note nécessaire et effet d'une note. */
function means(r: Rng, level: number): Draft | null {
  const [who, what] = r.pick([
    ['Omar', 'quizzes'],
    ['Lucía', 'exams'],
    ['Wei', 'assignments'],
    ['Amara', 'tests'],
  ] as const);
  const k = r.int(3, 6);
  const m = r.int(66, 84);
  if (level <= 3) {
    const M = m + r.int(1, 3);
    const need = M * (k + 1) - m * k;
    const mean2 = m + r.pick([-2, -1, 1, 2]);
    const S = mean2 * (k + 1) - m * k;
    if (need > 100 || S > 100 || S < 40 || need === mean2 || M === mean2) return null;
    return {
      context: 'Averages',
      stem: `${who} has an average (arithmetic mean) score of ${m} on the first ${k} ${what} of a course. There is one more to take, and all ${k + 1} count equally.`,
      ask: `Select the score on the last one that would make the average of all ${k + 1} scores equal to ${M}, and select the average of all ${k + 1} scores if the score on the last one is ${S}. ${SELECT}`,
      columns: [`Score needed for an average of ${M}`, `Average if the last score is ${S}`],
      right: [need, mean2],
      wrong: [
        [Math.round((m + S) / 2), 'averaged-percents'],
        [2 * M - m, 'averaged-percents'],
        [M * k - m * (k - 1), 'off-by-one'],
        [M, 'tpa-stopped-early'],
        [need - k, 'off-by-one'],
        [mean2 + 3, 'off-by-one'],
        [S, 'tpa-stopped-early'],
      ],
      explanation: `The first ${k} scores add up to ${k} × ${m} = ${k * m}. For an average of ${M}, the sum must be ${k + 1} × ${M} = ${(k + 1) * M}, so the last score must be ${need}. With ${S}, the sum is ${k * m + S} and the average is ${k * m + S} ÷ ${k + 1} = ${mean2}.`,
    };
  }
  const j = r.int(2, 3);
  const M = m + r.int(1, 3);
  const needSum = M * (k + j) - m * k;
  if (needSum % j) return null;
  const need = needSum / j;
  const up = r.int(1, 3);
  const low = m * k - (m + up) * (k - 1);
  if (need > 100 || low < 30 || need === m + up || M === m + up) return null;
  return {
    context: 'Averages',
    stem: `${who} has an average (arithmetic mean) score of ${m} on the first ${k} ${what} of a course, and the lowest of these ${k} scores is ${low}. There are ${j} more to take, and all scores count equally.`,
    ask: `Select the average score needed on the last ${j} to make the average of all ${k + j} scores equal to ${M}, and select the average of the first ${k} scores after the lowest one is removed. ${SELECT}`,
    columns: [`Average needed on the last ${j}`, `Average of the first ${k} without the lowest`],
    right: [need, m + up],
    wrong: [
      [2 * M - m, 'averaged-percents'],
      [Math.round((m * k - low) / k), 'off-by-one'],
      [M * (k + 1) - m * k, 'off-by-one'],
      [M, 'tpa-stopped-early'],
      [need - j, 'off-by-one'],
      [m + up + 4, 'off-by-one'],
    ],
    explanation: `The first ${k} scores add up to ${k * m}. All ${k + j} scores must add up to ${(k + j) * M}, so the last ${j} must add up to ${needSum}, an average of ${need}. Without the lowest score, ${k - 1} scores add up to ${k * m - low}, an average of ${m + up}.`,
  };
}

/** Seuil de rentabilité et objectif de bénéfice. */
function breakEven(r: Rng, level: number): Draft | null {
  const [who, item] = r.pick([
    ['A potter', 'vases'],
    ['A publisher', 'guidebooks'],
    ['A start-up', 'water filters'],
    ['A workshop', 'stools'],
  ] as const);
  const margin = r.pick([4, 5, 6, 8, 10, 12]);
  const c = r.int(5, 20);
  const drop = level >= 3 ? r.int(2, 5) : 0;
  const s = c + margin + drop;
  const be = 5 * r.int(6, 40);
  const F = be * margin;
  const extra = 5 * r.int(3, 20);
  const P = extra * margin;
  const units = be + extra;
  if (extra === be) return null;
  return {
    context: 'Break-even',
    stem: `${who} has fixed costs of ${money(F)} per month and pays $${c} for each of the ${item} it makes. It sells all of them at $${s} each.${drop ? ` Next month, it will lower the price by $${drop}, and nothing else will change.` : ''}`,
    ask: `Select the number of ${item} it must make and sell in ${drop ? 'that month' : 'a month'} for its profit to be exactly $0, and the number for its profit to be exactly ${money(P)}. ${SELECT}`,
    columns: ['Profit of $0', `Profit of ${money(P)}`],
    right: [be, units],
    wrong: [
      ...(drop ? ([[Math.round(F / (margin + drop)), 'tpa-change-ignored'], [Math.round((F + P) / (margin + drop)), 'tpa-change-ignored']] as Draft['wrong']) : []),
      [extra, 'tpa-fixed-ignored'],
      [Math.round(F / (s - drop)), 'tpa-unit-cost-ignored'],
      [Math.round((F + P) / (s - drop)), 'tpa-unit-cost-ignored'],
      [Math.round(F / c), 'tpa-unit-cost-ignored'],
      [units + be, 'tpa-fixed-ignored'],
    ],
    explanation: `${drop ? `The new price is $${s - drop}. ` : ''}Each unit adds $${s - drop} − $${c} = $${margin} to profit. To cover the fixed costs: ${num(F)} ÷ ${margin} = ${num(be)}. For a profit of ${money(P)}: (${num(F)} + ${num(P)}) ÷ ${margin} = ${num(units)}.`,
  };
}

/** Deux sources qui avancent ensemble, avec une avance éventuelle pour la première. */
function joint(r: Rng, level: number): Draft | null {
  const roads = r.chance(0.5);
  const v1 = roads ? 5 * r.int(8, 18) : 5 * r.int(4, 16);
  const v2 = roads ? 5 * r.int(8, 18) : 5 * r.int(4, 16);
  const t = r.int(2, 6);
  const h = level >= 4 ? r.int(1, 3) : 0;
  if (v1 === v2) return null;
  const a = v1 * (t + h);
  const b = v2 * t;
  const D = a + b;
  if (a === b) return null;
  const naive = D / (v1 + v2);
  const wrong: Draft['wrong'] = [
    ...(h ? ([[Math.round(v1 * naive), 'tpa-head-start'], [Math.round(v2 * naive), 'tpa-head-start'], [v1 * t, 'tpa-head-start'], [v2 * (t + h), 'tpa-head-start']] as Draft['wrong']) : []),
    [D / 2, 'tpa-equal-split'],
    [(v1 + v2) * (t - 1), 'tpa-stopped-early'],
    [Math.abs(a - b), 'tpa-stopped-early'],
    [v1 * (t + h + 1), 'off-by-one'],
    [v2 * (t + 1), 'off-by-one'],
  ];
  const time = `${h ? `In the first ${h === 1 ? 'hour' : `${h} hours`}, the first one covers ${v1 * h}, which leaves ${D - v1 * h}. ` : ''}Together they cover ${v1} + ${v2} = ${v1 + v2} per hour, so they need ${D - v1 * h} ÷ ${v1 + v2} = ${t} hours. First: ${v1} × ${t + h} = ${a}. Second: ${v2} × ${t} = ${b}.`;
  if (roads) {
    const [V, X, Y] = r.pick([
      ['truck', 'Alder', 'Birch'],
      ['train', 'Eastport', 'Westfield'],
      ['bus', 'Lakeside', 'Hilltown'],
    ] as const);
    return {
      context: 'Two vehicles',
      stem: `${X} and ${Y} are ${D} kilometers apart on a straight route. A ${V} leaves ${X} for ${Y} at a constant ${v1} kilometers per hour.${h ? ` Exactly ${h === 1 ? '1 hour' : `${h} hours`} later, another ${V} leaves` : ` At the same time, another ${V} leaves`} ${Y} for ${X} on the same route at a constant ${v2} kilometers per hour.`,
      ask: `Select the number of kilometers that the ${V} from ${X} has traveled when the two meet, and the number that the ${V} from ${Y} has traveled. ${SELECT}`,
      columns: [`From ${X}`, `From ${Y}`],
      right: [a, b],
      wrong,
      explanation: time,
    };
  }
  const item = r.pick(['labels', 'postcards', 'badges', 'flyers']);
  return {
    context: 'Two machines',
    stem: `Two machines must print ${D} ${item} in total. Machine A prints ${v1} ${item} per hour, and Machine B prints ${v2} ${item} per hour.${h ? ` Machine A starts first. Exactly ${h === 1 ? '1 hour' : `${h} hours`} later, Machine B starts,` : ' They start at the same time,'} and both work until the job is finished.`,
    ask: `Select the number of ${item} printed by Machine A and the number printed by Machine B. ${SELECT}`,
    columns: ['Machine A', 'Machine B'],
    right: [a, b],
    wrong,
    explanation: time,
  };
}

/** Événements périodiques : plus petit multiple commun et nombre de rencontres. */
function cycles(r: Rng, level: number): Draft | null {
  const [thing, verb] = r.pick([
    ['lights', 'flash'],
    ['bells', 'ring'],
    ['sprinklers', 'turn on'],
    ['alarms', 'sound'],
  ] as const);
  const three = level >= 4;
  const [a, b, c] = r.sample([4, 6, 8, 9, 10, 12, 14, 15, 16, 18, 20, 24], 3) as [number, number, number];
  const L = three ? lcm(lcm(a, b), c) : lcm(a, b);
  const H = r.pick(three ? [6, 8, 10, 12] : [2, 3, 4, 5, 6]);
  const W = 60 * H;
  const n = Math.floor(W / L);
  if (L > 240 || n < 2 || n === L || L === a * b || L === Math.max(a, b, three ? c : 0)) return null;
  const every = three ? 'all' : 'both';
  const names = three ? `Three ${thing} ${verb} at regular intervals: every ${a} minutes, every ${b} minutes, and every ${c} minutes.` : `Two ${thing} ${verb} at regular intervals: every ${a} minutes and every ${b} minutes.`;
  const wrong: Draft['wrong'] = [
    [three && lcm(a, b) === a * b ? a * c : a * b, 'tpa-product'],
    [n + 1, 'off-by-one'],
    ...(three ? ([[lcm(a, b), 'missed-requirement'], [lcm(b, c), 'missed-requirement'], [Math.floor(W / lcm(a, b)), 'missed-requirement']] as Draft['wrong']) : []),
    [Math.floor(W / (a * b)) || 1, 'tpa-product'],
    [a + b, 'tpa-product'],
    [2 * L, 'off-by-one'],
    [Math.floor(W / Math.max(a, b)), 'missed-requirement'],
    [n + 2, 'off-by-one'],
  ];
  return {
    context: 'Repeating events',
    stem: `${names} They ${every} ${verb} together at noon.`,
    ask: `Select the number of minutes after noon when they next ${every} ${verb} together, and the number of times they ${every} ${verb} together in the ${H} hours after noon, not counting noon itself and counting the end of the period. ${SELECT}`,
    columns: ['Minutes until the next time', `Number of times in ${H} hours`],
    right: [L, n],
    wrong,
    explanation: `They ${verb} together at every common multiple of ${three ? `${a}, ${b}, and ${c}` : `${a} and ${b}`}. The least common multiple is ${L}. In ${H} hours, there are ${W} minutes, and ${W} ÷ ${L} = ${Number((W / L).toFixed(2))}, which gives ${n} times.`,
  };
}

/** Recoupement minimal et maximal. */
function extremes(r: Rng, level: number): Draft | null {
  const [people, A, B] = r.pick([
    ['employees', 'speak Spanish', 'speak French'],
    ['students', 'take Art', 'take Music'],
    ['members', 'swim', 'cycle'],
    ['residents', 'own a car', 'own a bicycle'],
  ] as const);
  const N = 10 * r.int(6, 20);
  const a = r.int(Math.round(N * 0.45), Math.round(N * 0.8));
  const b = r.int(Math.round(N * 0.45), Math.round(N * 0.8));
  if (a === b) return null;
  const k = level >= 4 ? r.int(3, 9) : 0;
  const least = a + b - (N - k);
  const most = Math.min(a, b);
  if (least < 3 || a + b - most > N - k) return null;
  const neither = level >= 3 && r.chance(0.4);
  if (neither && !k) {
    return {
      context: 'Least and greatest overlap',
      stem: `Of the ${N} ${people} in a survey, ${a} ${A} and ${b} ${B}.`,
      ask: `Select the greatest possible number of these ${people} who do both, and the greatest possible number who do neither. ${SELECT}`,
      columns: ['Greatest number who do both', 'Greatest number who do neither'],
      right: [most, N - Math.max(a, b)],
      wrong: [[least, 'tpa-wrong-extreme'], [Math.max(a, b), 'tpa-wrong-extreme'], [N - most, 'tpa-wrong-extreme'], [Math.abs(a - b), 'ds-overlap-ignored'], [Math.max(a, b) - least, 'ds-overlap-ignored']],
      explanation: `The number who do both cannot exceed the smaller group, ${most}. When all of them are also in the larger group, ${Math.max(a, b)} of the ${people} do at least one of the two, so the number who do neither can be as high as ${N} − ${Math.max(a, b)} = ${N - Math.max(a, b)}.`,
    };
  }
  return {
    context: 'Least and greatest overlap',
    stem: `Of the ${N} ${people} in a survey, ${a} ${A} and ${b} ${B}.${k ? ` At least ${k} of the ${N} ${people} do neither.` : ''}`,
    ask: `Select the least possible number of these ${people} who do both, and the greatest possible number who do both. ${SELECT}`,
    columns: ['Least possible number', 'Greatest possible number'],
    right: [least, most],
    wrong: [
      ...(k ? ([[a + b - N, 'missed-requirement'], [most - k, 'missed-requirement'], [Math.max(1, least - 2 * k), 'missed-requirement']] as Draft['wrong']) : []),
      [Math.max(a, b), 'tpa-wrong-extreme'],
      [N - Math.max(a, b), 'ds-overlap-ignored'],
      [N - most, 'ds-overlap-ignored'],
      [Math.abs(a - b), 'ds-overlap-ignored'],
      [Math.round(((a / N) * b)), 'tpa-wrong-extreme'],
    ],
    explanation: `${k ? `At most ${N} − ${k} = ${N - k} of the ${people} do at least one of the two. ` : ''}The two groups add up to ${a} + ${b} = ${a + b}, so at least ${a + b} − ${N - k} = ${least} are counted twice. The number who do both cannot exceed the smaller group, ${most}.`,
  };
}

/** Ordre de passage déduit d'indices. */
type Clue = { text: string; ok: (pos: Record<string, number>) => boolean };
const PERMS: number[][] = (() => {
  const out: number[][] = [];
  const go = (left: number[], done: number[]) => (left.length ? left.forEach((v, i) => go([...left.slice(0, i), ...left.slice(i + 1)], [...done, v])) : void out.push(done));
  go([0, 1, 2, 3, 4], []);
  return out;
})();
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth'];

function order(r: Rng, level: number): Draft | null {
  const names = r.pick([
    ['Adler', 'Bose', 'Costa', 'Diaz', 'Ekström'],
    ['Farah', 'Greco', 'Hsu', 'Ito', 'Jansen'],
    ['Khan', 'Lopez', 'Moreau', 'Nilsen', 'Okafor'],
  ]);
  const event = r.pick(['give one talk each at a conference', 'have one interview each on the same day', 'present one project each at a meeting']);
  const seq = r.shuffle(names);
  const pos = Object.fromEntries(seq.map((n, i) => [n, i]));
  const clues: Clue[] = [];
  for (const x of names)
    for (const y of names) {
      if (x === y) continue;
      const d = pos[y]! - pos[x]!;
      if (d === 1) clues.push({ text: `${y} is immediately after ${x}.`, ok: (p) => p[y]! - p[x]! === 1 });
      if (d > 0) clues.push({ text: `${x} is at some point before ${y}.`, ok: (p) => p[x]! < p[y]! });
      if (d === 2) clues.push({ text: `Exactly one person is between ${x} and ${y}.`, ok: (p) => Math.abs(p[x]! - p[y]!) === 2 });
      if (Math.abs(d) !== 1 && x < y) clues.push({ text: `${x} and ${y} are not next to each other.`, ok: (p) => Math.abs(p[x]! - p[y]!) !== 1 });
    }
  for (const x of names) {
    if (pos[x]! > 0 && pos[x]! < 4) clues.push({ text: `${x} is neither first nor last.`, ok: (p) => p[x]! > 0 && p[x]! < 4 });
    if (level <= 2) clues.push({ text: `${x} is ${ORDINAL[pos[x]!]}.`, ok: (p) => p[x] === pos[x] });
  }
  const worlds = PERMS.map((q) => Object.fromEntries(names.map((n, i) => [n, q[i]!])) as Record<string, number>);
  const possible = (cs: Clue[]) => worlds.filter((w) => cs.every((c) => c.ok(w)));
  const open = level >= 4; // l'ordre complet reste inconnu : seules les deux extrémités sont fixées
  const at = (w: Record<string, number>, k: number) => names.find((n) => w[n] === k)!;
  const [i, j] = open ? [0, 4] : (r.sample([0, 1, 2, 3, 4], 2).sort((a, b) => a - b) as [number, number]);
  const done = (cs: Clue[]) => {
    const ws = possible(cs);
    return new Set(ws.map((w) => at(w, i))).size === 1 && new Set(ws.map((w) => at(w, j))).size === 1 && (!open || ws.length > 1);
  };
  const want = [0, 2, 3, 3, 3, 4][level]!;
  const direct = new RegExp(` is (${ORDINAL[i]}|${ORDINAL[j]})\\.$`);
  const draw = (): Clue[] | null => {
    let list: Clue[] = [];
    for (const c of r.shuffle(clues)) {
      if (list.length >= 6) return null;
      if (list.length && possible([...list, c]).length === possible(list).length) continue;
      list.push(c);
      if (done(list)) break;
    }
    if (!done(list)) return null;
    // On retire les indices inutiles.
    for (const c of [...list]) if (done(list.filter((x) => x !== c))) list = list.filter((x) => x !== c);
    return list.length < want || list.length > want + 1 || list.some((c) => direct.test(c.text)) ? null : list;
  };
  let chosen: Clue[] | null = null;
  for (let k = 0; k < 25 && !chosen; k++) chosen = draw();
  if (!chosen) return null;
  const ws = possible(chosen);
  const right: [string, string] = [at(ws[0]!, i), at(ws[0]!, j)];
  const label = (k: number) => (k === 4 ? 'Last' : ORDINAL[k]![0]!.toUpperCase() + ORDINAL[k]!.slice(1));
  return {
    context: 'Ordering',
    stem: `Five people (${names.join(', ')}) ${event}, one after another. ${chosen.map((c) => c.text).join(' ')}`,
    ask: `Select the person who must be ${i === 4 ? 'last' : ORDINAL[i]} and the person who must be ${j === 4 ? 'last' : ORDINAL[j]}. ${SELECT}`,
    columns: [label(i), label(j)],
    right,
    wrong: names.filter((n) => !right.includes(n)).map((n) => [n, 'tpa-clue-missed'] as [string, NamedError]),
    fixed: names,
    explanation: `${ws.length === 1 ? 'Only one order satisfies all of the statements' : `${ws.length} orders satisfy all of the statements`}: ${ws.slice(0, 4).map((w) => [0, 1, 2, 3, 4].map((k) => at(w, k)).join(', ')).join('; or ')}${ws.length > 4 ? '; and others' : ''}. In every case, ${right[0]} is ${i === 4 ? 'last' : ORDINAL[i]} and ${right[1]} is ${j === 4 ? 'last' : ORDINAL[j]}.`,
  };
}

/** Expressions algébriques équivalentes à deux quantités décrites. */
function expressions(r: Rng, level: number): Draft | null {
  const kinds = level <= 2 ? ['tickets', 'hours'] : level === 3 ? ['tickets', 'hours', 'tank', 'overtime'] : ['tank', 'markup', 'markup', 'mix', 'overtime'];
  const kind = r.pick(kinds);
  const pick6 = (right: [string, string], wrong: Draft['wrong']) => ({ right, wrong: wrong.slice(0, 4), fixed: r.shuffle([...right, ...wrong.slice(0, 4).map(([v]) => v as string)]) });
  if (kind === 'tickets') {
    const place = r.pick(['theater', 'zoo', 'concert hall', 'planetarium']);
    return {
      context: 'Algebraic expressions',
      stem: `A ${place} sold n tickets at p dollars each. It then gave a full refund for k of these tickets. Its only cost was F dollars for the day.`,
      ask: `Select the expression for the money, in dollars, that it kept from ticket sales after the refunds, and the expression for its profit, in dollars, for the day. ${SELECT}`,
      columns: ['Money kept from ticket sales', 'Profit'],
      ...pick6(['p(n − k)', 'p(n − k) − F'], [['pn − k', 'tpa-expression'], ['pn − k − F', 'tpa-expression'], ['p(n − k − F)', 'tpa-expression'], ['pn − F', 'tpa-stopped-early']]),
      explanation: 'Only n − k tickets were kept, each at p dollars: p(n − k). The refund is pk dollars, not k dollars. Profit subtracts the cost of F dollars from that amount: p(n − k) − F.',
    };
  }
  if (kind === 'hours') {
    const h = level <= 2 ? 3 : r.int(4, 5);
    const item = r.pick(['pages', 'toys', 'loaves', 'parts']);
    const sum = (h * (h - 1)) / 2;
    return {
      context: 'Algebraic expressions',
      stem: `A machine made n ${item} in its first hour. In each hour after the first, it made k more ${item} than in the hour before. It worked for ${h} hours.`,
      ask: `Select the expression for the number of ${item} made in the last hour, and the expression for the total number made in the ${h} hours. ${SELECT}`,
      columns: ['Last hour', 'Total'],
      ...pick6([`n + ${h - 1}k`, `${h}n + ${sum}k`], [[`n + ${h}k`, 'off-by-one'], [`${h}n + ${h - 1}k`, 'tpa-expression'], [`${h}n + ${h * (h - 1)}k`, 'tpa-expression'], [`${h}n + ${sum + h}k`, 'off-by-one']]),
      explanation: `The increase of k happens ${h - 1} times before the last hour: n + ${h - 1}k. The hours add up to ${h}n plus k(0 + 1 + … + ${h - 1}) = ${sum}k, so the total is ${h}n + ${sum}k.`,
    };
  }
  if (kind === 'tank') {
    const c = r.int(2, 4);
    const word = ['', '', 'twice', '3 times', '4 times'][c]!;
    const box = r.pick(['tank', 'reservoir', 'pool']);
    return {
      context: 'Algebraic expressions',
      stem: `A ${box} held v liters of water. Water was drained at r liters per minute for t minutes. Water was then added at s liters per minute for ${word} as many minutes. The ${box} was never empty and never overflowed.`,
      ask: `Select the expression for the number of liters in the ${box} just before water was added, and the expression for the number of liters at the end. ${SELECT}`,
      columns: ['Just before water was added', 'At the end'],
      ...pick6(['v − rt', `v − rt + ${c}st`], [['v − r + t', 'tpa-expression'], ['v − rt + st', 'rule-ignored'], [`v + rt − ${c}st`, 'tpa-expression'], [`v − ${c}rt + st`, 'tpa-expression']]),
      explanation: `The amount drained is rate × time: rt. What is left is v − rt. Water is added for ${c}t minutes at s liters per minute, which adds ${c}st liters: v − rt + ${c}st.`,
    };
  }
  if (kind === 'overtime') {
    const base = r.pick([30, 35, 38, 40]);
    const up = r.pick(['1.5', '2']);
    const who = r.pick(['An electrician', 'A technician', 'A driver', 'A cook']);
    return {
      context: 'Algebraic expressions',
      stem: `${who} earns w dollars per hour for the first ${base} hours of a week and ${up} times that hourly rate for each hour after the first ${base}. Last week, this person worked h hours, where h is greater than ${base}.`,
      ask: `Select the expression for the amount, in dollars, earned last week for the hours after the first ${base} only, and the expression for the total amount, in dollars, earned last week. ${SELECT}`,
      columns: [`Hours after the first ${base}`, 'Total for the week'],
      ...pick6([`${up}w(h − ${base})`, `${base}w + ${up}w(h − ${base})`], [[`${base}w + ${up}wh`, 'tpa-expression'], [`${up}wh`, 'tpa-expression'], [`w(h − ${base})`, 'rule-ignored'], [`${base}w + ${up}(h − ${base})`, 'tpa-expression']]),
      explanation: `The extra hours are h − ${base}, each paid ${up}w dollars: ${up}w(h − ${base}). The first ${base} hours add ${base}w dollars: ${base}w + ${up}w(h − ${base}).`,
    };
  }
  if (kind === 'mix') {
    const [x1, x2] = r.pick([
      ['almonds', 'raisins'],
      ['green tea', 'black tea'],
      ['white sand', 'gray sand'],
      ['wheat flour', 'rye flour'],
    ] as const);
    return {
      context: 'Algebraic expressions',
      stem: `A shop mixed x kilograms of ${x1} that cost it a dollars per kilogram with y kilograms of ${x2} that cost it b dollars per kilogram. It then sold all of the mixture at s dollars per kilogram.`,
      ask: `Select the expression for the cost, in dollars, of one kilogram of the mixture, and the expression for the shop's total profit, in dollars, on the mixture. ${SELECT}`,
      columns: ['Cost of one kilogram', 'Total profit'],
      ...pick6(['(ax + by)/(x + y)', 's(x + y) − ax − by'], [['(a + b)/2', 'averaged-percents'], ['(a + b)/(x + y)', 'tpa-expression'], ['s(x + y) − (a + b)', 'tpa-expression'], ['s − ax − by', 'tpa-stopped-early']]),
      explanation: 'The mixture costs ax + by dollars in total and weighs x + y kilograms, so one kilogram costs (ax + by)/(x + y). Sales bring in s(x + y) dollars, so the profit is s(x + y) − ax − by.',
    };
  }
  const shop = r.pick(['jacket', 'tent', 'backpack', 'radio']);
  if (r.chance(0.5))
    return {
      context: 'Algebraic expressions',
      stem: `A store lowered the price of a ${shop} from p dollars by r percent. It then added a delivery charge of d dollars to the new price of each ${shop}. A customer bought m of them at the final price.`,
      ask: `Select the expression for the final price, in dollars, of one ${shop}, and the expression for the total, in dollars, that the customer paid. ${SELECT}`,
      columns: ['Final price of one', 'Total paid'],
      ...pick6(['p(1 − r/100) + d', 'm(p(1 − r/100) + d)'], [['mp(1 − r/100) + d', 'tpa-expression'], ['(p + d)(1 − r/100)', 'tpa-expression'], ['p − r/100 + d', 'tpa-expression'], ['m(p − r + d)', 'tpa-expression']]),
      explanation: 'Lowering p by r percent multiplies it by 1 − r/100. The d dollars are added after that: p(1 − r/100) + d. The charge applies to each of the m units, so the whole price is multiplied by m: m(p(1 − r/100) + d).',
    };
  return {
    context: 'Algebraic expressions',
    stem: `A store raised the price of a ${shop} from p dollars by r percent. It then took d dollars off the new price of each ${shop}. A customer bought m of them at the final price.`,
    ask: `Select the expression for the final price, in dollars, of one ${shop}, and the expression for the total, in dollars, that the customer paid. ${SELECT}`,
    columns: ['Final price of one', 'Total paid'],
    ...pick6(['p(1 + r/100) − d', 'm(p(1 + r/100) − d)'], [['mp(1 + r/100) − d', 'tpa-expression'], ['(p − d)(1 + r/100)', 'tpa-expression'], ['p + r/100 − d', 'tpa-expression'], ['m(p + r − d)', 'tpa-expression']]),
    explanation: 'Raising p by r percent multiplies it by 1 + r/100. The d dollars come off after that: p(1 + r/100) − d. The discount applies to each of the m units, so the whole price is multiplied by m: m(p(1 + r/100) − d).',
  };
}

export const TPA_FAMILIES: Record<string, { make: (r: Rng, level: number) => Draft | null; levels: [number, number] }> = {
  budget: { make: budget, levels: [1, 4] },
  percents: { make: percents, levels: [1, 5] },
  means: { make: means, levels: [1, 5] },
  'break-even': { make: breakEven, levels: [1, 4] },
  order: { make: order, levels: [1, 5] },
  joint: { make: joint, levels: [2, 5] },
  cycles: { make: cycles, levels: [2, 5] },
  extremes: { make: extremes, levels: [2, 5] },
  expressions: { make: expressions, levels: [2, 5] },
};

// ---------------------------------------------------------------------------
// Assemblage
// ---------------------------------------------------------------------------

export function generateTPAOnce(level: number, seed: number, independent = true): TPAQuestion | null {
  const r = rng(seed);
  const family = r.pick(Object.keys(TPA_FAMILIES).filter((k) => TPA_FAMILIES[k]!.levels[0] <= level && level <= TPA_FAMILIES[k]!.levels[1]));
  const d = TPA_FAMILIES[family]!.make(r, level);
  if (!d || d.right[0] === d.right[1]) return null;
  const err = new Map<Value, NamedError>();
  for (const [v, e] of d.wrong) {
    if (d.right.includes(v) || err.has(v) || err.size === 4) continue;
    if (typeof v === 'number' && (!Number.isInteger(v) || v <= 0)) continue;
    err.set(v, e);
  }
  const values: Value[] = d.fixed ?? [...d.right, ...err.keys()].sort((a, b) => Number(a) - Number(b));
  if (values.length !== (family === 'order' ? 5 : 6) || new Set(values).size !== values.length) return null;
  const text = (v: Value) => (typeof v === 'string' ? v : (d.fmt ?? num)(v));
  const answers = d.right.map((v) => values.indexOf(v)) as [number, number];
  const errors = ([0, 1] as const).map((c) => values.map((v) => (v === d.right[c] ? null : v === d.right[1 - c] ? 'tpa-swapped' : err.get(v)!))) as TPAQuestion['errors'];
  const q: TPAQuestion = { kind: 'TPA', id: `gen:tpa:${TPA_VERSION}:${level}:${seed}`, level, seed, context: d.context, family, stem: d.stem, ask: d.ask, columns: d.columns, options: values.map(text), answers, errors, explanation: d.explanation };
  if (independent && !checkTPA(q).ok) return null;
  return q;
}

/** Question valide à partir d'une graine (essais dérivés si une contrainte échoue). */
export function generateTPA(level: number, seed: number, maxTries = 400, version: number = TPA_VERSION, independent = true): { q: TPAQuestion; tries: number } | null {
  if (!TPA_SUPPORTED_VERSIONS.includes(version)) return null;
  for (let k = 0; k < maxTries; k++) {
    const q = generateTPAOnce(level, derive(seed, k), independent);
    if (q) return { q, tries: k + 1 };
  }
  return null;
}
