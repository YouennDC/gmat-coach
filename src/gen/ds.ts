// Générateur Data Sufficiency (contenu original, en anglais).
// Une question = un « monde » vrai tiré au hasard, des faits vrais sur ce monde, et une question. La suffisance
// se décide par énumération : un énoncé suffit si tous les mondes qu'il autorise donnent la même réponse.
// Le résultat est revérifié par ds-check.ts, qui relit le texte affiché et énumère un domaine plus large.

import { checkDS } from './ds-check.ts';
import { derive, rng, type Rng } from './rng.ts';
import type { DSQuestion, NamedError } from './types.ts';

export const DS_VERSION = 1;
export const DS_SUPPORTED_VERSIONS = [1];

export const DS_OPTIONS = [
  'Statement (1) ALONE is sufficient, but statement (2) alone is not sufficient.',
  'Statement (2) ALONE is sufficient, but statement (1) alone is not sufficient.',
  'BOTH statements TOGETHER are sufficient, but NEITHER statement ALONE is sufficient.',
  'EACH statement ALONE is sufficient.',
  'Statements (1) and (2) TOGETHER are NOT sufficient.',
];

type World = readonly number[];

interface Fact {
  /** Nombre d'étapes de raisonnement (1 à 4). */
  d: number;
  text: string;
  ok: (w: World) => boolean;
  /** Pourquoi l'énoncé suffit (quand il suffit). */
  how?: string;
  /** Erreur de qui le croit insuffisant alors qu'il suffit, et l'inverse. */
  miss?: NamedError;
  assume?: NamedError;
}

interface Ask {
  /** Niveau minimal. */
  lv: number;
  text: string;
  of: (w: World) => number | boolean;
  fmt?: (v: number) => string;
  /** Vrai si le fait donne directement la réponse (question sans intérêt). */
  direct?: RegExp;
}

interface Setup {
  context: string;
  stem: string;
  truth: World;
  worlds: () => World[];
  show: (w: World) => string;
  asks: Ask[];
  facts: Array<Fact | null | false>;
}

const pl = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
const grid = (a: number, b: number, c: number, d: number, keep: (x: number, y: number) => boolean = () => true): World[] => {
  const out: World[] = [];
  for (let x = a; x <= b; x++) for (let y = c; y <= d; y++) if (keep(x, y)) out.push([x, y]);
  return out;
};
/** Grilles identiques d'une question à l'autre : construites une seule fois. */
const cache = new Map<string, World[]>();
const memo = (key: string, make: () => World[]) => () => {
  let v = cache.get(key);
  if (!v) cache.set(key, (v = make()));
  return v;
};
const pctText = (v: number) => `${Number((v * 100).toFixed(1))}%`;

// ---------------------------------------------------------------------------
// Familles
// ---------------------------------------------------------------------------

function prices(r: Rng): Setup | null {
  const [shop, A, B] = r.pick([
    ['stationery shop', 'notebook', 'marker'],
    ['bakery', 'baguette', 'tart'],
    ['garden center', 'fern', 'cactus pot'],
    ['bookstore', 'map', 'calendar'],
    ['cinema', 'ticket', 'snack'],
  ] as const);
  const a = r.int(2, 12);
  const b = r.int(2, 12);
  if (a === b) return null;
  const [p, q] = [r.int(2, 5), r.int(2, 5)];
  const [s, t] = [r.int(2, 7), r.int(2, 7)];
  const k = r.int(2, 3);
  const buy = (x: number, y: number) => `${pl(x, A)} and ${pl(y, B)}`;
  const [hi, lo, hn, ln] = a > b ? [0, 1, A, B] : [1, 0, B, A];
  const top = Math.max(a, b);
  const low = Math.min(a, b);
  const g = gcd(p, q);
  const max = a + b + r.int(1, 3);
  return {
    context: 'Unit prices',
    stem: `At a ${shop}, each ${A} costs $a and each ${B} costs $b, where a and b are positive integers.`,
    truth: [a, b],
    worlds: memo('ab60', () => grid(1, 60, 1, 60)),
    show: ([x, y]) => `a = ${x} and b = ${y}`,
    asks: [
      { lv: 1, text: 'What is the value of a?', of: (w) => w[0]! },
      { lv: 1, text: 'What is the value of b?', of: (w) => w[1]!, direct: /^Each [^$]* costs \$\d+\.$/ },
      { lv: 1, text: 'Is a greater than b?', of: (w) => w[0]! > w[1]!, direct: /more than each/ },
      { lv: 3, text: `What is the total cost, in dollars, of ${buy(p * 2, q * 2)}?`, of: (w) => 2 * p * w[0]! + 2 * q * w[1]! },
      { lv: 3, text: `What is the total cost, in dollars, of ${buy(p + s, q + t)}?`, of: (w) => (p + s) * w[0]! + (q + t) * w[1]! },
    ],
    facts: [
      { d: 1, text: `Together, ${buy(p, q)} cost $${p * a + q * b}.`, ok: (w) => p * w[0]! + q * w[1]! === p * a + q * b, how: `it gives ${p}a + ${q}b = ${p * a + q * b}, which is enough here because a and b are positive integers or because the question asks for this combination.`, miss: 'ds-integers', assume: 'ds-two-cases' },
      (s !== p || t !== q) && { d: 2, text: `Together, ${buy(s, t)} cost $${s * a + t * b}.`, ok: (w) => s * w[0]! + t * w[1]! === s * a + t * b, how: `it gives ${s}a + ${t}b = ${s * a + t * b}, which is enough here because a and b are positive integers or because the question asks for this combination.`, miss: 'ds-integers' },
      { d: 1, text: `Each ${hn} costs $${top - low} more than each ${ln}.`, ok: (w) => w[hi]! - w[lo]! === top - low, how: 'it fixes the difference between a and b, and so which one is greater.', assume: 'ds-carry-over' },
      { d: 1, text: `Each ${B} costs $${b}.`, ok: (w) => w[1] === b, assume: 'ds-carry-over' },
      g === 1 && { d: 2, text: `Together, ${buy(p * k, q * k)} cost $${k * (p * a + q * b)}.`, ok: (w) => p * w[0]! + q * w[1]! === p * a + q * b, how: `dividing by ${k} gives ${p}a + ${q}b = ${p * a + q * b}, which is enough here.`, miss: 'ds-integers' },
      top % low === 0 && { d: 2, text: `Each ${hn} costs ${top / low} times as much as each ${ln}.`, ok: (w) => w[hi]! === (top / low) * w[lo]!, how: 'it shows which price is greater.', assume: 'ds-ratio-as-amount' },
      b > 2 && { d: 3, text: `If each ${A} cost $1 more and each ${B} cost $2 less, ${buy(p, q)} would cost $${p * (a + 1) + q * (b - 2)}.`, ok: (w) => p * w[0]! + q * w[1]! === p * a + q * b, how: `removing the changes gives ${p}a + ${q}b = ${p * a + q * b}, which is enough here.`, miss: 'ds-integers' },
      { d: 3, text: `If the two prices were swapped, ${buy(p + 1, p)} would cost $${top - low} ${a > b ? 'less' : 'more'}.`, ok: (w) => w[0]! - w[1]! === a - b, how: 'swapping changes the total by exactly the difference between the prices, so a − b is known.', assume: 'ds-carry-over' },
      { d: 2, text: `The total cost of ${buy(1, 1)} is less than $${max}.`, ok: (w) => w[0]! + w[1]! < max },
    ],
  };
}

