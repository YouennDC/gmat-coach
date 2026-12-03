// Entraîneur de calcul (V2.1e) : les 9 modules de entraineur-gmat.html, repris à l'identique dans leurs
// mécaniques, traduits en anglais (énoncés, explications, notation 37.5), avec une graine enregistrée.
//
// Chaque question porte une « spec » (les données de l'énoncé, sous forme structurée). Le résolveur
// indépendant (drill-check.ts) recalcule la réponse depuis la spec par une autre méthode (force brute,
// entiers exacts) ; une question n'est montrée que si les deux concordent. Les nombres de la spec
// marqués « inputs » doivent figurer dans le texte affiché (contrôle d'aller-retour, tests).
//
// Corrections par rapport à l'original (décisions du 3/12) :
//  - « x % of N » : pourcentage affiché exactement (33⅓ %, 16⅔ % …) ; les autres fractions dont le
//    pourcentage ne tombe pas juste ne servent plus à ces questions ;
//  - liste d'anagrammes : mots neutres (aucun nom d'école dans le dépôt public) ;
//  - € → $.

import { checkDrill } from './drill-check.ts';
import { enrichedExplanation } from './drill-explain.ts';
import { derive, rng, type Rng } from './rng.ts';

export const DRILL_VERSION = 1;

export type DrillModule = 'calc' | 'frac' | 'pct' | 'num' | 'exp' | 'alg' | 'stat' | 'comb' | 'rate';
export const DRILL_MODULES: DrillModule[] = ['calc', 'frac', 'pct', 'num', 'exp', 'alg', 'stat', 'comb', 'rate'];
export const DRILL_LABEL: Record<DrillModule, string> = {
  calc: 'Calcul mental',
  frac: 'Fractions ↔ %',
  pct: 'Pourcentages et finance',
  num: 'Propriétés des nombres',
  exp: 'Exposants et racines',
  alg: 'Algèbre',
  stat: 'Statistiques',
  comb: 'Combinatoire et probabilités',
  rate: 'Taux, travail, mélanges',
};

/** Données de l'énoncé, recalculées par le résolveur indépendant. */
export type DrillSpec =
  | { op: 'mult'; a: number; b: number }
  | { op: 'square'; n: number }
  | { op: 'divide'; dividend: number; divisor: number }
  | { op: 'times'; x: number; k: 25 | 125 }
  | { op: 'frac-to-pct'; n: number; d: number }
  | { op: 'pct-of'; n: number; d: number; N: number }
  | { op: 'pct-to-frac'; n: number; d: number }
  | { op: 'dec-to-frac'; n: number; d: number }
  | { op: 'successive'; changes: number[] }
  | { op: 'reverse'; p: number; V: number }
  | { op: 'change'; A: number; B: number }
  | { op: 'pct-pct'; p: number; q: number; N: number }
  | { op: 'compound'; P: number; r: number; n: number }
  | { op: 'margin'; m: number; d: number }
  | { op: 'remainder'; N: number; k: number }
  | { op: 'units-digit'; a: number; n: number }
  | { op: 'divisors'; N: number }
  | { op: 'gcd'; x: number; y: number }
  | { op: 'lcm'; x: number; y: number }
  | { op: 'zeros'; n: number }
  | { op: 'pow-rem'; a: number; n: number; k: number }
  | { op: 'same-base'; base: 2 | 3; terms: Array<{ b: number; e: number; sign: 1 | -1 }> }
  | { op: 'simplify-root'; N: number; m: number }
  | { op: 'exp-eq'; base: number; shift: number; pw: number; c: number }
  | { op: 'frac-exp'; b: [number, number]; e: [number, number] }
  | { op: 'linear'; a: number; b: number; c: number; d: number }
  | { op: 'sys-sum'; S: number; D: number }
  | { op: 'sys'; a1: number; b1: number; c1: number; a2: number; b2: number; c2: number; ask: 'x' | 'y' | 's' }
  | { op: 'quad'; b: number; c: number; ask: 's' | 'p' | 'max' }
  | { op: 'abs'; a: number; b: number; strict: boolean }
  | { op: 'compose'; p: number; q: number; r: number; k: number }
  | { op: 'mean'; values: number[] }
  | { op: 'median'; values: number[] }
  | { op: 'target-mean'; n: number; A: number; T: number }
  | { op: 'weighted'; n1: number; a1: number; n2: number; a2: number }
  | { op: 'ncr'; n: number; k: number }
  | { op: 'npr'; n: number; k: number }
  | { op: 'anagrams'; word: string }
  | { op: 'committee'; m: number; w: number; a: number; b: number }
  | { op: 'urn'; r: number; b: number }
  | { op: 'dice'; s: number }
  | { op: 'coin'; n: number }
  | { op: 'work'; a: number; b: number }
  | { op: 'avg-speed'; v1: number; v2: number }
  | { op: 'mixture'; x: number; p: number; y: number; q: number }
  | { op: 'minutes'; v: number; d: number }
  | { op: 'catch-up'; va: number; t0: number; vb: number };

export interface DrillQuestion {
  kind: 'DRILL';
  id: string;
  module: DrillModule;
  level: number;
  seed: number;
  /** Sous-type (anglais), ex. « Multiplication ». */
  sub: string;
  /** Énoncé ; « ^{…} » marque un exposant. */
  text: string;
  /** Indication de format (« fraction or decimal », « to the nearest hundredth »). */
  hint?: string;
  answer: number;
  /** Écart toléré (0 : valeur exacte). */
  tol: number;
  /** Réponse affichée (fraction le cas échéant). */
  display: string;
  explanation: string;
  /** Cible en secondes (celle de l'original). */
  target: number;
  long: boolean;
  spec: DrillSpec;
  /** Nombres de l'énoncé qui doivent figurer dans le texte (contrôle d'aller-retour). */
  inputs: number[];
}

// ---------------------------------------------------------------------------
// Outils (notation anglaise : 1,234.5 ; signe moins « − »)
// ---------------------------------------------------------------------------

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;
const fact = (n: number): number => (n <= 1 ? 1 : n * fact(n - 1));
const C = (n: number, k: number) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
};
const P = (n: number, k: number) => {
  let r = 1;
  for (let i = 0; i < k; i++) r *= n - i;
  return r;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
export function fmt(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  const v = Math.round(x * 10000) / 10000;
  const s = Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 4 });
  return (v < 0 ? '−' : '') + s;
}
const frac = (n: number, d: number) => {
  const g = gcd(n, d);
  let a = n / g;
  let b = d / g;
  if (b < 0) {
    a = -a;
    b = -b;
  }
  return b === 1 ? fmt(a) : `${a}/${b}`;
};
const sup = (b: string | number, e: string | number) => `${b}^{${e}}`;
const sg = (x: number) => (x < 0 ? `− ${fmt(-x)}` : `+ ${fmt(x)}`);
const pc = (x: number) => `${fmt(x)}%`;

