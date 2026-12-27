// Résolveur indépendant de Data Sufficiency : il ne reçoit que le texte affiché. Chaque phrase est relue et
// traduite en condition, puis toutes les valeurs sont énumérées sur un domaine plus large que celui du
// générateur (une borne artificielle qui rendrait un énoncé « suffisant » est ainsi détectée).

import type { DSQuestion } from './types.ts';

type W = readonly number[];
type Pred = (w: W) => boolean;
type Rule = [RegExp, (m: string[]) => Pred];

class Unreadable extends Error {}

const n = (s: string | undefined): number => {
  const v = Number((s ?? '').replace(/,/g, ''));
  if (s === undefined || !Number.isFinite(v)) throw new Unreadable(`nombre illisible : ${s}`);
  return v;
};
const need = (re: RegExp, s: string): string[] => {
  const m = re.exec(s);
  if (!m) throw new Unreadable(`texte illisible : ${s}`);
  return [...m];
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** Variables (bornes incluses), restriction éventuelle, lecture de la question et des énoncés. */
interface Reader {
  box: Array<[number, number]>;
  keep?: Pred;
  ask: Array<[RegExp, (m: string[]) => (w: W) => number | boolean]>;
  rules: Rule[];
}

const singular = (word: string) => word.replace(/es$/, (x) => (/(x|s|ch)es$/.test(word) ? '' : x)).replace(/s$/, '');

function read(stem: string): Reader {
  let m: RegExpExecArray | null;

  // Prix unitaires -----------------------------------------------------------
  if ((m = /each (.+) costs \$a and each (.+) costs \$b, where a and b are positive integers/.exec(stem))) {
    const [A, B] = [m[1]!, m[2]!];
    const is = (word: string) => (word === A || singular(word) === A ? 0 : word === B || singular(word) === B ? 1 : bad(word));
    const bad = (word: string): never => {
      throw new Unreadable(`article inconnu : ${word}`);
    };
    /** « 3 maps and 2 calendars » → fonction de coût. */
    const basket = (s: string) => {
      const parts = s.split(' and ').map((p) => need(/^(\d+) (.+)$/, p));
      return (a: number, b: number) => parts.reduce((t, p) => t + n(p[1]) * [a, b][is(p[2]!)]!, 0);
    };
    return {
      box: [[1, 130], [1, 130]],
      ask: [
        [/What is the value of (a|b)\?$/, (k) => (w) => w[k[1] === 'a' ? 0 : 1]!],
        [/Is a greater than b\?$/, () => (w) => w[0]! > w[1]!],
        [/What is the total cost, in dollars, of (.+)\?$/, (k) => { const f = basket(k[1]!); return (w) => f(w[0]!, w[1]!); }],
      ],
      rules: [
        [/^Together, (.+) cost \$(\d+)\.$/, (k) => { const f = basket(k[1]!); return (w) => f(w[0]!, w[1]!) === n(k[2]); }],
        [/^Each (.+) costs \$(\d+) more than each (.+)\.$/, (k) => (w) => w[is(k[1]!)]! === w[is(k[3]!)]! + n(k[2])],
        [/^Each (.+) costs (\d+) times as much as each (.+)\.$/, (k) => (w) => w[is(k[1]!)]! === w[is(k[3]!)]! * n(k[2])],
        [/^Each (.+) costs \$(\d+)\.$/, (k) => (w) => w[is(k[1]!)] === n(k[2])],
        [/^If each (.+) cost \$(\d+) more and each (.+) cost \$(\d+) less, (.+) would cost \$(\d+)\.$/, (k) => {
          const f = basket(k[5]!);
          if (is(k[1]!) !== 0 || is(k[3]!) !== 1) throw new Unreadable('articles inversés');
          return (w) => f(w[0]! + n(k[2]), w[1]! - n(k[4])) === n(k[6]);
        }],
        [/^If the two prices were swapped, (.+) would cost \$(\d+) (less|more)\.$/, (k) => {
          const f = basket(k[1]!);
          return (w) => f(w[1]!, w[0]!) - f(w[0]!, w[1]!) === n(k[2]) * (k[3] === 'more' ? 1 : -1);
        }],
        [/^The total cost of (.+) is less than \$(\d+)\.$/, (k) => { const f = basket(k[1]!); return (w) => f(w[0]!, w[1]!) < n(k[2]); }],
      ],
    };
  }

  // Hausse en pourcentage ----------------------------------------------------
  if (/cost \$x\. In 2025, it cost \$y, where x and y are integers and 0 < x < y/.test(stem))
    return {
      box: [[1, 320], [1, 320]],
      keep: (w) => w[0]! < w[1]!,
      ask: [
        [/By what percent did the price increase from 2024 to 2025\?$/, () => (w) => (w[1]! - w[0]!) / w[0]!],
        [/What is the value of (x|y)\?$/, (k) => (w) => w[k[1] === 'x' ? 0 : 1]!],
        [/percent increase in the price from 2024 to 2025 greater than (\d+)%\?$/, (k) => (w) => (100 * (w[1]! - w[0]!)) / w[0]! > n(k[1]) + 1e-9],
      ],
      rules: [
        [/^The price increased by \$(\d+)\.$/, (k) => (w) => w[1]! === w[0]! + n(k[1])],
        [/^The (2024|2025) price was \$(\d+)\.$/, (k) => (w) => w[k[1] === '2024' ? 0 : 1] === n(k[2])],
        [/^The 2025 price was (\d+)% of the 2024 price\.$/, (k) => (w) => near(w[1]!, (w[0]! * n(k[1])) / 100)],
        [/^The sum of the 2024 price and the 2025 price was \$(\d+)\.$/, (k) => (w) => w[0]! + w[1]! === n(k[1])],
        [/^The increase was equal to (\d+)\/(\d+) of the 2025 price\.$/, (k) => (w) => near(w[1]! - w[0]!, (w[1]! * n(k[1])) / n(k[2]))],
        [/^If the price had increased by twice as many dollars, the 2025 price would have been (\d+)% of the 2024 price\.$/, (k) => (w) => near(w[0]! + 2 * (w[1]! - w[0]!), (w[0]! * n(k[1])) / 100)],
        [/^The increase was greater than \$(\d+), and the 2024 price was less than \$(\d+)\.$/, (k) => (w) => w[1]! - w[0]! > n(k[1]) && w[0]! < n(k[2])],
        [/^If the price increases by the same percent from 2025 to 2026, the 2026 price will be \$(\d+)\.$/, (k) => (w) => near((w[1]! * w[1]!) / w[0]!, n(k[1]))],
      ],
    };

  // Rapports -----------------------------------------------------------------
  if ((m = /contains a (\w+) and b (\w+), where a and b are positive integers, and nothing else/.exec(stem))) {
    const names = [m[1]!, m[2]!];
    const is = (w: string) => {
      const i = names.indexOf(w);
      if (i < 0) throw new Unreadable(`groupe inconnu : ${w}`);
      return i;
    };
    const both = (x: string, y: string) => {
      if (is(x) !== 0 || is(y) !== 1) throw new Unreadable('ordre des groupes');
    };
    return {
      box: [[1, 200], [1, 200]],
      ask: [
        [/What is the value of a\?$/, () => (w) => w[0]!],
        [/What is the value of a \+ b\?$/, () => (w) => w[0]! + w[1]!],
        [/What is the ratio of a to b\?$/, () => (w) => w[0]! / w[1]!],
        [/Is a greater than b\?$/, () => (w) => w[0]! > w[1]!],
        [/What percent of a \+ b is a\?$/, () => (w) => (100 * w[0]!) / (w[0]! + w[1]!)],
      ],
      rules: [
        [/^The total number of (\w+) and (\w+) is (\d+)\.$/, (k) => (both(k[1]!, k[2]!), (w) => w[0]! + w[1]! === n(k[3]))],
        [/^There are (\d+) more (\w+) than (\w+)\.$/, (k) => (w) => w[is(k[2]!)]! - w[is(k[3]!)]! === n(k[1])],
        [/^The ratio of a to b is (\d+) to (\d+)\.$/, (k) => (w) => near(w[0]! / w[1]!, n(k[1]) / n(k[2]))],
        [/^The total number of (\w+) and (\w+) is greater than (\d+) and less than (\d+)\.$/, (k) => (w) => w[0]! + w[1]! > n(k[3]) && w[0]! + w[1]! < n(k[4])],
        [/^The number of (\w+) is a multiple of (\d+), and the number of (\w+) is (\d+)\.$/, (k) => (w) => w[is(k[1]!)]! % n(k[2]) === 0 && w[is(k[3]!)] === n(k[4])],
        [/^Exactly ([\d.]+)% of the total are (\w+)\.$/, (k) => (w) => near(w[is(k[2]!)]! / (w[0]! + w[1]!), n(k[1]) / 100)],
        [/^If (\d+) (\w+) were added, the ratio of (\w+) to (\w+) would be (\d+) to (\d+)\.$/, (k) => (both(k[2]!, k[4]!), (w) => near((w[0]! + n(k[1])) / w[1]!, n(k[5]) / n(k[6])))],
        [/^If (\d+) of the (\w+) were replaced by (\w+), there would be as many (\w+) as (\w+)\.$/, (k) => (w) => w[is(k[2]!)]! - n(k[1]) === w[is(k[3]!)]! + n(k[1])],
        [/^If the number of (\w+) doubled and the number of (\w+) did not change, the total would increase by ([\d.]+)%\.$/, (k) => (both(k[1]!, k[2]!), (w) => near((2 * w[0]! + w[1]!) / (w[0]! + w[1]!), 1 + n(k[3]) / 100))],
        [/^If the number of (\w+) and the number of (\w+) both increased by (\d+), their ratio would be (\d+) to (\d+)\.$/, (k) => (both(k[1]!, k[2]!), (w) => near((w[0]! + n(k[3])) / (w[1]! + n(k[3])), n(k[4]) / n(k[5])))],
      ],
    };
  }

  // Moyennes de trois nombres ------------------------------------------------
  if (/ x, y, and z \w+, respectively, where x, y, and z are positive integers/.test(stem)) {
    const at = (v: string) => 'xyz'.indexOf(v);
    const mean = (w: W) => (w[0]! + w[1]! + w[2]!) / 3;
    return {
      box: [[1, 40], [1, 40], [1, 40]],
      ask: [
        [/What is the average \(arithmetic mean\) of x, y, and z\?$/, () => mean],
        [/What is the value of x \+ y \+ z\?$/, () => (w) => w[0]! + w[1]! + w[2]!],
        [/Is the average \(arithmetic mean\) of x, y, and z greater than (\d+)\?$/, (k) => (w) => mean(w) > n(k[1]) + 1e-9],
        [/Is y equal to the average \(arithmetic mean\) of x, y, and z\?$/, () => (w) => near(mean(w), w[1]!)],
      ],
      rules: [
        [/^([xyz]) \+ ([xyz]) = (\d+)$/, (k) => (w) => w[at(k[1]!)]! + w[at(k[2]!)]! === n(k[3])],
        [/^([xyz]) = (\d+)$/, (k) => (w) => w[at(k[1]!)] === n(k[2])],
        [/^The average \(arithmetic mean\) of x and y is ([\d.]+)\.$/, (k) => (w) => near((w[0]! + w[1]!) / 2, n(k[1]))],
        [/^x, y, and z are all greater than (\d+)\.$/, (k) => (w) => Math.min(...w) > n(k[1])],
        [/^If each of the three numbers were increased by (\d+), their sum would be (\d+)\.$/, (k) => (w) => w.reduce((t, v) => t + v + n(k[1]), 0) === n(k[2])],
        [/^2x \+ y = (\d+) and y \+ 2z = (\d+)$/, (k) => (w) => w[0]! * 2 + w[1]! === n(k[1]) && w[1]! + w[2]! * 2 === n(k[2])],
        [/^([xy]) exceeds ([xy]) by (\d+), and ([yz]) exceeds ([yz]) by (\d+)\.$/, (k) => (w) => w[at(k[1]!)]! === w[at(k[2]!)]! + n(k[3]) && w[at(k[4]!)]! === w[at(k[5]!)]! + n(k[6])],
        [/^The average \(arithmetic mean\) of x and y is ([\d.]+), and the average of y and z is ([\d.]+)\.$/, (k) => (w) => near((w[0]! + w[1]!) / 2, n(k[1])) && near((w[1]! + w[2]!) / 2, n(k[2]))],
        [/^If z were replaced by (\d+), the average \(arithmetic mean\) of the three numbers would be (\d+)\.$/, (k) => (w) => near((w[0]! + w[1]! + n(k[1])) / 3, n(k[2]))],
      ],
    };
  }

  // Frais fixe + variable ----------------------------------------------------
  if ((m = /fixed fee of \$(\d+) per month plus \$(\d+) for each .+ Lena paid for g .+, where g is a positive integer/.exec(stem))) {
    const [F, c] = [n(m[1]), n(m[2])];
    const bill = (g: number) => F + c * g;
    const cmp = (word: string, a: number, b: number) => (word === 'greater' ? a > b + 1e-9 : a < b - 1e-9);
    return {
      box: [[1, 2000]],
      ask: [
        [/Was Lena's bill for last month greater than \$(\d+)\?$/, (k) => (w) => bill(w[0]!) > n(k[1])],
        [/What is the value of g\?$/, () => (w) => w[0]!],
      ],
      rules: [
        [/^g is (greater|less) than (\d+)\.$/, (k) => (w) => cmp(k[1]!, w[0]!, n(k[2]))],
        [/^Lena's bill was (greater|less) than \$(\d+)\.$/, (k) => (w) => cmp(k[1]!, bill(w[0]!), n(k[2]))],
        [/^With (\d+) more .+, Lena's bill would have been \$(\d+)\.$/, (k) => (w) => bill(w[0]! + n(k[1])) === n(k[2])],
        [/^With (\d+) more .+, Lena's bill would have been greater than \$(\d+)\.$/, (k) => (w) => bill(w[0]! + n(k[1])) > n(k[2])],
        [/^g is a multiple of (\d+)\.$/, (k) => (w) => w[0]! % n(k[1]) === 0],
        [/^Lena's bill divided by g is (greater|less) than \$(\d+)\.$/, (k) => (w) => cmp(k[1]!, bill(w[0]!) / w[0]!, n(k[2]))],
        [/^If g had been twice as large, Lena's bill would have been \$(\d+) greater\.$/, (k) => (w) => bill(2 * w[0]!) - bill(w[0]!) === n(k[1])],
      ],
    };
  }

  // Divisibilité -------------------------------------------------------------
  if (/^A warehouse has n \w+, where n is a positive integer/.test(stem))
    return {
      box: [[1, 3600]],
      ask: [
        [/of exactly (\d+) \w+ each, with none left over\?$/, (k) => (w) => w[0]! % n(k[1]) === 0],
        [/What is the value of n\?$/, () => (w) => w[0]!],
        [/What is the remainder when n is divided by (\d+)\?$/, (k) => (w) => w[0]! % n(k[1])],
      ],
      rules: [
        [/^n is divisible by (\d+)\.$/, (k) => (w) => w[0]! % n(k[1]) === 0],
        [/^When n is divided by (\d+), the remainder is (\d+)\.$/, (k) => (w) => (w[0]! - n(k[2])) % n(k[1]) === 0 && n(k[2]) < n(k[1])],
        [/^n is greater than (\d+) and less than (\d+)\.$/, (k) => (w) => w[0]! > n(k[1]) && w[0]! < n(k[2])],
        [/^If (\d+) more \w+ arrived, the total would be divisible by (\d+)\.$/, (k) => (w) => (w[0]! + n(k[1])) % n(k[2]) === 0],
        [/^(\d+)n is divisible by (\d+)\.$/, (k) => (w) => (n(k[1]) * w[0]!) % n(k[2]) === 0],
        [/^n is divisible by both (\d+) and (\d+)\.$/, (k) => (w) => w[0]! % n(k[1]) === 0 && w[0]! % n(k[2]) === 0],
        [/^n² is divisible by (\d+)\.$/, (k) => (w) => (w[0]! * w[0]!) % n(k[1]) === 0],
      ],
    };

  // Signes -------------------------------------------------------------------
  if (/^x and y are nonzero integers\./.test(stem)) {
    /** Expressions admises, écrites comme à l'écran. */
    const EXPR: Record<string, (x: number, y: number) => number> = {
      x: (x) => x,
      y: (_, y) => y,
      xy: (x, y) => x * y,
      'x + y': (x, y) => x + y,
      'x − y': (x, y) => x - y,
      'x²y': (x, y) => x * x * y,
      'xy³': (x, y) => x * y ** 3,
      'x²': (x) => x * x,
      'y²': (_, y) => y * y,
      'x³': (x) => x ** 3,
      'y³': (_, y) => y ** 3,
      'x/y': (x, y) => x / y,
      '(x + y)(x − y)': (x, y) => x * x - y * y,
      '|x|': (x) => Math.abs(x),
      '|y|': (_, y) => Math.abs(y),
    };
    const ev = (s: string) => {
      if (/^\d+$/.test(s)) return () => n(s);
      const f = EXPR[s];
      if (!f) throw new Unreadable(`expression inconnue : ${s}`);
      return f;
    };
    const compare = (k: string[]): Pred => {
      const [a, b] = [ev(k[1]!), ev(k[3]!)];
      return k[2] === '>' ? (w) => a(w[0]!, w[1]!) > b(w[0]!, w[1]!) : (w) => a(w[0]!, w[1]!) < b(w[0]!, w[1]!);
    };
    return {
      box: [[-40, 40], [-40, 40]],
      keep: (w) => w[0] !== 0 && w[1] !== 0,
      ask: [[/ Is (.+) (>) (.+)\?$/, compare]],
      rules: [
        [/^y = x (\+|−) (\d+)$/, (k) => (w) => w[1]! === w[0]! + (k[1] === '+' ? 1 : -1) * n(k[2])],
        [/^(.+) ([<>]) (.+)$/, compare],
      ],
    };
  }

  // Vitesse ------------------------------------------------------------------
  if (/constant speed of v kilometers per hour for t hours, where v and t are positive integers/.test(stem))
    return {
      box: [[1, 1000], [1, 70]],
      ask: [
        [/How many kilometers did the \w+ travel\?$/, () => (w) => w[0]! * w[1]!],
        [/What is the value of (v|t)\?$/, (k) => (w) => w[k[1] === 'v' ? 0 : 1]!],
        [/Did the trip last more than (\d+) hours\?$/, (k) => (w) => w[1]! > n(k[1])],
      ],
      rules: [
        [/^The trip lasted (\d+) hours\.$/, (k) => (w) => w[1] === n(k[1])],
        [/^The total distance was (\d+) kilometers\.$/, (k) => (w) => w[0]! * w[1]! === n(k[1])],
        [/^In the first (\d+) hours, the \w+ covered (\d+) kilometers\.$/, (k) => (w) => w[1]! >= n(k[1]) && w[0]! * n(k[1]) === n(k[2])],
        [/^The \w+ covered more than (\d+) kilometers at a speed of less than (\d+) kilometers per hour\.$/, (k) => (w) => w[0]! * w[1]! > n(k[1]) && w[0]! < n(k[2])],
        [/^If the speed had been (\d+) kilometers per hour greater, the \w+ would have covered (\d+) more kilometers in the same time\.$/, (k) => (w) => (w[0]! + n(k[1])) * w[1]! - w[0]! * w[1]! === n(k[2])],
        [/^If the trip had lasted 1 hour more at the same speed, the \w+ would have covered (\d+) kilometers\.$/, (k) => (w) => w[0]! * w[1]! + w[0]! === n(k[1])],
        [/^To cover the same distance in 1 hour less, the speed would have had to be (\d+) kilometers per hour greater\.$/, (k) => (w) => w[1]! > 1 && near((w[0]! * w[1]!) / (w[1]! - 1), w[0]! + n(k[1]))],
        [/^At twice the speed, the same distance would have taken ([\d.]+) hours less\.$/, (k) => (w) => near(w[1]! - (w[0]! * w[1]!) / (2 * w[0]!), n(k[1]))],
      ],
    };

  // Ensembles qui se recoupent -------------------------------------------------
  if ((m = /^Of (\d+) \w+, some (.+), some (.+), some do both, and some do neither\./.exec(stem))) {
    const N = n(m[1]);
    const names = [m[2]!, m[3]!];
    // w = [inscrits en A, inscrits en B, les deux] : autre paramétrage que le générateur.
    const is = (s: string) => {
      const i = names.indexOf(s);
      if (i < 0) throw new Unreadable(`groupe inconnu : ${s}`);
      return i;
    };
    const neither = (w: W) => N - (w[0]! + w[1]! - w[2]!);
    const one = (w: W) => w[0]! + w[1]! - 2 * w[2]!;
    return {
      box: [[1, N], [1, N], [1, N]],
      keep: (w) => w[2]! <= w[0]! && w[2]! <= w[1]! && neither(w) >= 1,
      ask: [
        [/How many of the \w+ do both\?$/, () => (w) => w[2]!],
        [/How many of the \w+ do neither\?$/, () => neither],
        [/How many of the \w+ do exactly one of the two\?$/, () => one],
      ],
      rules: [
        [/^(\d+) of the \w+ do both\.$/, (k) => (w) => w[2] === n(k[1])],
        [/^(\d+) of the \w+ do neither\.$/, (k) => (w) => neither(w) === n(k[1])],
        [/^(\d+) of the \w+ do at least one of the two\.$/, (k) => (w) => N - neither(w) === n(k[1])],
        [/^(\d+) of the \w+ do exactly one of the two\.$/, (k) => (w) => one(w) === n(k[1])],
        [/^(\d+) of the \w+ (.+) but do not (.+), and (\d+) of the \w+ do either both or neither\.$/, (k) => {
          if (is(k[2]!) !== 0 || is(k[3]!) !== 1) throw new Unreadable('ordre des groupes');
          return (w) => w[0]! - w[2]! === n(k[1]) && w[2]! + neither(w) === n(k[4]);
        }],
        [/^(\d+) of the \w+ (.+), and (\d+) (.+)\.$/, (k) => (w) => w[is(k[2]!)] === n(k[1]) && w[is(k[4]!)] === n(k[3])],
        [/^(\d+) of the \w+ (.+)\.$/, (k) => (w) => w[is(k[2]!)] === n(k[1])],
        [/^The number who (.+) is (\d+) (more|less) than the number who (.+)\.$/, (k) => (w) => w[is(k[1]!)]! - w[is(k[4]!)]! === n(k[2]) * (k[3] === 'more' ? 1 : -1)],
        [/^The number who (.+) plus the number who (.+) is (\d+)\.$/, (k) => (w) => w[is(k[1]!)]! + w[is(k[2]!)]! === n(k[3])],
        [/^The number who (.+) is (\d+) times the number who do both, and (\d+) of the \w+ (.+)\.$/, (k) => (w) => w[is(k[1]!)]! === n(k[2]) * w[2]! && w[is(k[4]!)] === n(k[3])],
      ],
    };
  }

  // Chiffres d'un entier ------------------------------------------------------
  if (/two-digit integer N, with tens digit t and units digit u, both nonzero/.test(stem)) {
    // Une seule variable, N : autre énumération que le générateur.
    const t = (w: W) => Math.floor(w[0]! / 10);
    const u = (w: W) => w[0]! % 10;
    const rev = (w: W) => Number([...String(w[0])].reverse().join(''));
    return {
      box: [[10, 99]],
      keep: (w) => u(w) !== 0,
      ask: [
        [/What is the value of N\?$/, () => (w) => w[0]!],
        [/Is t greater than u\?$/, () => (w) => t(w) > u(w)],
        [/Is N divisible by (\d+)\?$/, (k) => (w) => w[0]! % n(k[1]) === 0],
        [/Is N even\?$/, () => (w) => w[0]! % 2 === 0],
      ],
      rules: [
        [/^t \+ u = (\d+)$/, (k) => (w) => t(w) + u(w) === n(k[1])],
        [/^t − u = (\d+)$/, (k) => (w) => t(w) - u(w) === n(k[1])],
        [/^u − t = (\d+)$/, (k) => (w) => u(w) - t(w) === n(k[1])],
        [/^tu = (\d+)$/, (k) => (w) => t(w) * u(w) === n(k[1])],
        [/^(\d?)u = (\d?)t$/, (k) => (w) => n(k[1] || '1') * u(w) === n(k[2] || '1') * t(w)],
        [/^N is greater than (\d+)\.$/, (k) => (w) => w[0]! > n(k[1])],
        [/^N is divisible by (\d+)\.$/, (k) => (w) => w[0]! % n(k[1]) === 0],
        [/^If the digits were reversed, the new integer would be (\d+) (greater|less) than N\.$/, (k) => (w) => rev(w) - w[0]! === n(k[1]) * (k[2] === 'greater' ? 1 : -1)],
        [/^N is the square of an integer\.$/, () => (w) => [4, 5, 6, 7, 8, 9].some((v) => v * v === w[0])],
        [/^N is a prime number\.$/, () => (w) => [2, 3, 5, 7].every((p) => w[0]! % p !== 0)],
        [/^The sum of N and the integer obtained by reversing its digits is (\d+)\.$/, (k) => (w) => w[0]! + rev(w) === n(k[1])],
      ],
    };
  }

  // Médiane et étendue --------------------------------------------------------
  if ((m = /in a list are (\d+), (\d+), (\d+), x, and y, where x and y are positive integers/.exec(stem))) {
    const known = [n(m[1]), n(m[2]), n(m[3])];
    const five = (w: W) => [...known, ...w].sort((a, b) => a - b);
    const at = (v: string) => (v === 'x' ? 0 : 1);
    const cmp = (word: string, a: number, b: number) => (word === 'greater' ? a > b : a < b);
    return {
      // « xy = 209 » autorise x = 1 et y = 209 : 20 × 20 est le plus grand produit écrit.
      box: [[1, 400], [1, 400]],
      ask: [
        [/What is the median of the five numbers\?$/, () => (w) => five(w)[2]!],
        [/Is the median of the five numbers greater than (\d+)\?$/, (k) => (w) => five(w)[2]! > n(k[1])],
        [/What is the range of the five numbers\?$/, () => (w) => five(w)[4]! - five(w)[0]!],
      ],
      rules: [
        [/^(x|y) is (greater|less) than (\d+)\.$/, (k) => (w) => cmp(k[2]!, w[at(k[1]!)]!, n(k[3]))],
        [/^x \+ y = (\d+)$/, (k) => (w) => w[0]! + w[1]! === n(k[1])],
        [/^x = (\d+)$/, (k) => (w) => w[0] === n(k[1])],
        [/^xy = (\d+)$/, (k) => (w) => w[0]! * w[1]! === n(k[1])],
        [/^The average \(arithmetic mean\) of the five numbers is (\d+)\.$/, (k) => (w) => five(w).reduce((a, b) => a + b, 0) === 5 * n(k[1])],
        [/^The positive difference between x and y is (\d+)\.$/, (k) => (w) => Math.max(...w) - Math.min(...w) === n(k[1])],
        [/^x and y are both (greater|less) than (\d+)\.$/, (k) => (w) => w.every((v) => cmp(k[1]!, v, n(k[2])))],
        [/^The product \(x − (\d+)\)\(y − (\d+)\) is negative\.$/, (k) => (w) => (w[0]! - n(k[1])) * (w[1]! - n(k[2])) < 0],
      ],
    };
  }

  // Moyennes pondérées ----------------------------------------------------------
  if ((m = /test score is (\d+) for the m \w+ in (.+) and (\d+) for the n \w+ in (.+), where m and n are positive integers/.exec(stem))) {
    const [p, A, q, B] = [n(m[1]), m[2]!, n(m[3]), m[4]!];
    const order = (x: string, y: string) => {
      if (x !== A || y !== B) throw new Unreadable('ordre des groupes');
    };
    const mean = (w: W) => (p * w[0]! + q * w[1]!) / (w[0]! + w[1]!);
    return {
      box: [[1, 170], [1, 170]],
      ask: [
        [/What is the average \(arithmetic mean\) score of all the \w+ in the two groups combined\?$/, () => mean],
        [/Is the average \(arithmetic mean\) score of all the \w+ in the two groups combined greater than ([\d.]+)\?$/, (k) => (w) => mean(w) > n(k[1]) + 1e-9],
        [/What is the value of n\?$/, () => (w) => w[1]!],
      ],
      rules: [
        [/^m \+ n = (\d+)$/, (k) => (w) => w[0]! + w[1]! === n(k[1])],
        [/^m > n$/, () => (w) => w[0]! > w[1]!],
        [/^n > m$/, () => (w) => w[1]! > w[0]!],
        [/^The ratio of m to n is (\d+) to (\d+)\.$/, (k) => (w) => near(w[0]! / w[1]!, n(k[1]) / n(k[2]))],
        [/^m = (\d+)$/, (k) => (w) => w[0] === n(k[1])],
        [/^m − n = (\d+)$/, (k) => (w) => w[0]! - w[1]! === n(k[1])],
        [/^n − m = (\d+)$/, (k) => (w) => w[1]! - w[0]! === n(k[1])],
        [/^The sum of the scores of all the \w+ in the two groups is ([\d,]+)\.$/, (k) => (w) => p * w[0]! + q * w[1]! === n(k[1])],
        [/^The combined average would be ([\d.]+) if both groups were twice as large, with the same average in each group\.$/, (k) => (w) => near(mean([2 * w[0]!, 2 * w[1]!]), n(k[1]))],
        [/^If (\d+) more \w+ joined (.+), the ratio of the number in (.+) to the number in (.+) would be (\d+) to (\d+)\.$/, (k) => (order(k[2]!, k[4]!), order(k[3]!, k[4]!), (w) => near((w[0]! + n(k[1])) / w[1]!, n(k[5]) / n(k[6])))],
        [/^If (\d+) \w+ moved from (.+) to (.+), the two groups would have the same number of \w+\.$/, (k) => {
          const from = k[2] === A && k[3] === B ? 0 : k[2] === B && k[3] === A ? 1 : -1;
          if (from < 0) throw new Unreadable('groupes inconnus');
          return (w) => w[from]! - n(k[1]) === w[1 - from]! + n(k[1]);
        }],
      ],
    };
  }
  throw new Unreadable(`énoncé illisible : ${stem}`);
}

function match<T>(rules: Array<[RegExp, (m: string[]) => T]>, text: string): T {
  for (const [re, make] of rules) {
    const m = re.exec(text);
    if (m) return make([...m]);
  }
  throw new Unreadable(`phrase illisible : ${text}`);
}

/** Relit la question affichée et retrouve la bonne option ; `widen` élargit encore le domaine (tests). */
export function checkDS(q: Pick<DSQuestion, 'stem' | 'statements' | 'answer'>, widen = 1): { ok: boolean; found: number | null; issue: string } {
  try {
    const rd = read(q.stem);
    const ask = match(rd.ask, q.stem);
    const [p1, p2] = q.statements.map((s) => match(rd.rules, s)) as [Pred, Pred];
    // Réponses vues : sous (1), sous (2), sous les deux. Deux réponses différentes suffisent pour conclure.
    const seen: Array<{ v: number | boolean | null; many: boolean }> = [0, 1, 2].map(() => ({ v: null, many: false }));
    const note = (k: number, v: number | boolean) => {
      const s = seen[k]!;
      if (s.v === null) s.v = v;
      else if (typeof v === 'number' ? !near(v, s.v as number) : v !== s.v) s.many = true;
    };
    // Chiffres, ensembles et triplets : domaine déjà complet (total ou somme donnés).
    const scale = rd.box.length === 3 || /two-digit/.test(q.stem) ? 1 : widen;
    const w = rd.box.map(([lo]) => lo);
    const walk = (i: number) => {
      if (i === rd.box.length) {
        if (rd.keep && !rd.keep(w)) return;
        const [a, b] = [p1(w), p2(w)];
        if (!a && !b) return;
        const v = ask(w);
        if (a) note(0, v);
        if (b) note(1, v);
        if (a && b) note(2, v);
        return;
      }
      for (w[i] = rd.box[i]![0]; w[i]! <= rd.box[i]![1] * scale; w[i]!++) walk(i + 1);
    };
    walk(0);
    if (seen[2]!.v === null) return { ok: false, found: null, issue: 'énoncés contradictoires' };
    const [s1, s2, both] = seen.map((s) => !s.many) as [boolean, boolean, boolean];
    const found = s1 && s2 ? 3 : s1 ? 0 : s2 ? 1 : both ? 2 : 4;
    return { ok: found === q.answer, found, issue: found === q.answer ? '' : `relu : ${'ABCDE'[found]}, annoncé : ${'ABCDE'[q.answer]}` };
  } catch (e) {
    if (e instanceof Unreadable) return { ok: false, found: null, issue: e.message };
    throw e;
  }
}