function percentChange(r: Rng): Setup | null {
  const item = r.pick(['museum pass', 'desk lamp', 'train ticket', 'yoga class', 'phone case']);
  const x = 20 * r.int(1, 5);
  const pct = r.pick([5, 10, 15, 20, 25, 30, 40, 50]);
  const y = x + (x * pct) / 100;
  if (!Number.isInteger(y)) return null;
  const inc = y - x;
  const g = gcd(inc, y);
  const T = pct + r.pick([-5, 5]);
  const incMin = Math.max(1, inc - r.int(1, 3));
  const xMax = x + r.int(1, 9);
  if (incMin >= inc || T === 0) return null;
  return {
    context: 'Percent increase',
    stem: `In 2024, a ${item} cost $x. In 2025, it cost $y, where x and y are integers and 0 < x < y.`,
    truth: [x, y],
    worlds: memo('pct150', () => grid(1, 150, 1, 150, (u, v) => u < v)),
    show: ([u, v]) => `x = ${u} and y = ${v}`,
    asks: [
      { lv: 1, text: 'By what percent did the price increase from 2024 to 2025?', of: (w) => w[1]! / w[0]!, fmt: (v) => pctText(v - 1) },
      { lv: 1, text: 'What is the value of x?', of: (w) => w[0]!, direct: /^The 2024 price was/ },
      { lv: 1, text: 'What is the value of y?', of: (w) => w[1]!, direct: /^The 2025 price was \$/ },
      { lv: 3, text: `Was the percent increase in the price from 2024 to 2025 greater than ${T}%?`, of: (w) => (w[1]! - w[0]!) * 100 > T * w[0]! },
    ],
    facts: [
      { d: 1, text: `The price increased by $${inc}.`, ok: (w) => w[1]! - w[0]! === inc, assume: 'absolute-vs-percent' },
      { d: 1, text: `The 2024 price was $${x}.`, ok: (w) => w[0] === x, assume: 'ds-carry-over' },
      { d: 1, text: `The 2025 price was $${y}.`, ok: (w) => w[1] === y, assume: 'ds-carry-over' },
      { d: 2, text: `The 2025 price was ${100 + pct}% of the 2024 price.`, ok: (w) => w[1]! * 100 === w[0]! * (100 + pct), how: `y = ${(100 + pct) / 100}x, so the percent increase is ${pct}%, whatever x is.`, miss: 'ds-ratio-enough', assume: 'ds-ratio-as-amount' },
      { d: 2, text: `The sum of the 2024 price and the 2025 price was $${x + y}.`, ok: (w) => w[0]! + w[1]! === x + y },
      { d: 3, text: `The increase was equal to ${inc / g}/${y / g} of the 2025 price.`, ok: (w) => (w[1]! - w[0]!) * y === inc * w[1]!, how: `y − x = (${inc / g}/${y / g})y gives the ratio of x to y, so the percent increase is known.`, miss: 'ds-ratio-enough', assume: 'ds-ratio-as-amount' },
      { d: 3, text: `If the price had increased by twice as many dollars, the 2025 price would have been ${100 + 2 * pct}% of the 2024 price.`, ok: (w) => (w[1]! - w[0]!) * 100 === pct * w[0]!, how: `twice the increase is ${2 * pct}% of x, so the increase is ${pct}% of x.`, miss: 'ds-ratio-enough', assume: 'ds-ratio-as-amount' },
      { d: 3, text: `The increase was greater than $${incMin}, and the 2024 price was less than $${xMax}.`, ok: (w) => w[1]! - w[0]! > incMin && w[0]! < xMax, how: 'the smallest possible increase and the largest possible starting price already settle the comparison.' },
      Number.isInteger((y * y) / x) && y !== (y * y) / x && { d: 4, text: `If the price increases by the same percent from 2025 to 2026, the 2026 price will be $${(y * y) / x}.`, ok: (w) => w[1]! * w[1]! * x === w[0]! * y * y },
    ],
  };
}

function ratio(r: Rng): Setup | null {
  const [group, A, B] = r.pick([
    ['chess club', 'juniors', 'seniors'],
    ['choir', 'sopranos', 'altos'],
    ['parking lot', 'cars', 'vans'],
    ['library cart', 'novels', 'atlases'],
    ['repair shop', 'bicycles', 'scooters'],
  ] as const);
  const u = r.int(1, 5);
  const v = r.int(1, 5);
  const m = r.int(2, 8);
  if (gcd(u, v) !== 1 || u === v) return null;
  const [a, b] = [u * m, v * m];
  const tot = a + b;
  const lo = tot - r.int(1, 4);
  const hi = tot + r.int(1, 5);
  const add = r.int(2, 6);
  const g2 = gcd(a + add, b);
  const [hiN, loN, hiI, loI] = a > b ? [A, B, 0, 1] : [B, A, 1, 0];
  const diff = Math.abs(a - b);
  const pct = (100 * a) / tot;
  const half = diff % 2 === 0 && diff > 0;
  return {
    context: 'Ratios',
    stem: `A ${group} contains a ${A} and b ${B}, where a and b are positive integers, and nothing else.`,
    truth: [a, b],
    worlds: memo('ratio120', () => grid(1, 120, 1, 120)),
    show: ([x, y]) => `a = ${x} and b = ${y}`,
    asks: [
      { lv: 1, text: 'What is the value of a?', of: (w) => w[0]! },
      { lv: 1, text: 'What is the value of a + b?', of: (w) => w[0]! + w[1]!, direct: /total number/ },
      { lv: 1, text: 'What is the ratio of a to b?', of: (w) => w[0]! / w[1]!, fmt: (x) => (Math.abs(x - a / b) < 1e-12 ? `${u} to ${v}` : `about ${x.toFixed(2)} to 1`), direct: /^The ratio of a/ },
      { lv: 2, text: 'Is a greater than b?', of: (w) => w[0]! > w[1]!, direct: /more \w+ than/ },
      { lv: 3, text: `What percent of a + b is a?`, of: (w) => w[0]! / (w[0]! + w[1]!), fmt: pctText, direct: /percent of/ },
    ],
    facts: [
      { d: 1, text: `The total number of ${A} and ${B} is ${tot}.`, ok: (w) => w[0]! + w[1]! === tot, assume: 'ds-carry-over' },
      { d: 1, text: `There are ${diff} more ${hiN} than ${loN}.`, ok: (w) => w[hiI]! - w[loI]! === diff, assume: 'ds-carry-over' },
      { d: 1, text: `The ratio of a to b is ${u} to ${v}.`, ok: (w) => w[0]! * v === w[1]! * u, how: 'a ratio is all that the question needs.', miss: 'ds-ratio-enough', assume: 'ds-ratio-as-amount' },
      { d: 2, text: `The total number of ${A} and ${B} is greater than ${lo} and less than ${hi}.`, ok: (w) => w[0]! + w[1]! > lo && w[0]! + w[1]! < hi, assume: 'ds-two-cases' },
      { d: 2, text: `The number of ${A} is a multiple of ${m}, and the number of ${B} is ${b}.`, ok: (w) => w[0]! % m === 0 && w[1] === b },
      Number.isInteger(pct) && { d: 2, text: `Exactly ${pct}% of the total are ${A}.`, ok: (w) => w[0]! * 100 === pct * (w[0]! + w[1]!), how: `a is ${pct}% of the total and b is ${100 - pct}%, which fixes their ratio.`, miss: 'ds-ratio-enough', assume: 'ds-ratio-as-amount' },
      { d: 3, text: `If ${add} ${A} were added, the ratio of ${A} to ${B} would be ${(a + add) / g2} to ${b / g2}.`, ok: (w) => (w[0]! + add) * b === (a + add) * w[1]!, assume: 'ds-ratio-as-amount' },
      half && { d: 3, text: `If ${diff / 2} of the ${hiN} were replaced by ${loN}, there would be as many ${A} as ${B}.`, ok: (w) => w[hiI]! - w[loI]! === diff, how: `there are ${diff} more ${hiN} than ${loN}.`, assume: 'ds-carry-over' },
      Number.isInteger(pct) && { d: 4, text: `If the number of ${A} doubled and the number of ${B} did not change, the total would increase by ${pct}%.`, ok: (w) => w[0]! * 100 === pct * (w[0]! + w[1]!), how: `the increase is exactly a, so a is ${pct}% of a + b.`, miss: 'ds-ratio-enough', assume: 'ds-ratio-as-amount' },
      { d: 4, text: `If the number of ${A} and the number of ${B} both increased by ${add}, their ratio would be ${(a + add) / gcd(a + add, b + add)} to ${(b + add) / gcd(a + add, b + add)}.`, ok: (w) => (w[0]! + add) * (b + add) === (w[1]! + add) * (a + add), how: 'the greater number stays greater when the same amount is added to both.', assume: 'ds-ratio-as-amount' },
    ],
  };
}