/** Le pourcentage n/d × 100 s'écrit-il exactement en décimal ? */
const terminating = (d: number) => {
  let x = d;
  while (x % 2 === 0) x /= 2;
  while (x % 5 === 0) x /= 5;
  return x === 1;
};
const THIRDS: Record<string, string> = { '1/3': '33⅓', '2/3': '66⅔', '1/6': '16⅔', '5/6': '83⅓' };
/** Pourcentage exact (décimal fini, ou tiers et sixièmes), sinon null. */
function exactPct(n: number, d: number): string | null {
  if (terminating(d)) return pc((n / d) * 100);
  const g = gcd(n, d);
  const t = THIRDS[`${n / g}/${d / g}`];
  return t ? `${t}%` : null;
}

type Make = (r: Rng, L: number) => Omit<DrillQuestion, 'kind' | 'id' | 'module' | 'level' | 'seed'>;
const tgt = (L: number, list: number[]) => list[L - 1]!;

// ---------------------------------------------------------------------------
// Modules
// ---------------------------------------------------------------------------

const calc: Make = (r, L) => {
  const k = r.pick(['mult', 'mult', 'sq', 'div', 'trick'] as const);
  if (k === 'mult') {
    const [a, b] =
      L === 1 ? [r.int(12, 49), r.int(3, 9)] : L === 2 ? [r.int(12, 29), r.int(11, 19)] : L === 3 ? [r.int(21, 69), r.int(13, 39)] : L === 4 ? [r.int(41, 99), r.int(21, 99)] : [r.int(101, 399), r.int(12, 49)];
    const t = Math.floor(b / 10) * 10;
    const u = b % 10;
    const explanation = t && u ? `${a} × ${t} = ${fmt(a * t)}\n${a} × ${u} = ${fmt(a * u)}\nTotal = ${fmt(a * b)}` : `${a} × ${b} = ${fmt(a * b)}`;
    return { text: `${a} × ${b}`, answer: a * b, tol: 0, display: fmt(a * b), explanation, target: tgt(L, [8, 15, 20, 25, 35]), long: false, sub: 'Multiplication', spec: { op: 'mult', a, b }, inputs: [a, b] };
  }
  if (k === 'sq') {
    const n = r.int(11, tgt(L, [15, 20, 25, 35, 49]));
    const m = Math.round(n / 10) * 10;
    const d = n - m;
    return {
      text: sup(n, 2),
      answer: n * n,
      tol: 0,
      display: fmt(n * n),
      explanation: `${n}² = (${m} ${sg(d)})² = ${fmt(m * m)} ${sg(2 * m * d)} ${sg(d * d)} = ${fmt(n * n)}`,
      target: tgt(L, [6, 8, 10, 12, 15]),
      long: false,
      sub: 'Squares',
      spec: { op: 'square', n },
      inputs: [n],
    };
  }
  if (k === 'div') {
    const d = r.int(3, 4 + 2 * L);
    const q = r.int(12, 15 * L + 10);
    return { text: `${fmt(d * q)} ÷ ${d}`, answer: q, tol: 0, display: fmt(q), explanation: `${d} × ${q} = ${fmt(d * q)} → ${q}`, target: tgt(L, [8, 10, 12, 15, 18]), long: false, sub: 'Division', spec: { op: 'divide', dividend: d * q, divisor: d }, inputs: [d * q, d] };
  }
  const x = r.int(12, 20 * L + 20);
  if (L >= 3 && r.chance(0.5)) {
    return { text: `${x} × 125`, answer: x * 125, tol: 0, display: fmt(x * 125), explanation: `× 125 = × 1,000 ÷ 8\n${fmt(x * 1000)} ÷ 8 = ${fmt(x * 125)}`, target: 12, long: false, sub: 'Shortcut × 125', spec: { op: 'times', x, k: 125 }, inputs: [x] };
  }
  return { text: `${x} × 25`, answer: x * 25, tol: 0, display: fmt(x * 25), explanation: `× 25 = × 100 ÷ 4\n${fmt(x * 100)} ÷ 4 = ${fmt(x * 25)}`, target: 8, long: false, sub: 'Shortcut × 25', spec: { op: 'times', x, k: 25 }, inputs: [x] };
};

const FR: Array<[number, number]> = [
  [1, 2], [1, 4], [3, 4], [1, 5], [2, 5], [1, 3], [2, 3], [1, 8], [3, 8], [5, 8], [7, 8], [1, 6], [5, 6], [3, 5], [4, 5],
  [1, 9], [2, 9], [1, 12], [5, 12], [7, 12], [1, 16], [3, 16], [1, 20], [3, 20], [1, 25], [7, 40], [9, 40], [1, 7], [2, 7], [1, 11],
];

const fracMod: Make = (r, L) => {
  const pool = FR.slice(0, tgt(L, [11, 17, 23, 27, 30]));
  const [n, d] = r.pick(pool);
  const pct = (n / d) * 100;
  const term = terminating(d);
  const exact = exactPct(n, d);
  const k = r.pick(['tp', 'tp', 'of', 'of', 'pf', term ? 'dec' : 'tp'] as const);
  const unit = `1/${d} = ${pc(r2(100 / d))}`;
  if (k === 'tp' || ((k === 'of' || k === 'pf') && !exact)) {
    return {
      text: `${n}/${d} = ? %`,
      hint: term ? undefined : 'to the nearest hundredth',
      answer: pct,
      tol: term ? 0 : 0.011,
      display: pc(r2(pct)),
      explanation: `${unit}\n${n}/${d} = ${n} × ${pc(r2(100 / d))} ≈ ${pc(r2(pct))}`,
      target: tgt(L, [6, 7, 8, 10, 12]),
      long: false,
      sub: 'Fraction → %',
      spec: { op: 'frac-to-pct', n, d },
      inputs: [n, d],
    };
  }
  if (k === 'of') {
    const N = d * r.int(2, 8 + 3 * L);
    return {
      text: `${exact} of ${fmt(N)}`,
      answer: (N * n) / d,
      tol: 0,
      display: fmt((N * n) / d),
      explanation: `${exact} = ${n}/${d}\n${fmt(N)} ÷ ${d} × ${n} = ${fmt((N * n) / d)}`,
      target: tgt(L, [10, 12, 14, 16, 18]),
      long: false,
      sub: 'Percent of a number',
      spec: { op: 'pct-of', n, d, N },
      inputs: [N],
    };
  }
  if (k === 'pf') {
    return { text: `${exact} = ? / ${d}`, answer: n, tol: 0, display: String(n), explanation: `${exact} = ${n}/${d}`, target: 8, long: false, sub: '% → fraction', spec: { op: 'pct-to-frac', n, d }, inputs: [d] };
  }
  return { text: `${fmt(n / d)} = ? / ${d}`, answer: n, tol: 0, display: String(n), explanation: `${fmt(n / d)} × ${d} = ${n}`, target: 8, long: false, sub: 'Decimal → fraction', spec: { op: 'dec-to-frac', n, d }, inputs: [d] };
};

