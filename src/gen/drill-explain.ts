// Explications de l'entraîneur enrichies (correction avant V2.3, retour d'usage du 3/12) :
// en plus de la formule, la méthode pas à pas et un contrôle d'ordre de grandeur. En anglais.

import type { DrillSpec } from './drill.ts';

const f = (x: number) => {
  const v = Math.round(x * 10000) / 10000;
  return (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 4 });
};
const round10 = (x: number) => Math.round(x / 10) * 10;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));

/** Décomposition en facteurs premiers : 360 → { 2: 3, 3: 2, 5: 1 }. */
export function primeFactors(n: number): Map<number, number> {
  const m = new Map<number, number>();
  let x = Math.abs(n);
  for (let p = 2; p * p <= x; p++)
    while (x % p === 0) {
      m.set(p, (m.get(p) ?? 0) + 1);
      x /= p;
    }
  if (x > 1) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
}
const showFactors = (m: Map<number, number>) =>
  [...m.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([p, e]) => (e > 1 ? `${p}^${e}` : String(p)))
    .join(' × ') || '1';

export interface Enriched {
  /** Lignes de méthode ajoutées (ou remplaçant l'explication quand `replace`). */
  method: string[];
  check: string;
  replace?: boolean;
}

export function enrich(s: DrillSpec): Enriched {
  switch (s.op) {
    case 'mult': {
      const a = round10(s.a) || s.a;
      const b = round10(s.b) || s.b;
      return { method: [], check: `round both: ${f(a)} × ${f(b)} ≈ ${f(a * b)}, so the answer must be close to ${f(a * b)}.` };
    }
    case 'square': {
      const lo = Math.floor(s.n / 10) * 10;
      return { method: [], check: `${s.n} is between ${lo} and ${lo + 10}, so ${s.n}² is between ${f(lo * lo)} and ${f((lo + 10) * (lo + 10))}.` };
    }
    case 'divide':
      return { method: [`Estimate: ${f(s.dividend)} ÷ ${s.divisor} ≈ ${f(Math.round(s.dividend / s.divisor / 10) * 10)}, then adjust.`], check: `multiply back: ${s.divisor} × ${f(s.dividend / s.divisor)} = ${f(s.dividend)}.` };
    case 'times':
      return { method: [], check: s.k === 25 ? `× 25 is a quarter of × 100: a quarter of ${f(s.x * 100)} is ${f(s.x * 25)}.` : `× 125 is an eighth of × 1,000: an eighth of ${f(s.x * 1000)} is ${f(s.x * 125)}.` };
    case 'frac-to-pct':
    case 'pct-to-frac':
    case 'dec-to-frac': {
      const v = s.n / s.d;
      const bench = v < 0.25 ? 'below 1/4 (25%)' : v < 0.5 ? 'between 1/4 and 1/2 (25%–50%)' : v < 0.75 ? 'between 1/2 and 3/4 (50%–75%)' : 'above 3/4 (75%)';
      return { method: [], check: `${s.n}/${s.d} is ${bench}; multiplying back: ${s.n}/${s.d} = ${f(v)}.` };
    }
    case 'pct-of':
      return { method: [`Find 1/${s.d} of ${f(s.N)} first (${f(s.N / s.d)}), then take ${s.n} of those parts.`], check: `${s.n}/${s.d} is ${s.n / s.d < 1 ? 'less than 1' : 'at least 1'}, so the result is ${s.n / s.d < 1 ? 'smaller' : 'not smaller'} than ${f(s.N)}; 10% of ${f(s.N)} is ${f(s.N / 10)}.` };
    case 'successive': {
      const sum = s.changes.reduce((a, c) => a + c, 0);
      const exact = (s.changes.reduce((p, c) => p * (1 + c / 100), 1) - 1) * 100;
      return {
        method: ['Turn each change into a multiplier (1 + rate), multiply the multipliers, then subtract 1.'],
        check: `simply adding the changes gives ${f(sum)}%; the exact change (${f(Math.round(exact * 100) / 100)}%) differs only by the cross-effects, so it must stay close to ${f(sum)}%.`,
      };
    }
    case 'reverse':
      return { method: [`Divide by the multiplier ${f(1 + s.p / 100)}; never take ${Math.abs(s.p)}% of the new price.`], check: `apply the change to your answer: it must give back ${f(s.V)}${s.p > 0 ? ', and the original must be smaller than the new price' : ', and the original must be larger than the new price'}.` };
    case 'change':
      return { method: ['Change = (new − old) ÷ old: always divide by the starting value.'], check: `${f(s.B)} is ${s.B > s.A ? 'larger' : 'smaller'} than ${f(s.A)}, so the change is ${s.B > s.A ? 'positive' : 'negative'}; ${f(s.B)} ÷ ${f(s.A)} = ${f(s.B / s.A)}.` };
    case 'pct-pct':
      return { method: [`Multiply the two rates first (${s.p}% × ${s.q}% = ${f((s.p * s.q) / 100)}%), then apply to ${f(s.N)}.`], check: `the result is smaller than ${s.p}% of ${f(s.N)} (${f((s.p * s.N) / 100)}) and than ${s.q}% of ${f(s.N)} (${f((s.q * s.N) / 100)}).` };
    case 'compound': {
      const simple = s.P * (1 + (s.n * s.r) / 100);
      const steps: string[] = [];
      let v = s.P;
      for (let y = 1; y <= s.n; y++) {
        const nv = v * (1 + s.r / 100);
        steps.push(`Year ${y}: ${f(v)} + ${s.r}% = ${f(Math.round(nv * 100) / 100)}`);
        v = nv;
      }
      return { method: steps, check: `compound interest is a little more than simple interest: ${f(s.P)} × (1 + ${s.n} × ${s.r}%) = ${f(simple)}.` };
    }
    case 'margin':
      return { method: ['List price = cost × (1 + markup); sale price = list × (1 − discount); profit % = sale ÷ cost − 1.'], check: `${s.m}% up then ${s.d}% down nets less than ${s.m - s.d}% (the discount also applies to the markup).` };
    case 'remainder':
      return { method: [`Largest multiple of ${s.k} not above ${f(s.N)}: ${f(Math.floor(s.N / s.k) * s.k)}; the remainder is the difference.`], check: `a remainder is always between 0 and ${s.k - 1}.` };
    case 'units-digit':
      return { method: ['Only the units digit of the base matters: write the first powers and find the cycle.'], check: `the answer must be one of the digits in the cycle.` };
    case 'divisors': {
      const fac = primeFactors(s.N);
      return {
        method: [`Prime factorization: ${f(s.N)} = ${showFactors(fac)}.`, 'Each divisor picks an exponent from 0 up to the one in the factorization, independently for each prime.'],
        check: `at least 2 (1 and ${f(s.N)}); a number of the form p^a has a + 1 divisors.`,
      };
    }
    case 'gcd': {
      const fx = primeFactors(s.x);
      const fy = primeFactors(s.y);
      const common = new Map<number, number>();
      for (const [p, e] of fx) if (fy.has(p)) common.set(p, Math.min(e, fy.get(p)!));
      return {
        replace: true,
        method: [
          `Prime factorization: ${s.x} = ${showFactors(fx)} and ${s.y} = ${showFactors(fy)}.`,
          `GCD = common primes with the smaller exponent: ${showFactors(common)} = ${f(gcd(s.x, s.y))}.`,
        ],
        check: `the GCD divides both numbers, so it is at most the smaller one (${Math.min(s.x, s.y)}).`,
      };
    }
    case 'lcm': {
      const fx = primeFactors(s.x);
      const fy = primeFactors(s.y);
      const all = new Map(fx);
      for (const [p, e] of fy) all.set(p, Math.max(e, all.get(p) ?? 0));
      const g = gcd(s.x, s.y);
      return {
        replace: true,
        method: [
          `Prime factorization: ${s.x} = ${showFactors(fx)} and ${s.y} = ${showFactors(fy)}.`,
          `LCM = every prime that appears, with the larger exponent: ${showFactors(all)} = ${f((s.x * s.y) / g)}.`,
          `Shortcut: LCM = ${s.x} × ${s.y} ÷ GCD (${g}) = ${f((s.x * s.y) / g)}.`,
        ],
        check: `the LCM is at least the larger of the two numbers (${Math.max(s.x, s.y)}) and at most their product (${f(s.x * s.y)}); it must be a multiple of both.`,
      };
    }
    case 'zeros':
      return { method: ['Each trailing zero needs a factor 10 = 2 × 5; there are always more 2s than 5s, so count the 5s (25 gives two, 125 three).'], check: `at least ⌊${s.n}/5⌋ = ${Math.floor(s.n / 5)}.` };
    case 'pow-rem':
      return { method: [`Work with remainders only: multiply the previous remainder by ${s.a} and reduce modulo ${s.k}, until the cycle repeats.`], check: `the remainder is between 0 and ${s.k - 1}.` };
    case 'same-base':
      return { method: [`Rewrite every term as a power of ${s.base}; multiplying adds exponents, dividing subtracts them.`], check: `substitute your exponent back: ${s.base}^x must equal the left-hand side.` };
    case 'simplify-root':
      return { method: [`Look for the largest perfect square that divides ${s.N}.`], check: `k² × ${s.m} must give back ${s.N}; √${s.N} ≈ ${f(Math.sqrt(s.N))}.` };
    case 'exp-eq':
      return { method: [`Write ${s.pw} as a power of ${s.base}, then equate the exponents.`], check: `substitute x back into both sides.` };
    case 'frac-exp':
      return { method: ['Denominator of the exponent = root, numerator = power; a negative exponent flips the base.'], check: `${s.b[1] === 1 ? s.b[0] : `${s.b[0]}/${s.b[1]}`} to the ${s.e[0]}/${s.e[1]} power: the answer is an integer here.` };
    case 'linear':
      return { method: ['Move the x terms to one side and the numbers to the other, then divide.'], check: `substitute x into both sides: they must be equal.` };
    case 'sys-sum':
      return { method: ['Add the equations to get 2x, subtract them to get 2y.'], check: `x + y = ${s.S} and x − y = ${s.D} with your values.` };
    case 'sys':
      return { method: ['Multiply one equation so a variable cancels, add, solve, then substitute back.'], check: 'substitute x and y into both original equations.' };
    case 'quad':
      return { method: ['Find two numbers whose sum is −b and product is c: they are the roots.'], check: `(x − r₁)(x − r₂) must expand back to the equation.` };
    case 'abs':
      return { method: [`|x − a| ${s.strict ? '<' : '≤'} b means x is within ${s.b} of ${f(s.a)}.`], check: `count both ends: ${s.strict ? 'strict inequality, the two endpoints are excluded' : 'the two endpoints are included'}.` };
    case 'compose':
      return { method: ['Work from the inside out: g first, then f.'], check: 'the order matters: f(g(x)) is not g(f(x)).' };
    case 'mean':
      return { method: ['Add all the values, then divide by how many there are.'], check: `the mean lies between the smallest (${Math.min(...s.values)}) and the largest (${Math.max(...s.values)}) value.` };
    case 'median':
      return { method: ['Sort the values first; take the middle one (or the average of the two middle ones).'], check: 'as many values below as above the median.' };
    case 'target-mean':
      return { method: ['Work with totals: target total − current total.'], check: `to ${s.T > s.A ? 'raise' : 'lower'} the mean, the added value must be ${s.T > s.A ? 'above' : 'below'} ${s.T}.` };
    case 'weighted':
      return { method: ['Total of all values ÷ total count (never the average of the two means).'], check: `between ${Math.min(s.a1, s.a2)} and ${Math.max(s.a1, s.a2)}, closer to the mean of the larger group (${s.n1 >= s.n2 ? s.a1 : s.a2}).` };
    case 'ncr':
      return { method: [`Order does not matter: count ordered choices (${s.n} × ${s.n - 1} × …, ${s.k} factors), then divide by ${s.k}!.`], check: `C(${s.n},${s.k}) = C(${s.n},${s.n - s.k}), and it is smaller than the number of ordered choices.` };
    case 'npr':
      return { method: ['Order matters: multiply the number of choices for each position.'], check: `larger than the number of unordered choices C(${s.n},${s.k}).` };
    case 'anagrams':
      return { method: ['Arrange all letters (n!), then divide by the arrangements of each repeated letter.'], check: `at most ${s.word.length}! (all letters distinct).` };
    case 'committee':
      return { method: ['Choose each group separately, then multiply (independent choices).'], check: 'each factor is a combination count; the total is their product.' };
    case 'urn':
      return { method: ['First draw red, then red again with one red ball fewer and one ball fewer in total.'], check: `smaller than the chance of a single red draw (${s.r}/${s.r + s.b}).` };
    case 'dice':
      return { method: ['List the pairs (a, b) with a + b equal to the target, out of 36.'], check: 'the most likely sum is 7 (6 ways); sums further from 7 have fewer ways.' };
    case 'coin':
      return { method: ['Use the complement: 1 − P(no head at all) = 1 − (1/2)^n.'], check: 'close to 1 when the coin is tossed many times.' };
    case 'work':
      return { method: ['Add the rates (jobs per hour), then take the reciprocal.'], check: `together is faster than the faster worker alone (${Math.min(s.a, s.b)} h) but not faster than half of that (${f(Math.min(s.a, s.b) / 2)} h).` };
    case 'avg-speed':
      return { method: ['Average speed = total distance ÷ total time; same distance both ways gives the harmonic mean.'], check: `between ${Math.min(s.v1, s.v2)} and ${Math.max(s.v1, s.v2)} km/h, and below the simple average ${f((s.v1 + s.v2) / 2)}.` };
    case 'mixture':
      return { method: ['Total amount of pure substance ÷ total volume.'], check: `between ${Math.min(s.p, s.q)}% and ${Math.max(s.p, s.q)}%, closer to the concentration of the larger volume.` };
    case 'minutes':
      return { method: ['Time = distance ÷ speed (in hours), then × 60 for minutes.'], check: `${f(s.v)} km/h is ${f(s.v / 60)} km per minute.` };
    case 'catch-up':
      return { method: ['Head start ÷ difference in speeds.'], check: 'at that time both have travelled the same distance from the start.' };
  }
}

/** Explication finale : formule d'origine (ou méthode qui la remplace), méthode pas à pas, contrôle. */
export function enrichedExplanation(base: string, s: DrillSpec): string {
  const e = enrich(s);
  const lines = e.replace ? e.method : [base, ...e.method];
  return `${lines.join('\n')}\nCheck: ${e.check}`;
}