const CUBE = (n: number) => () => {
  const out: World[] = [];
  for (let x = 1; x <= n; x++) for (let y = 1; y <= n; y++) for (let z = 1; z <= n; z++) out.push([x, y, z]);
  return out;
};

function averages(r: Rng): Setup | null {
  const [who, unit] = r.pick([
    ['Three trucks, X, Y, and Z, delivered', 'crates'],
    ['Three volunteers, X, Y, and Z, planted', 'trees'],
    ['Three stores, X, Y, and Z, sold', 'kayaks'],
    ['Three printers, X, Y, and Z, produced', 'posters'],
  ] as const);
  const [x, y, z] = [r.int(3, 16), r.int(3, 16), r.int(3, 16)];
  const s = x + y + z;
  if (s % 3 !== 0) return null;
  const avg = s / 3;
  const T = avg + r.pick([-2, -1, 1]);
  const k = r.int(2, 5);
  const small = Math.min(x, y, z);
  const S = (w: World) => w[0]! + w[1]! + w[2]!;
  const cmp = (n: number, m: number, i: string, j: string) => (n > m ? `${i} exceeds ${j} by ${n - m}` : `${j} exceeds ${i} by ${m - n}`);
  return {
    context: 'Averages',
    stem: `${who} x, y, and z ${unit}, respectively, where x, y, and z are positive integers.`,
    truth: [x, y, z],
    worlds: memo('cube30', CUBE(30)),
    show: (w) => `x = ${w[0]}, y = ${w[1]}, and z = ${w[2]}`,
    asks: [
      { lv: 1, text: 'What is the average (arithmetic mean) of x, y, and z?', of: (w) => S(w) / 3, fmt: (v) => String(Number(v.toFixed(2))) },
      { lv: 1, text: 'What is the value of x + y + z?', of: S },
      { lv: 2, text: `Is the average (arithmetic mean) of x, y, and z greater than ${T}?`, of: (w) => S(w) > 3 * T },
      { lv: 3, text: 'Is y equal to the average (arithmetic mean) of x, y, and z?', of: (w) => 3 * w[1]! === S(w) },
    ],
    facts: [
      { d: 1, text: `x + y = ${x + y}`, ok: (w) => w[0]! + w[1]! === x + y, assume: 'ds-carry-over' },
      { d: 1, text: `z = ${z}`, ok: (w) => w[2] === z, assume: 'ds-carry-over' },
      { d: 1, text: `y = ${y}`, ok: (w) => w[1] === y, assume: 'ds-carry-over' },
      { d: 2, text: `x + z = ${x + z}`, ok: (w) => w[0]! + w[2]! === x + z, assume: 'ds-carry-over' },
      (x + y) % 2 === 0 && { d: 2, text: `The average (arithmetic mean) of x and y is ${(x + y) / 2}.`, ok: (w) => w[0]! + w[1]! === x + y, assume: 'ds-carry-over' },
      { d: 2, text: `x, y, and z are all greater than ${small - 1}.`, ok: (w) => w.every((v) => v > small - 1), how: 'the average cannot be lower than the smallest value.', miss: 'ds-missed-sufficient' },
      { d: 3, text: `If each of the three numbers were increased by ${k}, their sum would be ${s + 3 * k}.`, ok: (w) => S(w) === s, how: `the sum would increase by ${3 * k}, so x + y + z = ${s}.`, miss: 'ds-missed-sufficient' },
      { d: 3, text: `2x + y = ${2 * x + y} and y + 2z = ${y + 2 * z}`, ok: (w) => 2 * w[0]! + w[1]! === 2 * x + y && w[1]! + 2 * w[2]! === y + 2 * z, how: `adding the two equations gives 2x + 2y + 2z = ${2 * s}, so x + y + z = ${s}.`, miss: 'ds-missed-sufficient' },
      x !== y && y !== z && { d: 3, text: `${cmp(x, y, 'x', 'y')}, and ${cmp(y, z, 'y', 'z')}.`, ok: (w) => w[0]! - w[1]! === x - y && w[1]! - w[2]! === y - z, how: 'x and z can both be written in terms of y, so y can be compared with the average.', assume: 'ds-ratio-as-amount' },
      { d: 4, text: `The average (arithmetic mean) of x and y is ${(x + y) / 2}, and the average of y and z is ${(y + z) / 2}.`, ok: (w) => w[0]! + w[1]! === x + y && w[1]! + w[2]! === y + z, assume: 'averaged-percents' },
      { d: 4, text: `If z were replaced by ${z + 3 * k}, the average (arithmetic mean) of the three numbers would be ${avg + k}.`, ok: (w) => w[0]! + w[1]! === x + y, assume: 'ds-carry-over' },
    ],
  };
}