const pctMod: Make = (r, L) => {
  const k = r.pick(L >= 3 ? (['succ', 'rev', 'chg', 'pp', 'comp', 'marge'] as const) : (['succ', 'rev', 'chg', 'pp'] as const));
  if (k === 'succ') {
    const nb = L >= 4 ? 3 : 2;
    const ch: number[] = [];
    for (let i = 0; i < nb; i++) ch.push(r.pick([5, 10, 15, 20, 25, 30, 40, 50]) * (r.chance(0.45) ? -1 : 1));
    const m = ch.reduce((p, c) => p * (1 + c / 100), 1);
    const res = (m - 1) * 100;
    return {
      text: `Successive changes: ${ch.map((c) => (c > 0 ? '+' : '−') + Math.abs(c) + '%').join(', then ')}. Overall percent change?`,
      hint: 'to the nearest hundredth',
      answer: res,
      tol: 0.011,
      display: pc(r2(res)),
      explanation: `Multiplier = ${ch.map((c) => fmt(1 + c / 100)).join(' × ')} = ${fmt(m)}\nChange = ${pc(r2(res))}`,
      target: tgt(L, [25, 30, 35, 45, 50]),
      long: true,
      sub: 'Successive changes',
      spec: { op: 'successive', changes: ch },
      inputs: ch.map(Math.abs),
    };
  }
  if (k === 'rev') {
    const p = r.pick([10, 20, 25, 40, 50, 60, 75, -20, -25, -40, -10]);
    const O = 20 * r.int(2, 5 * L + 5);
    const V = (O * (100 + p)) / 100;
    return {
      text: `After a ${Math.abs(p)}% ${p > 0 ? 'increase' : 'decrease'}, a price is ${fmt(V)}. Original price?`,
      answer: O,
      tol: 0,
      display: fmt(O),
      explanation: `Original × ${fmt(1 + p / 100)} = ${fmt(V)}\nOriginal = ${fmt(V)} ÷ ${fmt(1 + p / 100)} = ${fmt(O)}\nTrap: do not take ${Math.abs(p)}% of ${fmt(V)}.`,
      target: tgt(L, [25, 25, 30, 30, 35]),
      long: true,
      sub: 'Reverse percentage',
      spec: { op: 'reverse', p, V },
      inputs: [Math.abs(p), V],
    };
  }
  if (k === 'chg') {
    const p = r.pick([5, 10, 12, 15, 20, 25, 30, 40, 50, 60, 75, -10, -15, -20, -25, -30, -40, -50]);
    const A = 20 * r.int(2, 10 * L);
    const B = (A * (100 + p)) / 100;
    return {
      text: `A value goes from ${fmt(A)} to ${fmt(B)}. Percent change?`,
      answer: p,
      tol: 0,
      display: pc(p),
      explanation: `(${fmt(B)} − ${fmt(A)}) ÷ ${fmt(A)} = ${fmt(B - A)} ÷ ${fmt(A)} = ${pc(p)}`,
      target: tgt(L, [15, 18, 20, 22, 25]),
      long: true,
      sub: 'Percent change',
      spec: { op: 'change', A, B },
      inputs: [A, B],
    };
  }
  if (k === 'pp') {
    const p = r.pick([10, 20, 25, 40, 50, 75]);
    const q = r.pick([10, 20, 25, 40, 50, 75]);
    const N = 400 * r.int(1, 8 + L * 3);
    return {
      text: `${p}% of ${q}% of ${fmt(N)}`,
      answer: (p * q * N) / 10000,
      tol: 0,
      display: fmt((p * q * N) / 10000),
      explanation: `${fmt(p / 100)} × ${fmt(q / 100)} = ${fmt((p * q) / 10000)}\n${fmt((p * q) / 10000)} × ${fmt(N)} = ${fmt((p * q * N) / 10000)}`,
      target: tgt(L, [15, 15, 18, 20, 20]),
      long: false,
      sub: 'Percent of a percent',
      spec: { op: 'pct-pct', p, q, N },
      inputs: [p, q, N],
    };
  }
  if (k === 'comp') {
    const Pp = 1000 * r.int(1, 9);
    const rr = r.pick([5, 10, 20]);
    const n = L >= 4 ? 3 : 2;
    const F = Pp * Math.pow(1 + rr / 100, n);
    return {
      text: `$${fmt(Pp)} is invested at ${rr}% interest compounded annually for ${n} years. Final value?`,
      hint: 'to the nearest hundredth',
      answer: F,
      tol: 0.011,
      display: `$${fmt(r2(F))}`,
      explanation: `${fmt(Pp)} × ${fmt(1 + rr / 100)}^${n} = ${fmt(Pp)} × ${fmt(Math.pow(1 + rr / 100, n))} = ${fmt(r2(F))}`,
      target: tgt(L, [30, 30, 35, 40, 45]),
      long: true,
      sub: 'Compound interest',
      spec: { op: 'compound', P: Pp, r: rr, n },
      inputs: [Pp, rr, n],
    };
  }
  const Cst = 100 * r.int(2, 9);
  const m = r.pick([20, 25, 40, 50, 60]);
  const d = r.pick([10, 20, 25, 30]);
  const coef = (1 + m / 100) * (1 - d / 100);
  const res = (coef - 1) * 100;
  return {
    text: `An item costs $${fmt(Cst)}. It is listed at ${m}% above cost, then sold at a ${d}% discount. Profit as a percent of cost?`,
    hint: 'to the nearest hundredth',
    answer: res,
    tol: 0.011,
    display: pc(r2(res)),
    explanation: `Multiplier = ${fmt(1 + m / 100)} × ${fmt(1 - d / 100)} = ${fmt(coef)}\nProfit = ${pc(r2(res))} of cost`,
    target: tgt(L, [35, 35, 40, 45, 50]),
    long: true,
    sub: 'Markup and discount',
    spec: { op: 'margin', m, d },
    inputs: [m, d],
  };
};

