// Résolveur indépendant de l'entraîneur (V2.1e). Il recalcule chaque réponse à partir des données de
// l'énoncé (spec), par une autre méthode que le générateur : énumération, force brute, entiers exacts
// (BigInt) et fractions exactes. Il n'importe que des types. Une question n'est montrée que si les deux
// valeurs concordent (à la tolérance de la question près).

import type { DrillQuestion, DrillSpec } from './drill.ts';

/** Fraction exacte (BigInt), toujours réduite, dénominateur positif. */
interface Q {
  n: bigint;
  d: bigint;
}
const big = (x: number) => BigInt(Math.round(x));
/** Décimal affiché (au plus 4 décimales) → fraction exacte. */
const dec = (x: number): Q => q(BigInt(Math.round(x * 10000)), 10000n);
const gcdB = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
};
const q = (n: bigint, d: bigint = 1n): Q => {
  if (d === 0n) throw new Error('division par zéro');
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcdB(n, d) || 1n;
  return { n: n / g, d: d / g };
};
const add = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Q, b: Q) => q(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d);
const div = (a: Q, b: Q) => q(a.n * b.d, a.d * b.n);
const toNum = (a: Q) => Number(a.n) / Number(a.d);
const pctQ = (p: number) => q(big(p), 100n);

function powB(b: bigint, e: number): bigint {
  let r = 1n;
  for (let i = 0; i < e; i++) r *= b;
  return r;
}

/** Combinaisons par le triangle de Pascal (sans factorielles). */
function pascal(n: number, k: number): bigint {
  let row = [1n];
  for (let i = 1; i <= n; i++) {
    const next = [1n];
    for (let j = 1; j < i; j++) next.push(row[j - 1]! + row[j]!);
    next.push(1n);
    row = next;
  }
  return row[k] ?? 0n;
}