function divisibility(r: Rng): Setup | null {
  const [thing, pile] = r.pick([
    ['boxes', 'stacks'],
    ['chairs', 'rows'],
    ['tiles', 'packs'],
    ['bottles', 'crates'],
  ] as const);
  const K = r.pick([6, 8, 10, 12, 15]);
  const n = r.chance(0.5) ? K * r.int(2, 9) : r.int(14, 110);
  if (n > 130) return null;
  const divs = [2, 3, 4, 5, 6, 8, 9, 10, 12, 15, 16, 18, 20, 24, 30].filter((d) => n % d === 0);
  const [m1, m2] = r.sample(divs, 2);
  const mod = r.pick([K, 2 * K, K / gcd(K, 2), 9, 7].filter((d) => d > 2));
  const mod2 = r.pick([3, 4, 5, 6]);
  const c = r.int(1, 5);
  const above = [3, 4, 5, 6, 8, 9, 10, 12, 15].filter((d) => (n + c) % d === 0).at(-1);
  const mul = r.pick([5, 7, 3, 2]);
  const lo = n - r.int(2, 8);
  const hi = n + r.int(2, 8);
  const rm = r.pick([3, 4, 5]);
  const roots = [4, 6, 8, 10, 12, 15].filter((d) => n % d === 0);
  const root = roots.length ? r.pick(roots) : 0;
  return {
    context: 'Divisibility',
    stem: `A warehouse has n ${thing}, where n is a positive integer.`,
    truth: [n],
    worlds: memo('n720', () => Array.from({ length: 720 }, (_, i) => [i + 1])),
    show: ([v]) => `n = ${v}`,
    asks: [
      { lv: 2, text: `Can all of the ${thing} be arranged in ${pile} of exactly ${K} ${thing} each, with none left over?`, of: (w) => w[0]! % K === 0 },
      { lv: 2, text: 'What is the value of n?', of: (w) => w[0]! },
      { lv: 3, text: `What is the remainder when n is divided by ${rm}?`, of: (w) => w[0]! % rm },
    ],
    facts: [
      m1 !== undefined && { d: 1, text: `n is divisible by ${m1}.`, ok: (w) => w[0]! % m1 === 0, how: 'it fixes the remainder that the question depends on.', assume: 'ds-two-cases' },
      m2 !== undefined && { d: 1, text: `n is divisible by ${m2}.`, ok: (w) => w[0]! % m2 === 0, how: 'it fixes the remainder that the question depends on.', assume: 'ds-two-cases' },
      n % mod !== 0 && { d: 2, text: `When n is divided by ${mod}, the remainder is ${n % mod}.`, ok: (w) => w[0]! % mod === n % mod, how: 'it fixes the remainder that the question depends on.' },
      n % mod2 !== 0 && { d: 2, text: `When n is divided by ${mod2}, the remainder is ${n % mod2}.`, ok: (w) => w[0]! % mod2 === n % mod2, how: 'it fixes the remainder that the question depends on.' },
      { d: 2, text: `n is greater than ${lo} and less than ${hi}.`, ok: (w) => w[0]! > lo && w[0]! < hi },
      above !== undefined && { d: 3, text: `If ${c} more ${thing} arrived, the total would be divisible by ${above}.`, ok: (w) => (w[0]! + c) % above === 0, how: `n + ${c} is a multiple of ${above}, which fixes the remainder that the question depends on.` },
      n % K === 0 && { d: 3, text: `${mul}n is divisible by ${K}.`, ok: (w) => (mul * w[0]!) % K === 0, how: `${mul} and ${K} have no common factor, so n itself is divisible by ${K}.`, miss: 'ds-missed-sufficient', assume: 'ds-common-factor' },
      divs.length > 2 && { d: 4, text: `n is divisible by both ${divs.at(-1)} and ${divs.at(-2)}.`, ok: (w) => w[0]! % divs.at(-1)! === 0 && w[0]! % divs.at(-2)! === 0, how: 'n is divisible by the least common multiple of the two numbers.', assume: 'ds-common-factor' },
      root > 0 && { d: 4, text: `n² is divisible by ${root * root}.`, ok: (w) => (w[0]! * w[0]!) % (root * root) === 0, how: `n² is a multiple of ${root}², so n is a multiple of ${root}.`, assume: 'ds-common-factor' },
    ],
  };
}

function signs(r: Rng): Setup | null {
  const nz = () => r.int(1, 9) * (r.chance(0.5) ? 1 : -1);
  const [x, y] = [nz(), nz()];
  if (Math.abs(x) === Math.abs(y)) return null;
  const c = r.int(0, 4);
  const rel = (v: number, t: string) => `${t} ${v > 0 ? '>' : '<'} 0`;
  const k = y - x;
  return {
    context: 'Number properties',
    stem: 'x and y are nonzero integers.',
    truth: [x, y],
    worlds: memo('xy24', () => grid(-24, 24, -24, 24, (u, v) => u !== 0 && v !== 0)),
    show: (w) => `x = ${w[0]} and y = ${w[1]}`.replace(/-/g, '−'),
    asks: [
      { lv: 2, text: 'Is xy > 0?', of: (w) => w[0]! * w[1]! > 0 },
      { lv: 2, text: 'Is x > y?', of: (w) => w[0]! > w[1]! },
      { lv: 2, text: 'Is x > 0?', of: (w) => w[0]! > 0 },
      { lv: 3, text: 'Is x + y > 0?', of: (w) => w[0]! + w[1]! > 0 },
      { lv: 4, text: 'Is |x| > |y|?', of: (w) => Math.abs(w[0]!) > Math.abs(w[1]!) },
    ],
    facts: [
      { d: 1, text: rel(y, 'y'), ok: (w) => w[1]! > 0 === y > 0, assume: 'ds-carry-over' },
      x + y > c && { d: 1, text: `x + y > ${c}`, ok: (w) => w[0]! + w[1]! > c, assume: 'ds-forgot-negative' },
      x - y > c && { d: 1, text: `x − y > ${c}`, ok: (w) => w[0]! - w[1]! > c, how: 'it shows that x is greater than y.', assume: 'ds-forgot-negative' },
      { d: 2, text: `y = x ${k > 0 ? '+' : '−'} ${Math.abs(k)}`, ok: (w) => w[1]! - w[0]! === k, how: 'it shows which of the two numbers is greater.', assume: 'ds-forgot-negative' },
      { d: 2, text: rel(x * x * y, 'x²y'), ok: (w) => w[1]! > 0 === y > 0, how: 'x² is positive, so the sign is the sign of y.', assume: 'ds-forgot-negative' },
      { d: 2, text: rel(x * y * y * y, 'xy³'), ok: (w) => w[0]! * w[1]! > 0 === x * y > 0, how: 'y³ has the same sign as y, so this is the sign of xy.', miss: 'ds-missed-sufficient', assume: 'ds-forgot-negative' },
      x * x > y * y ? { d: 3, text: 'x² > y²', ok: (w) => w[0]! * w[0]! > w[1]! * w[1]!, how: 'taking square roots gives |x| > |y|.', assume: 'ds-forgot-negative' } : { d: 3, text: 'y² > x²', ok: (w) => w[1]! * w[1]! > w[0]! * w[0]!, how: 'taking square roots gives |y| > |x|.', assume: 'ds-forgot-negative' },
      x > y ? { d: 3, text: 'x³ > y³', ok: (w) => w[0]! > w[1]!, how: 'cubes keep the order of the numbers, so x > y.', miss: 'ds-missed-sufficient', assume: 'ds-forgot-negative' } : { d: 3, text: 'y³ > x³', ok: (w) => w[1]! > w[0]!, how: 'cubes keep the order of the numbers, so y > x.', assume: 'ds-forgot-negative' },
      x / y > 1 && { d: 4, text: 'x/y > 1', ok: (w) => w[0]! / w[1]! > 1, how: 'x and y have the same sign, and x is farther from 0.', assume: 'ds-forgot-negative' },
      x / y < 1 && { d: 4, text: 'x/y < 1', ok: (w) => w[0]! / w[1]! < 1, assume: 'ds-forgot-negative' },
      (x + y) * (x - y) > 0 && { d: 4, text: '(x + y)(x − y) > 0', ok: (w) => (w[0]! + w[1]!) * (w[0]! - w[1]!) > 0, how: 'the product is x² − y², so |x| > |y|.', assume: 'ds-forgot-negative' },
    ],
  };
}