const numMod: Make = (r, L) => {
  const k = r.pick(L >= 3 ? (['rem', 'units', 'div', 'gl', 'zeros', 'powrem'] as const) : (['rem', 'units', 'div', 'gl', 'zeros'] as const));
  if (k === 'rem') {
    const kk = r.int(3, Math.min(15, 6 + 2 * L));
    const N = r.int(Math.pow(10, L), Math.pow(10, L + 1) - 1);
    return { text: `Remainder when ${fmt(N)} is divided by ${kk}`, answer: N % kk, tol: 0, display: String(N % kk), explanation: `${fmt(N)} = ${kk} × ${fmt(Math.floor(N / kk))} + ${N % kk}`, target: tgt(L, [12, 15, 20, 25, 30]), long: false, sub: 'Remainders', spec: { op: 'remainder', N, k: kk }, inputs: [N, kk] };
  }
  if (k === 'units') {
    const a = r.int(2, 9);
    const n = r.int(10, 20 * L + 30);
    const cyc: number[] = [];
    let x = a % 10;
    while (!cyc.includes(x)) {
      cyc.push(x);
      x = (x * a) % 10;
    }
    const start = cyc.indexOf(x);
    const len = cyc.length - start;
    const idx = n - 1 < start ? n - 1 : start + ((n - 1 - start) % len);
    return {
      text: `Units digit of ${sup(a, n)}`,
      answer: cyc[idx]!,
      tol: 0,
      display: String(cyc[idx]),
      explanation: `Units digits of ${a}ⁿ cycle: ${cyc.join(', ')} (length ${len})\n${n} → position ${((n - 1 - start) % len) + 1} in the cycle → ${cyc[idx]}`,
      target: tgt(L, [15, 15, 18, 20, 20]),
      long: false,
      sub: 'Units digit',
      spec: { op: 'units-digit', a, n },
      inputs: [a, n],
    };
  }
  if (k === 'div') {
    const pr = [2, 3, 5, 7];
    let N: number;
    let es: number[];
    do {
      es = pr.map(() => r.int(0, Math.min(L, 4)));
      N = pr.reduce((p, q, i) => p * Math.pow(q, es[i]!), 1);
    } while (N < 12 || N > tgt(L, [100, 500, 3000, 20000, 100000]));
    const cnt = es.reduce((p, e) => p * (e + 1), 1);
    const fac = pr.map((q, i) => (es[i] ? (es[i]! > 1 ? `${q}^${es[i]}` : String(q)) : null)).filter(Boolean).join(' × ');
    return {
      text: `Number of positive divisors of ${fmt(N)}`,
      answer: cnt,
      tol: 0,
      display: String(cnt),
      explanation:
        `${fmt(N)} = ${fac}\nNumber of divisors = product of (exponent + 1) = ${es.filter((e) => e).map((e) => `(${e}+1)`).join(' × ')} = ${cnt}` +
        (N <= 300 ? `\nList: ${Array.from({ length: N }, (_, i) => i + 1).filter((d) => N % d === 0).join(', ')}\nTrap: 1 and ${N} itself count; do not confuse with prime factors.` : ''),
      target: tgt(L, [20, 25, 30, 35, 40]),
      long: false,
      sub: 'Number of divisors',
      spec: { op: 'divisors', N },
      inputs: [N],
    };
  }
  if (k === 'gl') {
    const g = r.int(2, 4 + 2 * L);
    let m1: number;
    let m2: number;
    do {
      m1 = r.int(2, 6 + L * 2);
      m2 = r.int(2, 6 + L * 2);
    } while (m1 === m2 || gcd(m1, m2) !== 1);
    const x = g * m1;
    const y = g * m2;
    if (r.chance(0.5))
      return { text: `Greatest common divisor of ${x} and ${y}`, answer: g, tol: 0, display: String(g), explanation: `${x} = ${g} × ${m1}, ${y} = ${g} × ${m2}, and ${m1}, ${m2} share no factor → GCD = ${g}`, target: tgt(L, [12, 15, 18, 20, 22]), long: false, sub: 'GCD', spec: { op: 'gcd', x, y }, inputs: [x, y] };
    return { text: `Least common multiple of ${x} and ${y}`, answer: lcm(x, y), tol: 0, display: fmt(lcm(x, y)), explanation: `LCM = ${x} × ${y} ÷ GCD (${g}) = ${fmt(lcm(x, y))}`, target: tgt(L, [15, 18, 20, 25, 28]), long: false, sub: 'LCM', spec: { op: 'lcm', x, y }, inputs: [x, y] };
  }
  if (k === 'zeros') {
    const n = r.int(10, 20 + 30 * L);
    const z = Math.floor(n / 5) + Math.floor(n / 25) + Math.floor(n / 125);
    return {
      text: `Number of trailing zeros of ${n}!`,
      answer: z,
      tol: 0,
      display: String(z),
      explanation: `⌊${n}/5⌋ + ⌊${n}/25⌋${n >= 125 ? ` + ⌊${n}/125⌋` : ''} = ${Math.floor(n / 5)} + ${Math.floor(n / 25)}${n >= 125 ? ' + ' + Math.floor(n / 125) : ''} = ${z}`,
      target: tgt(L, [15, 18, 20, 22, 25]),
      long: false,
      sub: 'Trailing zeros of n!',
      spec: { op: 'zeros', n },
      inputs: [n],
    };
  }
  const a = r.int(2, 9);
  const kk = r.pick([3, 4, 5, 7, 9]);
  const n = r.int(10, 30 * L);
  const seq: number[] = [];
  let x = a % kk;
  for (let i = 0; i < 12; i++) {
    seq.push(x);
    x = (x * a) % kk;
  }
  let rr = 1;
  for (let i = 0; i < n; i++) rr = (rr * a) % kk;
  return {
    text: `Remainder when ${sup(a, n)} is divided by ${kk}`,
    answer: rr,
    tol: 0,
    display: String(rr),
    explanation: `Remainders of ${a}¹, ${a}², ${a}³… divided by ${kk}: ${seq.slice(0, 8).join(', ')}…\nFind the cycle, then apply it to the exponent ${n} → ${rr}`,
    target: tgt(L, [30, 30, 35, 40, 45]),
    long: false,
    sub: 'Remainder of a power',
    spec: { op: 'pow-rem', a, n, k: kk },
    inputs: [a, n, kk],
  };
};

const SPECIAL: Array<[[number, number], [number, number], number]> = [
  [[16, 1], [3, 4], 8], [[27, 1], [2, 3], 9], [[8, 1], [2, 3], 4], [[32, 1], [3, 5], 8], [[81, 1], [3, 4], 27], [[4, 1], [5, 2], 32],
  [[125, 1], [2, 3], 25], [[64, 1], [5, 6], 32], [[9, 1], [3, 2], 27], [[1, 4], [-1, 2], 2], [[1, 2], [-3, 1], 8], [[1, 3], [-2, 1], 9],
];
const ratio = ([n, d]: [number, number]) => (d === 1 ? String(n) : `(${n}/${d})`);
const expText = ([n, d]: [number, number]) => (d === 1 ? (n < 0 ? `−${-n}` : String(n)) : `${n < 0 ? '−' : ''}${Math.abs(n)}/${d}`);