/** Valeur exacte de la réponse, recalculée depuis la spec. */
export function solveDrill(s: DrillSpec): Q {
  switch (s.op) {
    case 'mult': {
      // Multiplication posée : somme des produits partiels chiffre par chiffre.
      let total = 0n;
      String(s.b)
        .split('')
        .reverse()
        .forEach((digit, i) => (total += big(s.a) * BigInt(digit) * powB(10n, i)));
      return q(total);
    }
    case 'square': {
      let t = 0n;
      for (let i = 0; i < s.n; i++) t += big(s.n); // n ajouté n fois
      return q(t);
    }
    case 'divide': {
      let k = 0n;
      let rest = big(s.dividend);
      while (rest >= big(s.divisor)) {
        rest -= big(s.divisor);
        k++;
      }
      if (rest !== 0n) throw new Error('division non entière');
      return q(k);
    }
    case 'times':
      return q(big(s.x) * BigInt(s.k));
    case 'frac-to-pct':
      return q(big(s.n) * 100n, big(s.d));
    case 'pct-of':
      return mul(q(big(s.N)), q(big(s.n), big(s.d)));
    case 'pct-to-frac':
    case 'dec-to-frac':
      return q(big(s.n));
    case 'successive': {
      let v = q(10000n);
      for (const c of s.changes) v = mul(v, add(q(1n), pctQ(c)));
      return mul(div(sub(v, q(10000n)), q(10000n)), q(100n));
    }
    case 'reverse': {
      // Prix initial : recherche du multiple de 20 qui donne V après la variation.
      for (let O = 20; O <= 100000; O += 20) {
        const after = mul(q(big(O)), add(q(1n), pctQ(s.p)));
        const V = dec(s.V);
        if (after.n === V.n && after.d === V.d) return q(big(O));
      }
      throw new Error('prix initial introuvable');
    }
    case 'change':
      return mul(div(sub(dec(s.B), dec(s.A)), dec(s.A)), q(100n));
    case 'pct-pct':
      return mul(mul(pctQ(s.p), pctQ(s.q)), q(big(s.N)));
    case 'compound': {
      let v = q(big(s.P));
      for (let y = 0; y < s.n; y++) v = add(v, mul(v, pctQ(s.r))); // année par année
      return v;
    }
    case 'margin': {
      const price = mul(add(q(1n), pctQ(s.m)), sub(q(1n), pctQ(s.d)));
      return mul(sub(price, q(1n)), q(100n));
    }
    case 'remainder': {
      let rest = big(s.N);
      const k = big(s.k);
      rest -= (rest / k) * k;
      return q(rest);
    }
    case 'units-digit':
      return q(powB(big(s.a), s.n) % 10n);
    case 'divisors': {
      let c = 0;
      for (let d = 1; d <= s.N; d++) if (s.N % d === 0) c++;
      return q(BigInt(c));
    }
    case 'gcd': {
      for (let d = Math.min(s.x, s.y); d >= 1; d--) if (s.x % d === 0 && s.y % d === 0) return q(BigInt(d));
      throw new Error('PGCD');
    }
    case 'lcm': {
      for (let m = Math.max(s.x, s.y); ; m += Math.max(s.x, s.y)) if (m % s.x === 0 && m % s.y === 0) return q(BigInt(m));
    }
    case 'zeros': {
      let f = 1n;
      for (let i = 2n; i <= big(s.n); i++) f *= i;
      let z = 0n;
      while (f % 10n === 0n) {
        f /= 10n;
        z++;
      }
      return q(z);
    }
    case 'pow-rem':
      return q(powB(big(s.a), s.n) % big(s.k));
    case 'same-base': {
      // Produit exact, puis recherche de l'exposant x tel que base^x = produit.
      let num = 1n;
      let den = 1n;
      for (const t of s.terms) {
        if (t.sign > 0) num *= powB(big(t.b), t.e);
        else den *= powB(big(t.b), t.e);
      }
      const B = big(s.base);
      for (let x = -80; x <= 80; x++) {
        if (x >= 0 ? num === den * powB(B, x) : num * powB(B, -x) === den) return q(BigInt(x));
      }
      throw new Error('exposant introuvable');
    }
    case 'simplify-root': {
      for (let k = 1; k * k * s.m <= s.N; k++) if (k * k * s.m === s.N) return q(BigInt(k));
      throw new Error('racine');
    }
    case 'exp-eq': {
      const right = powB(big(s.pw), s.c);
      for (let x = -60; x <= 120; x++) {
        const e = x + s.shift;
        if (e >= 0 && powB(big(s.base), e) === right) return q(BigInt(x));
      }
      throw new Error('équation exponentielle');
    }
    case 'frac-exp': {
      const v = Math.pow(s.b[0] / s.b[1], s.e[0] / s.e[1]);
      const r = Math.round(v);
      if (Math.abs(v - r) > 1e-9) throw new Error('exposant fractionnaire non entier');
      return q(BigInt(r));
    }
    case 'linear': {
      for (let x = -100; x <= 100; x++) if (s.a * x + s.b === s.c * x + s.d) return q(BigInt(x));
      throw new Error('équation');
    }
    case 'sys-sum': {
      for (let x = -50; x <= 50; x++) for (let y = -50; y <= 50; y++) if (x + y === s.S && x - y === s.D) return q(BigInt(x * y));
      throw new Error('système');
    }
    case 'sys': {
      // Règle de Cramer, en fractions exactes.
      const D = s.a1 * s.b2 - s.a2 * s.b1;
      const x = q(big(s.c1 * s.b2 - s.c2 * s.b1), big(D));
      const y = q(big(s.a1 * s.c2 - s.a2 * s.c1), big(D));
      return s.ask === 'x' ? x : s.ask === 'y' ? y : add(x, y);
    }
    case 'quad': {
      const roots: number[] = [];
      for (let x = -40; x <= 40; x++) if (x * x + s.b * x + s.c === 0) roots.push(x);
      if (roots.length !== 2) throw new Error('racines');
      return q(BigInt(s.ask === 's' ? roots[0]! + roots[1]! : s.ask === 'p' ? roots[0]! * roots[1]! : Math.max(...roots)));
    }
    case 'abs': {
      let c = 0;
      for (let x = -200; x <= 200; x++) {
        const v = Math.abs(x - s.a);
        if (s.strict ? v < s.b : v <= s.b) c++;
      }
      return q(BigInt(c));
    }
    case 'compose': {
      const g = s.k * s.k - s.r;
      return q(BigInt(s.p * g + s.q));
    }
    case 'mean':
      return q(s.values.reduce((a, v) => a + big(v), 0n), BigInt(s.values.length));
    case 'median': {
      // Sans tri : la médiane laisse autant de valeurs de chaque côté.
      const v = s.values;
      const n = v.length;
      const kth = (k: number) => v.find((x) => v.filter((y) => y < x).length <= k && v.filter((y) => y <= x).length > k)!;
      return n % 2 ? q(big(kth((n - 1) / 2))) : q(big(kth(n / 2 - 1) + kth(n / 2)), 2n);
    }
    case 'target-mean': {
      for (let x = -1000; x <= 1000; x++) if ((s.n * s.A + x) === s.T * (s.n + 1)) return q(BigInt(x));
      throw new Error('moyenne cible');
    }
    case 'weighted': {
      const list = [...Array(s.n1).fill(s.a1), ...Array(s.n2).fill(s.a2)] as number[];
      return q(list.reduce((a, v) => a + big(v), 0n), BigInt(list.length));
    }
    case 'ncr':
      return q(pascal(s.n, s.k));
    case 'npr': {
      // Énumération des suites ordonnées sans répétition.
      let c = 0n;
      const used = new Array(s.n).fill(false) as boolean[];
      const go = (depth: number) => {
        if (depth === s.k) {
          c++;
          return;
        }
        for (let i = 0; i < s.n; i++)
          if (!used[i]) {
            used[i] = true;
            go(depth + 1);
            used[i] = false;
          }
      };
      go(0);
      return q(c);
    }
    case 'anagrams': {
      // Positions choisies lettre par lettre : produit de combinaisons (Pascal).
      const counts = new Map<string, number>();
      for (const ch of s.word) counts.set(ch, (counts.get(ch) ?? 0) + 1);
      let left = s.word.length;
      let total = 1n;
      for (const c of counts.values()) {
        total *= pascal(left, c);
        left -= c;
      }
      return q(total);
    }
    case 'committee':
      return q(pascal(s.m, s.a) * pascal(s.w, s.b));
    case 'urn': {
      let fav = 0n;
      let all = 0n;
      const n = s.r + s.b;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          all++;
          if (i < s.r && j < s.r) fav++;
        }
      return q(fav, all);
    }
    case 'dice': {
      let fav = 0n;
      for (let i = 1; i <= 6; i++) for (let j = 1; j <= 6; j++) if (i + j === s.s) fav++;
      return q(fav, 36n);
    }
    case 'coin': {
      let fav = 0n;
      const all = 1 << s.n;
      for (let m = 0; m < all; m++) if (m !== 0) fav++; // au moins un pile = au moins un bit à 1
      return q(fav, BigInt(all));
    }
    case 'work':
      return div(q(1n), add(q(1n, big(s.a)), q(1n, big(s.b))));
    case 'avg-speed': {
      const d = q(big(s.v1 * s.v2)); // distance commode
      const time = add(div(d, q(big(s.v1))), div(d, q(big(s.v2))));
      return div(mul(q(2n), d), time);
    }
    case 'mixture':
      return div(add(mul(q(big(s.x)), pctQ(s.p)), mul(q(big(s.y)), pctQ(s.q))), mul(q(big(s.x + s.y)), q(1n, 100n)));
    case 'minutes':
      return mul(div(dec(s.d), q(big(s.v))), q(60n));
    case 'catch-up': {
      // Simulation par quarts d'heure jusqu'à ce que B rejoigne A.
      for (let k = 1; k <= 400; k++) {
        const t = q(BigInt(k), 4n);
        const a = mul(q(big(s.va)), add(t, q(big(s.t0))));
        const b = mul(dec(s.vb), t);
        if (a.n * b.d === b.n * a.d) return t;
      }
      throw new Error('rattrapage');
    }
  }
}

/** Concordance du générateur et du résolveur indépendant (à la tolérance de la question près). */
export function checkDrill(question: Pick<DrillQuestion, 'answer' | 'tol' | 'spec'>): { ok: boolean; independent: number | null; error?: string } {
  try {
    const v = toNum(solveDrill(question.spec));
    // Tolérance : celle de la question si la réponse est arrondie ; sinon égalité exacte (à 1e-9 près).
    const ok = Math.abs(v - question.answer) <= 1e-9 * Math.max(1, Math.abs(v));
    return { ok, independent: v };
  } catch (e) {
    return { ok: false, independent: null, error: (e as Error).message };
  }
}