function travel(r: Rng): Setup | null {
  const [who, did] = r.pick([
    ['truck', 'traveled'],
    ['train', 'traveled'],
    ['ferry', 'traveled'],
    ['coach', 'traveled'],
  ] as const);
  const v = 10 * r.int(3, 10);
  const t = r.int(3, 9);
  const u = 5 * r.int(1, 4);
  const h = r.int(2, 3);
  const D = v * t;
  const T = t + r.pick([-1, 1]);
  const up = v / (t - 1);
  return {
    context: 'Speed and distance',
    stem: `A ${who} ${did} at a constant speed of v kilometers per hour for t hours, where v and t are positive integers.`,
    truth: [v, t],
    worlds: memo('vt', () => grid(1, 200, 1, 40)),
    show: (w) => `v = ${w[0]} and t = ${w[1]}`,
    asks: [
      { lv: 2, text: `How many kilometers did the ${who} travel?`, of: (w) => w[0]! * w[1]!, direct: /total distance was/ },
      { lv: 2, text: 'What is the value of t?', of: (w) => w[1]!, direct: /^The trip lasted \d/ },
      { lv: 2, text: `Did the trip last more than ${T} hours?`, of: (w) => w[1]! > T, direct: /^The trip lasted/ },
      { lv: 2, text: 'What is the value of v?', of: (w) => w[0]!, direct: /^In the first/ },
    ],
    facts: [
      { d: 1, text: `The trip lasted ${t} hours.`, ok: (w) => w[1] === t, assume: 'ds-carry-over' },
      { d: 2, text: `The total distance was ${D} kilometers.`, ok: (w) => w[0]! * w[1]! === D, assume: 'ds-two-cases' },
      { d: 2, text: `In the first ${h} hours, the ${who} covered ${v * h} kilometers.`, ok: (w) => w[0] === v && w[1]! >= h, assume: 'ds-carry-over' },
      { d: 2, text: `The ${who} covered more than ${v * (t - 1)} kilometers at a speed of less than ${v + 5} kilometers per hour.`, ok: (w) => w[0]! * w[1]! > v * (t - 1) && w[0]! < v + 5, how: 'at the highest possible speed, the distance already requires that many hours.' },
      { d: 3, text: `If the speed had been ${u} kilometers per hour greater, the ${who} would have covered ${u * t} more kilometers in the same time.`, ok: (w) => w[1] === t, how: `the extra distance is ${u}t = ${u * t}, so t = ${t}.`, miss: 'ds-missed-sufficient', assume: 'ds-carry-over' },
      { d: 3, text: `If the trip had lasted 1 hour more at the same speed, the ${who} would have covered ${D + v} kilometers.`, ok: (w) => w[0]! * (w[1]! + 1) === D + v },
      Number.isInteger(up) && { d: 4, text: `To cover the same distance in 1 hour less, the speed would have had to be ${up} kilometers per hour greater.`, ok: (w) => (w[0]! + up) * (w[1]! - 1) === w[0]! * w[1]!, assume: 'ds-two-cases' },
      { d: 4, text: `At twice the speed, the same distance would have taken ${t / 2} hours less.`, ok: (w) => w[1] === t, how: `at twice the speed, the trip takes half the time, so half of t is ${t / 2}.`, miss: 'ds-missed-sufficient', assume: 'ds-carry-over' },
    ],
  };
}

function overlap(r: Rng): Setup | null {
  const [people, A, B] = r.pick([
    ['employees', 'speak Spanish', 'speak French'],
    ['students', 'take Art', 'take Music'],
    ['members', 'swim', 'cycle'],
    ['customers', 'like coffee', 'like tea'],
  ] as const);
  const N = 5 * r.int(6, 9);
  const both = r.int(3, 9);
  const oa = r.int(3, 14);
  const ob = r.int(3, 14);
  const nei = N - both - oa - ob;
  if (nei < 1 || oa === ob) return null;
  const a = oa + both;
  const b = ob + both;
  const more = a > b;
  return {
    context: 'Overlapping sets',
    stem: `Of ${N} ${people}, some ${A}, some ${B}, some do both, and some do neither.`,
    truth: [oa, ob, both],
    worlds: memo(`ov${N}`, () => {
      const out: World[] = [];
      for (let i = 0; i < N; i++) for (let j = 0; i + j < N; j++) for (let k = 1; i + j + k < N; k++) out.push([i, j, k]);
      return out;
    }),
    show: (w) => `${w[2]} do both, ${w[0]} only ${A}, ${w[1]} only ${B}, and ${N - w[0]! - w[1]! - w[2]!} do neither`,
    asks: [
      { lv: 2, text: `How many of the ${people} do both?`, of: (w) => w[2]!, direct: /do both\.$/ },
      { lv: 2, text: `How many of the ${people} do neither?`, of: (w) => N - w[0]! - w[1]! - w[2]!, direct: /do neither|at least one/ },
      { lv: 3, text: `How many of the ${people} do exactly one of the two?`, of: (w) => w[0]! + w[1]!, direct: /exactly one/ },
    ],
    facts: [
      { d: 1, text: `${a} of the ${people} ${A}.`, ok: (w) => w[0]! + w[2]! === a, assume: 'ds-carry-over' },
      { d: 1, text: `${b} of the ${people} ${B}.`, ok: (w) => w[1]! + w[2]! === b, assume: 'ds-carry-over' },
      { d: 1, text: `${nei} of the ${people} do neither.`, ok: (w) => w[0]! + w[1]! + w[2]! === N - nei, assume: 'ds-carry-over' },
      { d: 2, text: `${both} of the ${people} do both.`, ok: (w) => w[2] === both, assume: 'ds-carry-over' },
      { d: 2, text: `${N - nei} of the ${people} do at least one of the two.`, ok: (w) => w[0]! + w[1]! + w[2]! === N - nei, how: 'the others do neither.', assume: 'ds-carry-over' },
      { d: 2, text: `${a} of the ${people} ${A}, and ${b} ${B}.`, ok: (w) => w[0]! + w[2]! === a && w[1]! + w[2]! === b, assume: 'ds-overlap-ignored' },
      { d: 3, text: `${oa + ob} of the ${people} do exactly one of the two.`, ok: (w) => w[0]! + w[1]! === oa + ob, assume: 'ds-overlap-ignored' },
      { d: 3, text: `The number who ${A} is ${Math.abs(a - b)} ${more ? 'more' : 'less'} than the number who ${B}.`, ok: (w) => w[0]! - w[1]! === a - b, assume: 'ds-carry-over' },
      { d: 3, text: `The number who ${A} plus the number who ${B} is ${a + b}.`, ok: (w) => w[0]! + w[1]! + 2 * w[2]! === a + b, assume: 'ds-overlap-ignored' },
      { d: 4, text: `${oa} of the ${people} ${A} but do not ${B}, and ${both + nei} of the ${people} do either both or neither.`, ok: (w) => w[0] === oa && w[0]! + w[1]! === oa + ob, how: `the other ${N - both - nei} do exactly one of the two.`, assume: 'ds-overlap-ignored' },
      a % both === 0 && { d: 4, text: `The number who ${A} is ${a / both} times the number who do both, and ${b} of the ${people} ${B}.`, ok: (w) => (w[0]! + w[2]!) * both === a * w[2]! && w[1]! + w[2]! === b, assume: 'ds-ratio-as-amount' },
    ],
  };
}