const expMod: Make = (r, L) => {
  const k = r.pick(L >= 3 ? (['b2', 'b3', 'sq', 'eq', 'spec'] as const) : (['b2', 'b3', 'sq', 'eq'] as const));
  if (k === 'b2') {
    const a = r.int(1, 4 + L);
    const b = r.int(1, 2 + L);
    const c = r.int(0, 1 + L);
    const x = a + 2 * b - 3 * c;
    return {
      text: `(${sup(2, a)} × ${sup(4, b)}) ÷ ${sup(8, c)} = ${sup(2, '?')}`,
      answer: x,
      tol: 0,
      display: fmt(x),
      explanation: `4 = 2², 8 = 2³\n${a} + 2×${b} − 3×${c} = ${fmt(x)}`,
      target: tgt(L, [15, 18, 20, 22, 25]),
      long: false,
      sub: 'Same base (2)',
      spec: { op: 'same-base', base: 2, terms: [{ b: 2, e: a, sign: 1 }, { b: 4, e: b, sign: 1 }, { b: 8, e: c, sign: -1 }] },
      inputs: [a, b, c],
    };
  }
  if (k === 'b3') {
    const a = r.int(1, 2 + L);
    const b = r.int(1, 1 + L);
    const c = r.int(0, 2 + L);
    const x = 2 * a + 3 * b - c;
    return {
      text: `(${sup(9, a)} × ${sup(27, b)}) ÷ ${sup(3, c)} = ${sup(3, '?')}`,
      answer: x,
      tol: 0,
      display: fmt(x),
      explanation: `9 = 3², 27 = 3³\n2×${a} + 3×${b} − ${c} = ${fmt(x)}`,
      target: tgt(L, [15, 18, 20, 22, 25]),
      long: false,
      sub: 'Same base (3)',
      spec: { op: 'same-base', base: 3, terms: [{ b: 9, e: a, sign: 1 }, { b: 27, e: b, sign: 1 }, { b: 3, e: c, sign: -1 }] },
      inputs: [a, b, c],
    };
  }
  if (k === 'sq') {
    const m = r.pick([2, 3, 5, 6, 7, 10, 11]);
    const kk = r.int(2, 4 + 2 * L);
    const N = kk * kk * m;
    return { text: `√${N} = ? √${m}`, answer: kk, tol: 0, display: String(kk), explanation: `${N} = ${kk * kk} × ${m} → √${N} = ${kk}√${m}`, target: tgt(L, [12, 15, 18, 20, 22]), long: false, sub: 'Simplify a square root', spec: { op: 'simplify-root', N, m }, inputs: [N, m] };
  }
  if (k === 'eq') {
    const base = r.pick([2, 3]);
    const pw = base === 2 ? r.pick([4, 8, 16]) : r.pick([9, 27, 81]);
    const e = Math.round(Math.log(pw) / Math.log(base));
    const c = r.int(1, 3 + L);
    const b = r.int(-3, 4);
    const x = e * c - b;
    return {
      text: `${sup(base, `x ${b < 0 ? '−' : '+'} ${Math.abs(b)}`)} = ${sup(pw, c)}. x?`,
      answer: x,
      tol: 0,
      display: fmt(x),
      explanation: `${pw} = ${base}^${e} → x ${b < 0 ? '−' : '+'} ${Math.abs(b)} = ${e} × ${c} = ${e * c} → x = ${fmt(x)}`,
      target: tgt(L, [18, 20, 22, 25, 28]),
      long: false,
      sub: 'Exponential equation',
      spec: { op: 'exp-eq', base, shift: b, pw, c },
      inputs: [base, pw, c],
    };
  }
  const [b, e, v] = r.pick(SPECIAL);
  return {
    text: sup(ratio(b), expText(e)),
    answer: v,
    tol: 0,
    display: String(v),
    explanation: `a^(p/q) = (q-th root of a)^p; a negative exponent means the reciprocal\nResult: ${v}`,
    target: tgt(L, [20, 20, 22, 25, 25]),
    long: false,
    sub: 'Fractional and negative exponents',
    spec: { op: 'frac-exp', b, e },
    inputs: [],
  };
};

const algMod: Make = (r, L) => {
  const k = r.pick(L >= 2 ? (['lin', 'sys', 'quad', 'abs', 'fun'] as const) : (['lin', 'sys', 'quad', 'abs'] as const));
  if (k === 'lin') {
    const x = r.int(-9, 12);
    const a = r.int(2, 5 + L);
    let c: number;
    do c = r.int(-4, a + 3);
    while (c === a || c === 0);
    const b = r.int(-20, 20);
    const d = a * x + b - c * x;
    return {
      text: `${a}x ${sg(b)} = ${c === 1 ? '' : c === -1 ? '−' : fmt(c)}x ${sg(d)}. x?`,
      answer: x,
      tol: 0,
      display: fmt(x),
      explanation: `(${a} − (${fmt(c)}))x = ${fmt(d)} − (${fmt(b)})\n${fmt(a - c)}x = ${fmt(d - b)} → x = ${fmt(x)}`,
      target: tgt(L, [20, 22, 25, 28, 30]),
      long: false,
      sub: 'Linear equation',
      spec: { op: 'linear', a, b, c, d },
      inputs: [a],
    };
  }
  if (k === 'sys') {
    const x = r.int(-5, 12);
    const y = r.int(-5, 12);
    if (L <= 2) {
      const S = x + y;
      const D = x - y;
      return {
        text: `x + y = ${fmt(S)} and x − y = ${fmt(D)}. Value of x × y?`,
        answer: x * y,
        tol: 0,
        display: fmt(x * y),
        explanation: `x = (${fmt(S)} + ${fmt(D)}) ÷ 2 = ${fmt(x)}, y = ${fmt(y)}\nx × y = ${fmt(x * y)}`,
        target: tgt(L, [25, 25, 30, 30, 35]),
        long: false,
        sub: 'System',
        spec: { op: 'sys-sum', S, D },
        inputs: [],
      };
    }
    const a1 = r.int(1, 5);
    const b1 = r.int(1, 5);
    let a2: number;
    let b2: number;
    do {
      a2 = r.int(1, 5);
      b2 = r.int(-5, 5);
    } while (a1 * b2 - a2 * b1 === 0 || b2 === 0);
    const c1 = a1 * x + b1 * y;
    const c2 = a2 * x + b2 * y;
    const ask = r.pick(['x', 'y', 's'] as const);
    const t = (v: number) => (v === 1 ? '' : fmt(v));
    return {
      text: `${t(a1)}x + ${t(b1)}y = ${fmt(c1)} and ${t(a2)}x ${b2 < 0 ? '−' : '+'} ${t(Math.abs(b2))}y = ${fmt(c2)}. Value of ${ask === 's' ? 'x + y' : ask}?`,
      answer: ask === 'x' ? x : ask === 'y' ? y : x + y,
      tol: 0,
      display: fmt(ask === 'x' ? x : ask === 'y' ? y : x + y),
      explanation: `Elimination or substitution → x = ${fmt(x)}, y = ${fmt(y)}${ask === 's' ? `\nx + y = ${fmt(x + y)}` : ''}`,
      target: tgt(L, [45, 45, 50, 55, 60]),
      long: true,
      sub: 'System',
      spec: { op: 'sys', a1, b1, c1, a2, b2, c2, ask },
      inputs: [],
    };
  }
  if (k === 'quad') {
    let r1: number;
    let r2_: number;
    do {
      r1 = r.int(-9, 9);
      r2_ = r.int(-9, 9);
    } while (r1 === r2_);
    const b = -(r1 + r2_);
    const c = r1 * r2_;
    const ask = r.pick(['s', 'p', 'max'] as const);
    const bx = b === 0 ? '' : b === 1 ? '+ x' : b === -1 ? '− x' : `${sg(b)}x`;
    const qs = `x² ${bx} ${sg(c)} = 0`.replace(/\s+/g, ' ');
    return {
      text: `${qs}. ${ask === 's' ? 'Sum of the roots' : ask === 'p' ? 'Product of the roots' : 'Greater root'}?`,
      answer: ask === 's' ? r1 + r2_ : ask === 'p' ? r1 * r2_ : Math.max(r1, r2_),
      tol: 0,
      display: fmt(ask === 's' ? r1 + r2_ : ask === 'p' ? r1 * r2_ : Math.max(r1, r2_)),
      explanation: `Sum = −b/a = ${fmt(r1 + r2_)}, product = c/a = ${fmt(r1 * r2_)}\nRoots: ${fmt(Math.min(r1, r2_))} and ${fmt(Math.max(r1, r2_))}`,
      target: tgt(L, [20, 25, 30, 30, 35]),
      long: false,
      sub: 'Quadratic',
      spec: { op: 'quad', b, c, ask },
      inputs: [],
    };
  }
  if (k === 'abs') {
    const a = r.int(-5, 10);
    const b = r.int(2, 4 + 2 * L);
    const strict = r.chance(0.5);
    return {
      text: `Number of integers x such that |x ${a < 0 ? '+' : '−'} ${Math.abs(a)}| ${strict ? '<' : '≤'} ${b}`,
      answer: strict ? 2 * b - 1 : 2 * b + 1,
      tol: 0,
      display: String(strict ? 2 * b - 1 : 2 * b + 1),
      explanation: `${fmt(a - b)} ${strict ? '<' : '≤'} x ${strict ? '<' : '≤'} ${fmt(a + b)}\n${strict ? `Integers from ${fmt(a - b + 1)} to ${fmt(a + b - 1)} → 2×${b} − 1 = ${2 * b - 1}` : `Integers from ${fmt(a - b)} to ${fmt(a + b)} → 2×${b} + 1 = ${2 * b + 1}`}`,
      target: tgt(L, [20, 22, 25, 25, 28]),
      long: false,
      sub: 'Absolute value',
      spec: { op: 'abs', a, b, strict },
      inputs: [b],
    };
  }
  const p = r.int(2, 5);
  const qq = r.int(-6, 6);
  const rr = r.int(1, 9);
  const kk = r.int(-4, 5);
  const g = kk * kk - rr;
  const f = p * g + qq;
  return {
    text: `f(x) = ${p}x ${sg(qq)} and g(x) = x² − ${rr}. f(g(${fmt(kk)}))?`,
    answer: f,
    tol: 0,
    display: fmt(f),
    explanation: `g(${fmt(kk)}) = ${kk * kk} − ${rr} = ${fmt(g)}\nf(${fmt(g)}) = ${p} × ${fmt(g)} ${sg(qq)} = ${fmt(f)}`,
    target: tgt(L, [25, 25, 28, 30, 30]),
    long: false,
    sub: 'Composite functions',
    spec: { op: 'compose', p, q: qq, r: rr, k: kk },
    inputs: [p, rr],
  };
};

