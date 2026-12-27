// Résolveur indépendant de Two-Part Analysis : il ne reçoit que le texte affiché, refait le calcul par une
// autre voie (énumération ou simulation quand c'est possible) et vérifie qu'une seule paire d'options convient.

import type { TPAQuestion } from './types.ts';

class Unreadable extends Error {}

const n = (s: string | undefined): number => {
  const v = Number((s ?? '').replace(/[$,]/g, ''));
  if (!s || !Number.isFinite(v)) throw new Unreadable(`nombre illisible : ${s}`);
  return v;
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** Pour chaque paire d'options (i, j) : convient-elle ? */
type Fits = (i: number, j: number) => boolean;

/** Évalue une expression affichée (« p(1 + r/100) − d ») ; produits implicites entre lettres et parenthèses. */
export function evalExpr(src: string, vars: Record<string, number>): number {
  const s = src.replace(/−/g, '-').replace(/\s/g, '');
  let i = 0;
  const atom = (): number => {
    if (s[i] === '(') {
      i++;
      const v = sum();
      if (s[i++] !== ')') throw new Unreadable(`parenthèse : ${src}`);
      return v;
    }
    const d = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (d) {
      i += d[0].length;
      return Number(d[0]);
    }
    const c = s[i++];
    if (c === undefined || vars[c] === undefined) throw new Unreadable(`variable inconnue : ${c} dans ${src}`);
    return vars[c]!;
  };
  const product = (): number => {
    let v = atom();
    while (i < s.length && !'+-)'.includes(s[i]!)) {
      if (s[i] === '/') {
        i++;
        v /= atom();
      } else v *= atom();
    }
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (s[i] === '+' || s[i] === '-') v += s[i++] === '+' ? product() : -product();
    return v;
  };
  const v = sum();
  if (i !== s.length) throw new Unreadable(`expression : ${src}`);
  return v;
}

/** Trois jeux de valeurs sans coïncidence : deux expressions différentes y diffèrent. */
const SAMPLES = [
  { n: 97, p: 13, k: 11, F: 29, v: 9001, r: 17, t: 23, s: 31, d: 5, m: 7, w: 19, h: 61, a: 3, b: 43, x: 8, y: 27 },
  { n: 211, p: 37, k: 19, F: 101, v: 7919, r: 41, t: 3, s: 53, d: 2, m: 11, w: 47, h: 53, a: 29, b: 6, x: 35, y: 4 },
  { n: 59, p: 101, k: 7, F: 83, v: 5003, r: 9, t: 29, s: 2, d: 43, m: 5, w: 23, h: 79, a: 14, b: 9, x: 12, y: 31 },
];

function read(q: Pick<TPAQuestion, 'stem' | 'ask' | 'options' | 'columns'>): Fits {
  const { stem, ask, options } = q;
  let m: RegExpExecArray | null;
  const value = (k: number) => n(options[k]);
  const equal =
    (a: number, b: number): Fits =>
    (i, j) =>
      near(value(i), a) && near(value(j), b);

  // Total d'achats
  if ((m = /bought x (\w+) at \$(\d+) each and y (\w+) at \$(\d+) each(?: and paid a delivery fee of \$(\d+))?\. The total was \$([\d,]+)\./.exec(stem))) {
    const [p, r, F, T] = [n(m[2]), n(m[4]), m[5] ? n(m[5]) : 0, n(m[6])];
    const sw = /bought y (\w+) and x (\w+) instead, the total would have been \$([\d,]+)\./.exec(stem);
    if (sw && (sw[1] !== m[1] || sw[2] !== m[3])) throw new Unreadable('articles inversés');
    return (i, j) => F + p * value(i) + r * value(j) === T && (!sw || F + p * value(j) + r * value(i) === n(sw[3]));
  }

  // Pourcentages enchaînés
  if ((m = /increased by (\d+)% from 2022 to 2023 and then decreased by (\d+)% from 2023 to 2024/.exec(stem))) {
    const [up, down] = [1 + n(m[1]) / 100, 1 - n(m[2]) / 100];
    const start = /was \$([\d,]+) in 2022/.exec(stem);
    const end = /In 2024, it was \$([\d,]+)\./.exec(stem);
    const costs = /costs were (\d+)% of/.exec(stem);
    if (end) return (i, j) => near(value(i) * up, value(j)) && near(value(j) * down, n(end[1]));
    if (!start) throw new Unreadable(stem);
    const keep = costs ? 1 - n(costs[1]) / 100 : 1;
    if (costs && !/Select the profit in 2023 and the profit in 2024/.test(ask)) throw new Unreadable(ask);
    return (i, j) => near(value(i), n(start[1]) * up * keep) && near(value(j), n(start[1]) * up * down * keep);
  }

  // Moyennes : on reconstruit une liste de notes et on refait la moyenne.
  if ((m = /average \(arithmetic mean\) score of (\d+) on the first (\d+) /.exec(stem))) {
    const list = Array.from({ length: n(m[2]) }, () => n(m![1]));
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const one = /score on the last one that would make the average of all (\d+) scores equal to (\d+), .* if the score on the last one is (\d+)\./.exec(ask);
    if (one) {
      if (n(one[1]) !== list.length + 1) throw new Unreadable('nombre de notes');
      return (i, j) => near(mean([...list, value(i)]), n(one[2])) && near(mean([...list, n(one[3])]), value(j));
    }
    const low = /lowest of these \d+ scores is (\d+)\. There are (\d+) more/.exec(stem);
    const two = /needed on the last (\d+) to make the average of all (\d+) scores equal to (\d+)/.exec(ask);
    if (!low || !two || low[2] !== two[1] || n(two[2]) !== list.length + n(two[1])) throw new Unreadable(ask);
    const rest = (v: number) => Array.from({ length: n(two[1]) }, () => v);
    const total = list.reduce((a, b) => a + b, 0) - n(low[1]);
    return (i, j) => near(mean([...list, ...rest(value(i))]), n(two[3])) && near(total / (list.length - 1), value(j));
  }

  // Seuil de rentabilité : on calcule le bénéfice pour l'option choisie.
  if ((m = /fixed costs of \$([\d,]+) per month and pays \$(\d+) for each .* sells all of them at \$(\d+) each\./.exec(stem))) {
    const drop = /lower the price by \$(\d+)/.exec(stem);
    const price = n(m[3]) - (drop ? n(drop[1]) : 0);
    const goal = /profit to be exactly \$0, and the number for its profit to be exactly \$([\d,]+)\./.exec(ask);
    if (!goal) throw new Unreadable(ask);
    const [F, c] = [n(m[1]), n(m[2])];
    const profit = (k: number) => k * price - k * c - F;
    return (i, j) => profit(value(i)) === 0 && profit(value(j)) === n(goal[1]);
  }

  // Deux véhicules, deux machines : simulation par pas d'une minute.
  const simulate = (D: number, v1: number, v2: number, late: number): [number, number] => {
    let [a, b, min] = [0, 0, 0];
    while (a + b < D * 60) {
      a += v1;
      if (min >= late * 60) b += v2;
      min++;
      if (min > 100_000) throw new Unreadable('simulation');
    }
    if (a + b !== D * 60) return [NaN, NaN];
    return [a / 60, b / 60];
  };
  const late = (s: string) => (/At the same time|They start at the same time/.test(s) ? 0 : n(/Exactly (\d+) hours? later/.exec(s)?.[1]));
  if ((m = /are (\d+) kilometers apart .* at a constant (\d+) kilometers per hour\. .* at a constant (\d+) kilometers per hour\./.exec(stem))) return equal(...simulate(n(m[1]), n(m[2]), n(m[3]), late(stem)));
  if ((m = /must print (\d+) \w+ in total\. Machine A prints (\d+) \w+ per hour, and Machine B prints (\d+) /.exec(stem))) return equal(...simulate(n(m[1]), n(m[2]), n(m[3]), late(stem)));

  // Événements périodiques : on avance minute par minute.
  if (/at regular intervals: /.test(stem)) {
    const every = [...stem.matchAll(/every (\d+) minutes/g)].map((x) => n(x[1]));
    const hours = n(/in the (\d+) hours after noon, not counting noon itself and counting the end/.exec(ask)?.[1]);
    const hits: number[] = [];
    for (let t = 1; t <= hours * 60; t++) if (every.every((e) => t % e === 0)) hits.push(t);
    if (!hits.length || every.length !== (/^Three/.test(stem) ? 3 : 2)) throw new Unreadable(stem);
    return equal(hits[0]!, hits.length);
  }

  // Recoupement : on énumère le nombre de personnes dans les deux groupes.
  if ((m = /^Of the (\d+) \w+ in a survey, (\d+) .+ and (\d+) .+?\.(?: At least (\d+) of the \d+ \w+ do neither\.)?$/.exec(stem))) {
    const [N, a, b, k] = [n(m[1]), n(m[2]), n(m[3]), m[4] ? n(m[4]) : 0];
    const both: number[] = [];
    for (let x = 0; x <= N; x++) if (x <= a && x <= b && N - (a + b - x) >= k) both.push(x);
    const neither = both.map((x) => N - (a + b - x));
    if (/least possible number of these \w+ who do both, and the greatest possible number who do both/.test(ask)) return equal(Math.min(...both), Math.max(...both));
    if (/greatest possible number of these \w+ who do both, and the greatest possible number who do neither/.test(ask)) return equal(Math.max(...both), Math.max(...neither));
    throw new Unreadable(ask);
  }

  // Ordre de passage : toutes les permutations.
  if ((m = /^Five people \((.+?)\) .+?, one after another\. (.+)$/.exec(stem))) {
    const names = m[1]!.split(', ');
    const where = ['first', 'second', 'third', 'fourth', 'fifth'];
    const spot = (s: string) => {
      const k = s === 'last' ? 4 : where.indexOf(s);
      if (k < 0) throw new Unreadable(`rang : ${s}`);
      return k;
    };
    const clues = m[2]!.split(/(?<=\.) /).map((c): ((o: string[]) => boolean) => {
      let x: RegExpExecArray | null;
      if ((x = /^(\S+) is immediately after (\S+)\.$/.exec(c))) return (o) => o[o.indexOf(x![2]!) + 1] === x![1];
      if ((x = /^(\S+) is at some point before (\S+)\.$/.exec(c))) return (o) => o.slice(0, o.indexOf(x![2]!)).includes(x![1]!);
      if ((x = /^Exactly one person is between (\S+) and (\S+)\.$/.exec(c))) return (o) => [o.indexOf(x![1]!) + 2, o.indexOf(x![1]!) - 2].includes(o.indexOf(x![2]!));
      if ((x = /^(\S+) and (\S+) are not next to each other\.$/.exec(c))) return (o) => ![o.indexOf(x![1]!) + 1, o.indexOf(x![1]!) - 1].includes(o.indexOf(x![2]!));
      if ((x = /^(\S+) is neither first nor last\.$/.exec(c))) return (o) => o[0] !== x![1] && o[4] !== x![1];
      if ((x = /^(\S+) is (\w+)\.$/.exec(c))) return (o) => o[spot(x![2]!)] === x![1];
      throw new Unreadable(`indice : ${c}`);
    });
    const orders: string[][] = [];
    const build = (o: string[]) => {
      if (o.length === names.length) {
        if (clues.every((c) => c(o))) orders.push(o);
        return;
      }
      for (const x of names) if (!o.includes(x)) build([...o, x]);
    };
    build([]);
    const w = /person who must be (\w+) and the person who must be (\w+)\./.exec(ask);
    if (!w || !orders.length) throw new Unreadable(ask);
    const [i0, j0] = [spot(w[1]!), spot(w[2]!)];
    return (i, j) => orders.every((o) => o[i0] === options[i] && o[j0] === options[j]);
  }

  // Expressions : on recalcule pas à pas sur des valeurs, puis on évalue chaque option.
  let model: ((x: (typeof SAMPLES)[number]) => [number, number]) | null = null;
  if (/sold n tickets at p dollars each\. It then gave a full refund for k of these tickets\. Its only cost was F dollars/.test(stem)) model = (x) => [x.p * x.n - x.p * x.k, x.p * x.n - x.p * x.k - x.F];
  else if ((m = /made n \w+ in its first hour\. In each hour after the first, it made k more \w+ than in the hour before\. It worked for (\d+) hours\./.exec(stem))) {
    const h = n(m[1]);
    model = (x) => {
      let [now, total] = [x.n, x.n];
      for (let k = 1; k < h; k++) total += now += x.k;
      return [now, total];
    };
  } else if ((m = /held v liters of water\. Water was drained at r liters per minute for t minutes\. Water was then added at s liters per minute for (twice|\d times) as many minutes\./.exec(stem))) {
    const c = m[1] === 'twice' ? 2 : n(m[1]!.split(' ')[0]);
    model = (x) => [x.v - x.r * x.t, x.v - x.r * x.t + x.s * (c * x.t)];
  } else if (/from p dollars by r percent\. It then took d dollars off the new price of each \w+\. A customer bought m of them at the final price\./.test(stem))
    model = (x) => {
      const one = x.p + (x.p * x.r) / 100 - x.d;
      return [one, one * x.m];
    };
  else if (/from p dollars by r percent\. It then added a delivery charge of d dollars to the new price of each \w+\. A customer bought m of them at the final price\./.test(stem))
    model = (x) => {
      const one = x.p - (x.p * x.r) / 100 + x.d;
      return [one, one * x.m];
    };
  else if ((m = /earns w dollars per hour for the first (\d+) hours of a week and ([\d.]+) times that hourly rate for each hour after the first (\d+)\. .*worked h hours/.exec(stem))) {
    const [base, up] = [n(m[1]), n(m[2])];
    if (m[3] !== m[1]) throw new Unreadable(stem);
    // Heure par heure.
    model = (x) => {
      let [normal, extra] = [0, 0];
      for (let k = 1; k <= x.h; k++) {
        if (k <= base) normal += x.w;
        else extra += x.w * up;
      }
      return [extra, normal + extra];
    };
  } else if (/mixed x kilograms of .+ that cost it a dollars per kilogram with y kilograms of .+ that cost it b dollars per kilogram\. It then sold all of the mixture at s dollars per kilogram\./.test(stem))
    model = (x) => {
      const cost = x.x * x.a + x.y * x.b;
      return [cost / (x.x + x.y), x.s * (x.x + x.y) - cost];
    };
  if (model) {
    const f = model;
    return (i, j) => SAMPLES.every((x) => near(evalExpr(options[i]!, x), f(x)[0]) && near(evalExpr(options[j]!, x), f(x)[1]));
  }
  throw new Unreadable(`énoncé illisible : ${stem}`);
}

/** Relit la question affichée : exactement une paire d'options doit convenir, celle annoncée. */
export function checkTPA(q: Pick<TPAQuestion, 'stem' | 'ask' | 'options' | 'columns' | 'answers'>): { ok: boolean; issue: string } {
  try {
    const fits = read(q);
    const found: Array<[number, number]> = [];
    for (let i = 0; i < q.options.length; i++) for (let j = 0; j < q.options.length; j++) if (fits(i, j)) found.push([i, j]);
    if (found.length !== 1) return { ok: false, issue: `${found.length} paires conviennent` };
    const ok = found[0]![0] === q.answers[0] && found[0]![1] === q.answers[1];
    return { ok, issue: ok ? '' : `relu : ${found[0]!.map((k) => q.options[k]).join(' / ')}` };
  } catch (e) {
    if (e instanceof Unreadable) return { ok: false, issue: e.message };
    throw e;
  }
}