function threshold(r: Rng): Setup | null {
  const [place, thing] = r.pick([
    ['gym', 'visits'],
    ['bike-share service', 'rides'],
    ['coworking space', 'meeting-room bookings'],
    ['streaming service', 'movie rentals'],
  ] as const);
  const F = 5 * r.int(2, 8);
  const c = r.int(2, 6);
  const g = r.int(4, 24);
  const bill = F + c * g;
  const X = F + c * (g + r.pick([-3, -2, -1, 1, 2, 3])) + r.pick([0, 1]);
  const lo = Math.max(1, g - r.int(1, 4));
  const hi = g + r.int(1, 4);
  const k = r.int(2, 6);
  const avg = c + r.int(1, 4);
  const div = r.pick([3, 4, 5, 6].filter((d) => g % d === 0).concat(1));
  const below = bill + r.int(1, c);
  const over = bill - r.int(1, c);
  const more = bill + k * c - r.int(1, 2 * c);
  return {
    context: 'Fixed and variable cost',
    stem: `A ${place} charges a fixed fee of $${F} per month plus $${c} for each of the member's ${thing}. Last month, Lena paid for g ${thing}, where g is a positive integer.`,
    truth: [g],
    worlds: memo('g500', () => Array.from({ length: 500 }, (_, i) => [i + 1])),
    show: ([v]) => `g = ${v} (a bill of $${F + c * v!})`,
    asks: [
      { lv: 1, text: `Was Lena's bill for last month greater than $${X}?`, of: (w) => F + c * w[0]! > X, direct: /bill was (greater|less)/ },
      { lv: 1, text: 'What is the value of g?', of: (w) => w[0]! },
    ],
    facts: [
      { d: 1, text: `g is greater than ${lo}.`, ok: (w) => w[0]! > lo, how: 'the smallest possible g already settles the question.', assume: 'ds-two-cases' },
      { d: 1, text: `g is less than ${hi}.`, ok: (w) => w[0]! < hi, how: 'the largest possible g already settles the question.' },
      { d: 1, text: `Lena's bill was less than $${below}.`, ok: ([v]) => F + c * v! < below, how: `it gives a limit for ${c}g, which settles the question.` },
      { d: 1, text: `Lena's bill was greater than $${over}.`, ok: ([v]) => F + c * v! > over, how: `it gives a limit for ${c}g, which settles the question.` },
      { d: 2, text: `With ${k} more ${thing}, Lena's bill would have been $${bill + k * c}.`, ok: (w) => w[0] === g, how: `${F} + ${c}(g + ${k}) = ${bill + k * c} gives g = ${g}.`, miss: 'ds-missed-sufficient' },
      { d: 2, text: `With ${k} more ${thing}, Lena's bill would have been greater than $${more}.`, ok: ([v]) => F + c * (v! + k) > more, how: `it gives a limit for g + ${k}, which settles the question.` },
      div > 1 && { d: 2, text: `g is a multiple of ${div}.`, ok: (w) => w[0]! % div === 0, assume: 'ds-carry-over' },
      bill !== avg * g && { d: 3, text: `Lena's bill divided by g is ${bill > avg * g ? 'greater' : 'less'} than $${avg}.`, ok: ([v]) => (bill > avg * g ? F + c * v! > avg * v! : F + c * v! < avg * v!), how: `comparing ${F} + ${c}g with ${avg}g gives a limit for g.`, miss: 'ds-missed-sufficient' },
      { d: 3, text: `If g had been twice as large, Lena's bill would have been $${c * g} greater.`, ok: (w) => w[0] === g, how: `the bill would increase by ${c}g = ${c * g}, so g = ${g}.`, miss: 'ds-missed-sufficient' },
    ],
  };
}

function lists(r: Rng): Setup | null {
  const what = r.pick(['delivery times, in days,', 'quiz scores', 'waiting times, in minutes,', 'daily temperatures, in degrees Celsius,']);
  const [p, q, s] = r.sample([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], 3).sort((a, b) => a - b) as [number, number, number];
  const [x, y] = [r.int(2, 20), r.int(2, 20)];
  const med = (w: World) => [p, q, s, w[0]!, w[1]!].sort((a, b) => a - b)[2]!;
  const M = med([x, y]) + r.pick([-1, 0, 1]);
  const sum = p + q + s + x + y;
  const lim = (v: number) => (v > q ? { t: q + r.int(0, Math.max(0, v - q - 1)), up: true } : v < q ? { t: q - r.int(0, Math.max(0, q - v - 1)), up: false } : null);
  const [lx, ly] = [lim(x), lim(y)];
  const [mn, mx] = [Math.min(x, y), Math.max(x, y)];
  return {
    context: 'Median and range',
    stem: `The five ${what} in a list are ${p}, ${q}, ${s}, x, and y, where x and y are positive integers.`,
    truth: [x, y],
    worlds: memo('list60', () => grid(1, 60, 1, 60)),
    show: (w) => `x = ${w[0]} and y = ${w[1]}`,
    asks: [
      { lv: 3, text: 'What is the median of the five numbers?', of: med },
      { lv: 3, text: `Is the median of the five numbers greater than ${M}?`, of: (w) => med(w) > M },
      { lv: 3, text: 'What is the range of the five numbers?', of: (w) => Math.max(s, ...w) - Math.min(p, ...w) },
    ],
    facts: [
      lx && { d: 2, text: `x is ${lx.up ? 'greater' : 'less'} than ${lx.t}.`, ok: (w) => (lx.up ? w[0]! > lx.t : w[0]! < lx.t), how: 'the position of x in the list is enough, not its exact value.', miss: 'ds-missed-sufficient', assume: 'ds-carry-over' },
      ly && { d: 2, text: `y is ${ly.up ? 'greater' : 'less'} than ${ly.t}.`, ok: (w) => (ly.up ? w[1]! > ly.t : w[1]! < ly.t), how: 'the position of y in the list is enough, not its exact value.', miss: 'ds-missed-sufficient', assume: 'ds-carry-over' },
      { d: 2, text: `x + y = ${x + y}`, ok: (w) => w[0]! + w[1]! === x + y },
      { d: 2, text: `x = ${x}`, ok: (w) => w[0] === x, how: 'the median stays the same wherever y is.', assume: 'ds-carry-over' },
      sum % 5 === 0 && { d: 3, text: `The average (arithmetic mean) of the five numbers is ${sum / 5}.`, ok: (w) => w[0]! + w[1]! === x + y, how: `x + y = ${x + y}, and every way to split this sum gives the same answer.`, assume: 'mean-vs-median' },
      mx - mn > 0 && { d: 3, text: `The positive difference between x and y is ${mx - mn}.`, ok: (w) => Math.abs(w[0]! - w[1]!) === mx - mn },
      mn > p && { d: 3, text: `x and y are both greater than ${mn - 1}.`, ok: (w) => w[0]! > mn - 1 && w[1]! > mn - 1, how: 'both numbers go to the upper part of the list.', miss: 'ds-missed-sufficient' },
      mx < s && { d: 3, text: `x and y are both less than ${mx + 1}.`, ok: (w) => w[0]! < mx + 1 && w[1]! < mx + 1, how: 'both numbers go to the lower part of the list.', miss: 'ds-missed-sufficient' },
      { d: 4, text: `xy = ${x * y}`, ok: (w) => w[0]! * w[1]! === x * y, how: 'every pair of factors gives the same answer.' },
      mn < q && mx > q && { d: 4, text: `The product (x − ${q})(y − ${q}) is negative.`, ok: (w) => (w[0]! - q) * (w[1]! - q) < 0, how: `one of the numbers is less than ${q} and the other is greater, so the median is ${q}.`, miss: 'ds-missed-sufficient' },
    ],
  };
}