const statMod: Make = (r, L) => {
  const k = r.pick(['mean', 'med', 'add', 'wavg'] as const);
  if (k === 'mean') {
    const n = 4 + L;
    const v: number[] = [];
    for (let i = 0; i < n - 1; i++) v.push(r.int(1, 20 * L));
    const s = v.reduce((a, b) => a + b, 0);
    let last = r.int(1, 20 * L);
    while ((s + last) % n) last++;
    v.push(last);
    return { text: `Mean of: ${v.join('; ')}`, answer: (s + last) / n, tol: 0, display: fmt((s + last) / n), explanation: `Sum = ${s + last}, ÷ ${n} = ${fmt((s + last) / n)}`, target: tgt(L, [15, 18, 22, 25, 28]), long: true, sub: 'Mean', spec: { op: 'mean', values: v }, inputs: v };
  }
  if (k === 'med') {
    const n = 5 + L;
    const v: number[] = [];
    for (let i = 0; i < n; i++) v.push(r.int(1, 10 * L + 10));
    const s = [...v].sort((a, b) => a - b);
    const m = n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
    return {
      text: `Median of: ${v.join('; ')}`,
      answer: m,
      tol: 0,
      display: fmt(m),
      explanation: `Sorted: ${s.join('; ')}\n${n % 2 ? `Middle value (position ${(n + 1) / 2}) = ${m}` : `Mean of positions ${n / 2} and ${n / 2 + 1} = ${fmt(m)}`}`,
      target: tgt(L, [18, 20, 24, 28, 30]),
      long: true,
      sub: 'Median',
      spec: { op: 'median', values: v },
      inputs: v,
    };
  }
  if (k === 'add') {
    const n = r.int(4, 8 + 2 * L);
    const A = r.int(10, 16);
    const T = A + r.pick([-2, -1, 1, 2]);
    const x = T * (n + 1) - n * A;
    return {
      text: `The mean of ${n} values is ${A}. What value must be added to make the mean ${T}?`,
      answer: x,
      tol: 0,
      display: fmt(x),
      explanation: `Target total = ${T} × ${n + 1} = ${T * (n + 1)}\nCurrent total = ${A} × ${n} = ${A * n}\nValue to add = ${fmt(x)}`,
      target: tgt(L, [25, 25, 30, 30, 35]),
      long: true,
      sub: 'Target mean',
      spec: { op: 'target-mean', n, A, T },
      inputs: [n, A, T],
    };
  }
  const n1 = r.int(2, 10) * 5;
  const n2 = r.int(2, 10) * 5;
  const a1 = r.int(8, 15);
  const a2 = r.int(10, 18);
  const w = (n1 * a1 + n2 * a2) / (n1 + n2);
  return {
    text: `A group of ${n1} has a mean of ${a1}; a group of ${n2} has a mean of ${a2}. Overall mean?`,
    hint: 'to the nearest hundredth',
    answer: w,
    tol: 0.011,
    display: fmt(r2(w)),
    explanation: `(${n1}×${a1} + ${n2}×${a2}) ÷ ${n1 + n2} = ${n1 * a1 + n2 * a2} ÷ ${n1 + n2} ≈ ${fmt(r2(w))}`,
    target: tgt(L, [30, 30, 35, 35, 40]),
    long: true,
    sub: 'Weighted mean',
    spec: { op: 'weighted', n1, a1, n2, a2 },
    inputs: [n1, a1, n2, a2],
  };
};

/** Mots neutres (aucun nom d'école : dépôt public). Du plus court au plus long, avec lettres répétées. */
const WORDS = ['AUDIT', 'LEVEL', 'RADAR', 'BUDGET', 'MARGIN', 'ASSETS', 'BANANA', 'BALANCE', 'STATISTIC', 'ACCOUNTANT', 'REPORTING', 'COMMITTEE'];

const combMod: Make = (r, L) => {
  const k = r.pick(L >= 2 ? (['ncr', 'npr', 'word', 'com', 'prob'] as const) : (['ncr', 'npr', 'word', 'prob'] as const));
  if (k === 'ncr') {
    const n = r.int(5, 8 + 2 * L);
    const kk = r.int(2, Math.min(5, n - 2));
    return { text: `Number of ways to choose ${kk} people from ${n}`, answer: C(n, kk), tol: 0, display: fmt(C(n, kk)), explanation: `C(${n},${kk}) = ${n}! ÷ (${kk}! × ${n - kk}!) = ${fmt(C(n, kk))}`, target: tgt(L, [18, 20, 22, 25, 28]), long: true, sub: 'Combinations', spec: { op: 'ncr', n, k: kk }, inputs: [kk, n] };
  }
  if (k === 'npr') {
    const n = r.int(5, 7 + L);
    const kk = r.int(2, Math.min(4, n - 1));
    return {
      text: `${kk} different positions are to be filled from ${n} candidates. Number of assignments?`,
      answer: P(n, kk),
      tol: 0,
      display: fmt(P(n, kk)),
      explanation: `${Array.from({ length: kk }, (_, i) => n - i).join(' × ')} = ${fmt(P(n, kk))}`,
      target: tgt(L, [15, 18, 20, 22, 25]),
      long: true,
      sub: 'Permutations',
      spec: { op: 'npr', n, k: kk },
      inputs: [kk, n],
    };
  }
  if (k === 'word') {
    const w = r.pick(WORDS.slice(0, tgt(L, [5, 7, 9, 11, 12])));
    const cnt: Record<string, number> = {};
    for (const ch of w) cnt[ch] = (cnt[ch] ?? 0) + 1;
    const rep = Object.entries(cnt).filter(([, v]) => v > 1);
    const a = fact(w.length) / rep.reduce((p, [, v]) => p * fact(v), 1);
    return {
      text: `Number of distinct arrangements of the letters of ${w}`,
      answer: a,
      tol: 0,
      display: fmt(a),
      explanation: `${w.length}!${rep.length ? ' ÷ (' + rep.map(([c, v]) => `${v}! for ${c}`).join(' × ') + ')' : ''} = ${fmt(a)}`,
      target: tgt(L, [20, 22, 25, 28, 30]),
      long: false,
      sub: 'Arrangements of letters',
      spec: { op: 'anagrams', word: w },
      inputs: [],
    };
  }
  if (k === 'com') {
    const m = r.int(4, 6 + L);
    const w = r.int(4, 6 + L);
    const a = r.int(1, 3);
    const b = r.int(1, 3);
    return {
      text: `A committee of ${a} men and ${b} women is chosen from ${m} men and ${w} women. Number of committees?`,
      answer: C(m, a) * C(w, b),
      tol: 0,
      display: fmt(C(m, a) * C(w, b)),
      explanation: `C(${m},${a}) × C(${w},${b}) = ${C(m, a)} × ${C(w, b)} = ${fmt(C(m, a) * C(w, b))}`,
      target: tgt(L, [25, 28, 30, 32, 35]),
      long: true,
      sub: 'Committees',
      spec: { op: 'committee', m, w, a, b },
      inputs: [a, b, m, w],
    };
  }
  const t = r.pick(L >= 3 ? (['balls', 'dice', 'coin', 'balls'] as const) : (['balls', 'dice', 'coin'] as const));
  if (t === 'balls') {
    const rr = r.int(2, 4 + L);
    const b = r.int(2, 4 + L);
    const n = rr + b;
    const num = rr * (rr - 1);
    const den = n * (n - 1);
    return {
      text: `An urn holds ${rr} red balls and ${b} blue balls. Two are drawn without replacement. Probability that both are red?`,
      hint: 'fraction or decimal',
      answer: num / den,
      tol: 0.001,
      display: frac(num, den),
      explanation: `${rr}/${n} × ${rr - 1}/${n - 1} = ${num}/${den} = ${frac(num, den)}`,
      target: tgt(L, [30, 30, 35, 40, 40]),
      long: true,
      sub: 'Drawing without replacement',
      spec: { op: 'urn', r: rr, b },
      inputs: [rr, b],
    };
  }
  if (t === 'dice') {
    const s = r.int(3, 11);
    let w = 0;
    for (let i = 1; i <= 6; i++) for (let j = 1; j <= 6; j++) if (i + j === s) w++;
    return {
      text: `Two dice are rolled. Probability that the sum is ${s}?`,
      hint: 'fraction or decimal',
      answer: w / 36,
      tol: 0.001,
      display: frac(w, 36),
      explanation: `${w} favorable outcomes out of 36 → ${frac(w, 36)}`,
      target: tgt(L, [20, 22, 25, 25, 28]),
      long: true,
      sub: 'Dice',
      spec: { op: 'dice', s },
      inputs: [s],
    };
  }
  const n = r.int(2, 3 + L);
  return {
    text: `A coin is tossed ${n} times. Probability of at least one head?`,
    hint: 'fraction or decimal',
    answer: 1 - 1 / Math.pow(2, n),
    tol: 0.001,
    display: frac(Math.pow(2, n) - 1, Math.pow(2, n)),
    explanation: `1 − P(no head) = 1 − 1/${Math.pow(2, n)} = ${frac(Math.pow(2, n) - 1, Math.pow(2, n))}`,
    target: tgt(L, [18, 20, 22, 22, 25]),
    long: true,
    sub: 'At least one',
    spec: { op: 'coin', n },
    inputs: [n],
  };
};