function weighted(r: Rng): Setup | null {
  const [groups, unit] = r.pick([
    [['Class A', 'Class B'], 'students'],
    [['the day shift', 'the night shift'], 'workers'],
    [['the north office', 'the south office'], 'employees'],
  ] as const);
  const [A, B] = groups;
  const p = 5 * r.int(10, 15);
  const gap = r.pick([10, 20, 30]);
  const q = p + gap;
  const m = r.int(4, 24);
  const n = r.int(4, 24);
  if (m === n) return null;
  const g = gcd(m, n);
  const T = p + (r.chance(0.6) ? gap / 2 : r.pick([gap * 0.4, gap * 0.6]));
  const k = r.int(2, 5);
  const avg = (w: World) => (p * w[0]! + q * w[1]!) / (w[0]! + w[1]!);
  const val = Number(avg([m, n]).toFixed(4));
  const g2 = gcd(m + k, n);
  return {
    context: 'Weighted averages',
    stem: `The average (arithmetic mean) test score is ${p} for the m ${unit} in ${A} and ${q} for the n ${unit} in ${B}, where m and n are positive integers. No one is in both groups.`,
    truth: [m, n],
    worlds: memo('mn80', () => grid(1, 80, 1, 80)),
    show: (w) => `m = ${w[0]} and n = ${w[1]}`,
    asks: [
      { lv: 3, text: `What is the average (arithmetic mean) score of all the ${unit} in the two groups combined?`, of: (w) => w[1]! / w[0]!, fmt: (x) => String(Number(((p + q * x) / (1 + x)).toFixed(1))) },
      { lv: 3, text: `Is the average (arithmetic mean) score of all the ${unit} in the two groups combined greater than ${T}?`, of: (w) => p * w[0]! + q * w[1]! > T * (w[0]! + w[1]!) },
      { lv: 3, text: 'What is the value of n?', of: (w) => w[1]! },
    ],
    facts: [
      { d: 1, text: `m + n = ${m + n}`, ok: (w) => w[0]! + w[1]! === m + n, assume: 'ds-carry-over' },
      { d: 1, text: m > n ? 'm > n' : 'n > m', ok: (w) => w[0]! > w[1]! === m > n && w[0] !== w[1], how: 'the combined average is closer to the average of the larger group.', miss: 'ds-missed-sufficient' },
      { d: 2, text: `The ratio of m to n is ${m / g} to ${n / g}.`, ok: (w) => w[0]! * n === w[1]! * m, how: 'the weights of the two groups are known, which is enough for a combined average.', miss: 'ds-ratio-enough', assume: 'ds-ratio-as-amount' },
      { d: 2, text: `m = ${m}`, ok: (w) => w[0] === m, assume: 'ds-carry-over' },
      { d: 2, text: m > n ? `m − n = ${m - n}` : `n − m = ${n - m}`, ok: (w) => w[0]! - w[1]! === m - n, how: 'it shows which group is larger, and the combined average is closer to the average of that group.', assume: 'ds-carry-over' },
      { d: 3, text: `The sum of the scores of all the ${unit} in the two groups is ${(p * m + q * n).toLocaleString('en-US')}.`, ok: (w) => p * w[0]! + q * w[1]! === p * m + q * n, how: 'only one pair of positive integers gives this sum, or every pair gives the same answer.', miss: 'ds-integers' },
      Number.isInteger(val) && { d: 3, text: `The combined average would be ${val} if both groups were twice as large, with the same average in each group.`, ok: (w) => w[0]! * n === w[1]! * m, how: 'doubling both groups does not change the combined average, so the ratio of m to n is known.', miss: 'ds-ratio-enough', assume: 'ds-ratio-as-amount' },
      { d: 4, text: `If ${k} more ${unit} joined ${A}, the ratio of the number in ${A} to the number in ${B} would be ${(m + k) / g2} to ${n / g2}.`, ok: (w) => (w[0]! + k) * n === (m + k) * w[1]!, assume: 'ds-ratio-as-amount' },
      (m - n) % 2 === 0 && { d: 4, text: `If ${Math.abs(m - n) / 2} ${unit} moved from ${m > n ? A : B} to ${m > n ? B : A}, the two groups would have the same number of ${unit}.`, ok: (w) => w[0]! - w[1]! === m - n, how: 'it shows which group is larger, and the combined average is closer to the average of that group.', assume: 'ds-carry-over' },
    ],
  };
}

function digits(r: Rng): Setup | null {
  const t = r.int(1, 9);
  const u = r.int(1, 9);
  if (t === u) return null;
  const n = 10 * t + u;
  const g = gcd(t, u);
  const coef = (k: number) => (k === 1 ? '' : String(k));
  const divs = [3, 4, 6, 7, 8, 9, 11, 12, 13].filter((d) => n % d === 0);
  const dv = divs.length ? r.pick(divs) : 0;
  const ask = r.pick([3, 4, 6, 9]);
  const lo = 10 * r.int(1, t);
  const floor = lo + (n > lo + 5 ? 5 : 0);
  const rev = 10 * u + t;
  const N = (w: World) => 10 * w[0]! + w[1]!;
  const sq = Number.isInteger(Math.sqrt(n));
  const prime = (v: number) => {
    for (let d = 2; d * d <= v; d++) if (v % d === 0) return false;
    return v > 1;
  };
  const place = r.pick(['A locker code', 'A gate number', 'A seat number', 'A badge number']);
  return {
    context: 'Digits',
    stem: `${place} is the two-digit integer N, with tens digit t and units digit u, both nonzero.`,
    truth: [t, u],
    worlds: memo('digits', () => grid(1, 9, 1, 9)),
    show: (w) => `N = ${N(w)}`,
    asks: [
      { lv: 2, text: 'What is the value of N?', of: N },
      { lv: 2, text: 'Is t greater than u?', of: (w) => w[0]! > w[1]!, direct: /digits were reversed/ },
      { lv: 3, text: `Is N divisible by ${ask}?`, of: (w) => N(w) % ask === 0 },
      { lv: 2, text: 'Is N even?', of: (w) => w[1]! % 2 === 0 },
    ],
    facts: [
      { d: 1, text: `t + u = ${t + u}`, ok: (w) => w[0]! + w[1]! === t + u, how: 'divisibility by 3 or 9 depends only on the sum of the digits.', miss: 'ds-missed-sufficient' },
      { d: 1, text: t > u ? `t − u = ${t - u}` : `u − t = ${u - t}`, ok: (w) => w[0]! - w[1]! === t - u, how: 'it shows which digit is greater.' },
      { d: 2, text: `N is greater than ${floor}.`, ok: (w) => N(w) > floor },
      dv > 0 && { d: 2, text: `N is divisible by ${dv}.`, ok: (w) => N(w) % dv === 0, how: 'every possible value of N gives the same answer.' },
      { d: 2, text: `tu = ${t * u}`, ok: (w) => w[0]! * w[1]! === t * u, how: 'every pair of digits with this product gives the same answer.', miss: 'ds-integers' },
      { d: 3, text: `If the digits were reversed, the new integer would be ${Math.abs(rev - n)} ${rev > n ? 'greater' : 'less'} than N.`, ok: (w) => w[1]! - w[0]! === u - t, how: `the change is 9 times the difference between the digits, so that difference is ${Math.abs(t - u)}.`, miss: 'ds-missed-sufficient' },
      sq && { d: 3, text: 'N is the square of an integer.', ok: (w) => Number.isInteger(Math.sqrt(N(w))) },
      prime(n) && { d: 3, text: 'N is a prime number.', ok: (w) => prime(N(w)), how: 'a two-digit prime number has no divisor other than 1 and itself.' },
      { d: 4, text: `The sum of N and the integer obtained by reversing its digits is ${n + rev}.`, ok: (w) => w[0]! + w[1]! === t + u, how: `the sum is 11(t + u), so t + u = ${t + u}.`, miss: 'ds-missed-sufficient' },
      { d: 4, text: `${coef(t / g)}u = ${coef(u / g)}t`, ok: (w) => t * w[1]! === u * w[0]!, how: `t and u are in the ratio ${t / g} to ${u / g}, and both are single digits.`, miss: 'ds-integers', assume: 'ds-ratio-as-amount' },
    ],
  };
}

/** Familles et niveaux où elles servent (au moins 5 par niveau). */
export const DS_FAMILIES: Record<string, { make: (r: Rng) => Setup | null; levels: [number, number] }> = {
  prices: { make: prices, levels: [1, 5] },
  percent: { make: percentChange, levels: [1, 5] },
  ratio: { make: ratio, levels: [1, 5] },
  averages: { make: averages, levels: [1, 5] },
  threshold: { make: threshold, levels: [1, 3] },
  divisibility: { make: divisibility, levels: [2, 5] },
  signs: { make: signs, levels: [2, 5] },
  travel: { make: travel, levels: [2, 5] },
  overlap: { make: overlap, levels: [2, 5] },
  digits: { make: digits, levels: [2, 5] },
  lists: { make: lists, levels: [3, 5] },
  weighted: { make: weighted, levels: [3, 5] },
};

/** Difficulté d'une paire d'énoncés : d1 et d2 sont leurs nombres d'étapes. */
const pairFits = (level: number, d1: number, d2: number): boolean => {
  const hi = Math.max(d1, d2);
  const lo = Math.min(d1, d2);
  if (level === 1) return lo === 1 && hi <= 2;
  if (level === 2) return hi === 2 || (hi === 3 && lo === 1);
  if (level === 3) return hi === 3;
  if (level === 4) return hi >= 3 && lo >= 2;
  return hi >= 3 && lo >= 3 - (hi === 4 ? 1 : 0);
};