const rateMod: Make = (r, L) => {
  const k = r.pick(['work', 'speed', 'mix', 'dist', 'catch'] as const);
  if (k === 'work') {
    const P2: Array<[number, number]> = [[3, 6], [4, 12], [6, 12], [2, 6], [10, 15], [12, 24], [5, 20], [6, 3]];
    const [a, b] = L <= 2 ? r.pick(P2) : [r.int(2, 6 + 2 * L), r.int(3, 8 + 2 * L)];
    const T = (a * b) / (a + b);
    return {
      text: `A alone does a job in ${a} hours; B alone in ${b} hours. Time working together, in hours?`,
      hint: 'to the nearest hundredth',
      answer: T,
      tol: 0.011,
      display: `${frac(a * b, a + b)} h`,
      explanation: `1/${a} + 1/${b} = ${frac(a + b, a * b)} of the job per hour\nTime = ${frac(a * b, a + b)} h ≈ ${fmt(r2(T))} h`,
      target: tgt(L, [25, 30, 35, 40, 45]),
      long: true,
      sub: 'Working together',
      spec: { op: 'work', a, b },
      inputs: [a, b],
    };
  }
  if (k === 'speed') {
    const S = [30, 40, 60, 80, 90, 100, 120];
    const v1 = r.pick(S);
    let v2: number;
    do v2 = r.pick(S);
    while (v2 === v1);
    const V = (2 * v1 * v2) / (v1 + v2);
    return {
      text: `Out at ${v1} km/h, back at ${v2} km/h over the same distance. Average speed?`,
      hint: 'to the nearest hundredth',
      answer: V,
      tol: 0.011,
      display: `${fmt(r2(V))} km/h`,
      explanation: `Harmonic mean: 2 × ${v1} × ${v2} ÷ (${v1} + ${v2}) ≈ ${fmt(r2(V))} km/h\nTrap: it is not (${v1} + ${v2}) ÷ 2`,
      target: tgt(L, [30, 30, 35, 35, 40]),
      long: true,
      sub: 'Average speed',
      spec: { op: 'avg-speed', v1, v2 },
      inputs: [v1, v2],
    };
  }
  if (k === 'mix') {
    const x = r.int(1, 8) * 10;
    const y = r.int(1, 8) * 10;
    const p = r.pick([5, 10, 15, 20, 30]);
    const q = r.pick([25, 40, 50, 60]);
    const c = (x * p + y * q) / (x + y);
    return {
      text: `${x} L of a ${p}% solution are mixed with ${y} L of a ${q}% solution. Final concentration in %?`,
      hint: 'to the nearest hundredth',
      answer: c,
      tol: 0.011,
      display: pc(r2(c)),
      explanation: `(${x}×${p} + ${y}×${q}) ÷ ${x + y} = ${x * p + y * q} ÷ ${x + y} ≈ ${pc(r2(c))}`,
      target: tgt(L, [30, 30, 35, 35, 40]),
      long: true,
      sub: 'Mixtures',
      spec: { op: 'mixture', x, p, y, q },
      inputs: [x, p, y, q],
    };
  }
  if (k === 'dist') {
    // Distance toujours entière (corrige l'original : « 33.3333 km » à 40 km/h donnait 49,9995 min, pas 50).
    const pairs: Array<[number, number]> = [];
    for (const v0 of [30, 40, 45, 60, 72, 80, 90, 120]) for (const m0 of [10, 15, 20, 30, 40, 45, 50, 75, 90]) if ((v0 * m0) % 60 === 0) pairs.push([v0, m0]);
    const [v, m] = r.pick(pairs);
    const d = (v * m) / 60;
    return { text: `At ${v} km/h, how many minutes to cover ${fmt(d)} km?`, answer: m, tol: 0, display: String(m), explanation: `${fmt(d)} ÷ ${v} = ${fmt(d / v)} h = ${m} min`, target: tgt(L, [15, 18, 20, 20, 22]), long: false, sub: 'Distance and time', spec: { op: 'minutes', v, d }, inputs: [v, d] };
  }
  const va = r.pick([40, 50, 60]);
  const t0 = r.pick([1, 2]);
  const T = r.pick([1, 2, 3, 4, 5].filter((x) => (va * t0) % x === 0));
  const vb = va + (va * t0) / T;
  return {
    text: `A leaves at ${va} km/h. ${t0} h later, B leaves from the same point at ${fmt(vb)} km/h. How many hours after B leaves does B catch up with A?`,
    answer: T,
    tol: 0,
    display: String(T),
    explanation: `A's lead = ${va} × ${t0} = ${va * t0} km\nRelative speed = ${fmt(vb)} − ${va} = ${fmt(vb - va)} km/h\nTime = ${va * t0} ÷ ${fmt(vb - va)} = ${T} h`,
    target: tgt(L, [35, 35, 40, 45, 45]),
    long: true,
    sub: 'Catching up',
    spec: { op: 'catch-up', va, t0, vb },
    inputs: [va, t0, vb],
  };
};

const MAKERS: Record<DrillModule, Make> = { calc, frac: fracMod, pct: pctMod, num: numMod, exp: expMod, alg: algMod, stat: statMod, comb: combMod, rate: rateMod };

// ---------------------------------------------------------------------------
// Génération, identifiants, saisie
// ---------------------------------------------------------------------------

export const drillId = (module: DrillModule, level: number, seed: number) => `gen:drill:${module}:${DRILL_VERSION}:${level}:${seed}`;

export function parseDrillRef(ref: string): { module: DrillModule; version: number; level: number; seed: number } | null {
  const m = /^gen:drill:(calc|frac|pct|num|exp|alg|stat|comb|rate):(\d+):([1-5]):(\d+)$/.exec(ref);
  return m ? { module: m[1] as DrillModule, version: Number(m[2]), level: Number(m[3]), seed: Number(m[4]) } : null;
}

export function generateDrillOnce(module: DrillModule, level: number, seed: number): DrillQuestion {
  const q = MAKERS[module](rng(seed), level);
  // Méthode pas à pas et contrôle d'ordre de grandeur ajoutés à la formule (même question, même réponse).
  return { kind: 'DRILL', id: drillId(module, level, seed), module, level, seed, ...q, explanation: enrichedExplanation(q.explanation, q.spec) };
}

/**
 * Question montrée seulement si le résolveur indépendant concorde ; sinon essai suivant (graine dérivée,
 * enregistrée dans l'identifiant pour rejouer la même question).
 */
export function generateDrill(module: DrillModule, level: number, seed: number, maxTries = 20, opts: { independent?: boolean } = {}): DrillQuestion | null {
  for (let k = 0; k < maxTries; k++) {
    const q = generateDrillOnce(module, level, derive(seed, k));
    if (opts.independent === false || checkDrill(q).ok) return q;
  }
  return null;
}

/** Rejoue une question depuis son identifiant (graine déjà retenue : un seul essai). */
export function regenerateDrill(ref: string): DrillQuestion {
  const g = parseDrillRef(ref);
  if (!g) throw new Error(`Identifiant d'entraîneur invalide : ${ref}`);
  if (g.version !== DRILL_VERSION) throw new Error(`Question de l'entraîneur d'une version antérieure (${g.version} ≠ ${DRILL_VERSION}).`);
  const q = generateDrill(g.module, g.level, g.seed, 1);
  if (!q) throw new Error(`Question non rejouable : ${ref}`);
  return q;
}

/** Lecture d'une réponse tapée : « 37.5 », « 37,5 », « 3/8 », « −12 », « 1 250 », « 25% », « 2 h ». */
export function parseAnswer(s: string): number {
  let t = String(s).trim().replace(/[\s  ]/g, '').replace(/[−–]/g, '-').replace(/%$/, '').replace(/h$/i, '').replace(/^\$/, '');
  // Virgule : séparateur décimal (« 37,5 ») sauf groupes de milliers (« 1,250 » ou « 12,345,678 »).
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(/,/g, '.');
  if (!t) return Number.NaN;
  if (/^[-+]?\d*\.?\d+\/[-+]?\d*\.?\d+$/.test(t)) {
    const [n, d] = t.split('/').map(Number);
    return d ? n! / d : Number.NaN;
  }
  return /^[-+]?\d*\.?\d+$/.test(t) ? Number(t) : Number.NaN;
}

export function isRight(q: Pick<DrillQuestion, 'answer' | 'tol'>, x: number): boolean {
  if (!Number.isFinite(x)) return false;
  return Math.abs(x - q.answer) <= q.tol + 1e-9 * Math.max(1, Math.abs(q.answer));
}

/** Texte brut (exposants « ^ »), pour la copie et le carnet. */
export const plainText = (s: string) => s.replace(/\^\{([^}]*)\}/g, (_, e: string) => (/^[\w?]+$/.test(e) ? `^${e}` : `^(${e})`));