// ---------------------------------------------------------------------------
// Assemblage
// ---------------------------------------------------------------------------

type Verdict = { suff: boolean; value: number | boolean; pair: [World, World] | null };

/** Un énoncé suffit si tous les mondes autorisés donnent la même réponse ; sinon, deux mondes le prouvent. */
function judge(worlds: World[], of: Ask['of'], truth: World): Verdict {
  const v0 = of(truth);
  // Contre-exemple le plus proche du monde vrai : plus parlant dans l'explication.
  let best: World | null = null;
  let bestGap = Infinity;
  for (const w of worlds) {
    if (of(w) === v0) continue;
    const gap = w.reduce((t, v, i) => t + Math.abs(v - truth[i]!), 0);
    if (gap < bestGap) [best, bestGap] = [w, gap];
  }
  return best ? { suff: false, value: v0, pair: [truth, best] } : { suff: true, value: v0, pair: null };
}

const letterOf = (s1: boolean, s2: boolean, both: boolean) => (s1 && s2 ? 3 : s1 ? 0 : s2 ? 1 : both ? 2 : 4);

/** Poids de tirage par niveau : certaines réponses échouent plus souvent (D surtout), on vise 20 % chacune. */
const LETTER_WEIGHTS = [
  [1.2, 1.2, 0.5, 6, 0.7],
  [1.3, 1.2, 0.6, 4, 0.6],
  [1, 1.1, 0.75, 2.6, 0.65],
  [1, 1, 0.8, 1.8, 0.8],
  [0.9, 0.9, 0.8, 1.9, 1.1],
];
function pickLetter(level: number, u: number): number {
  const w = LETTER_WEIGHTS[level - 1]!;
  let x = u * w.reduce((a, b) => a + b, 0);
  for (let k = 0; k < 4; k++) if ((x -= w[k]!) < 0) return k;
  return 4;
}

/** Une seule tentative : null si une contrainte échoue. */
export function generateDSOnce(level: number, seed: number, independent = true): DSQuestion | null {
  const r = rng(seed);
  const family = r.pick(Object.keys(DS_FAMILIES).filter((k) => DS_FAMILIES[k]!.levels[0] <= level && level <= DS_FAMILIES[k]!.levels[1]));
  // Au niveau 1, cette famille réussit plus souvent que les autres : on l'éclaircit.
  if (level === 1 && family === 'threshold' && r.chance(0.6)) return null;
  const wanted = pickLetter(level, r.next());
  const s = DS_FAMILIES[family]!.make(r);
  if (!s) return null;
  const facts = s.facts.filter((f): f is Fact => !!f);
  if (facts.some((f) => !f.ok(s.truth))) return null;
  const ask = r.pick(s.asks.filter((a) => a.lv <= level && (level < 4 || s.asks.length < 4 || a.lv >= 2)));
  const usable = facts.filter((f) => !ask.direct?.test(f.text));
  const all = s.worlds();
  const kept = new Map<Fact, World[]>();
  const worldsOf = (f: Fact) => {
    let v = kept.get(f);
    if (!v) kept.set(f, (v = all.filter(f.ok)));
    return v;
  };
  const pairs: Array<[Fact, Fact]> = [];
  for (const a of usable) for (const b of usable) if (a.text !== b.text && pairFits(level, a.d, b.d)) pairs.push([a, b]);
  for (const [f1, f2] of r.shuffle(pairs).slice(0, 24)) {
    const v1 = judge(worldsOf(f1), ask.of, s.truth);
    const v2 = judge(worldsOf(f2), ask.of, s.truth);
    // Réponse voulue : on évite les intersections inutiles.
    if (wanted === 3 ? !(v1.suff && v2.suff) : wanted === 0 ? !v1.suff || v2.suff : wanted === 1 ? v1.suff || !v2.suff : v1.suff || v2.suff) continue;
    const inter = worldsOf(f1).filter(f2.ok);
    const both = judge(inter, ask.of, s.truth);
    const answer = letterOf(v1.suff, v2.suff, both.suff);
    if (answer !== wanted) continue;
    const same = worldsOf(f1).length === inter.length && worldsOf(f2).length === inter.length;
    // Deux énoncés équivalents : utile (« la même information deux fois »), dès le niveau 3 ; réponse D (deux formes du même fait) aux niveaux 1 et 2 seulement.
    if (same && (answer === 4 ? level < 3 : answer !== 3 || level > 2)) continue;
    const yesNo = typeof v1.value === 'boolean';
    const ans = (w: World) => {
      const v = ask.of(w);
      return typeof v === 'boolean' ? (v ? 'yes' : 'no') : ask.fmt ? ask.fmt(v) : v.toLocaleString('en-US');
    };
    const say = (n: string, v: Verdict, f: Fact | null) =>
      v.suff
        ? `${n}: ${f?.how ? cap(f.how) : 'Every case that is allowed gives the same answer.'} The answer is always ${ans(s.truth)}. Sufficient.`
        : `${n}: It allows ${s.show(v.pair![0])} (answer: ${ans(v.pair![0])}) and also ${s.show(v.pair![1])} (answer: ${ans(v.pair![1])}). Not sufficient.`;
    const explanation = [
      say('Statement (1)', v1, f1),
      say('Statement (2)', v2, f2),
      ...(v1.suff || v2.suff ? [] : [both.suff ? `Together: Only one answer remains: ${ans(s.truth)}. Sufficient.` : say('Together', both, null)]),
    ];
    const missOf = (f: Fact): NamedError => (yesNo && v1.value === false ? 'ds-no-is-sufficient' : (f.miss ?? 'ds-missed-sufficient'));
    const assumeOf = (f: Fact): NamedError => f.assume ?? 'ds-two-cases';
    const errors = [0, 1, 2, 3, 4].map((k): NamedError | null => {
      if (k === answer) return null;
      const [c1, c2] = [k === 0 || k === 3, k === 1 || k === 3];
      // L'énoncé mal jugé donne l'erreur ; en priorité, un énoncé cru suffisant à tort.
      if (c1 && !v1.suff) return assumeOf(f1);
      if (c2 && !v2.suff) return assumeOf(f2);
      if (k === 2 && (v1.suff || v2.suff)) return 'ds-one-was-enough';
      if (!c1 && v1.suff) return missOf(f1);
      if (!c2 && v2.suff) return missOf(f2);
      if (answer === 2) return 'ds-not-combined';
      return same ? 'ds-redundant' : 'ds-together-assumed';
    });
    const q: DSQuestion = { kind: 'DS', id: `gen:ds:${DS_VERSION}:${level}:${seed}`, level, seed, context: s.context, family, stem: `${s.stem} ${ask.text}`, statements: [f1.text, f2.text], options: DS_OPTIONS, answer, errors, explanation };
    if (independent && !checkDS(q).ok) return null;
    return q;
  }
  return null;
}

const cap = (t: string) => (/^[a-z]\w/.test(t) ? t[0]!.toUpperCase() + t.slice(1) : t);

/** Question valide à partir d'une graine (essais dérivés si une contrainte échoue). */
export function generateDS(level: number, seed: number, maxTries = 200, version: number = DS_VERSION, independent = true): { q: DSQuestion; tries: number } | null {
  for (let k = 0; k < maxTries; k++) {
    if (!DS_SUPPORTED_VERSIONS.includes(version)) return null;
    const q = generateDSOnce(level, derive(seed, k), independent);
    if (q) return { q, tries: k + 1 };
  }
  return null;
}
