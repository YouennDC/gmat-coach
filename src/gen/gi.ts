// Résolveur, outils communs et versions 1 à 3 (figées, pour rejouer les questions déjà faites).
// Les nouvelles questions viennent de gi4.ts.
//
// Graphics Interpretation : un graphique SVG (barres, barres empilées, courbes, nuage, camembert) et
// deux menus déroulants, sans point partiel. Chaque menu porte une spécification exécutable que le
// résolveur indépendant (solveGI) réévalue sur les données tracées, avec une tolérance de lecture.
//
// Réponse unique garantie par construction ET vérifiée :
//  - comptages : aucun point à moins d'une tolérance de lecture du seuil ;
//  - « approximately » : l'espacement des options s'adapte à l'incertitude de lecture, et la bonne
//    option doit rester la plus proche avec une avance ≥ 2 × cette incertitude (sinon le distracteur
//    est écarté) ;
//  - sommet d'une courbe : écart ≥ 2 tolérances avec le deuxième point ;
//  - sens d'une relation : |r| ≥ 0,6 (positive/négative) ou ≤ 0,15 (pas de relation nette).

import { derive, rng, type Rng } from './rng.ts';
import type { Chart, ChartType, GIBlank, GIExpr, GIQuestion, GISpec, NamedError } from './types.ts';

/**
 * v2 (4/12) : distracteur « units » rétabli.
 * v3 (27/12) : la bonne option d'un menu « approximately » reste proche de la vraie valeur, les menus
 * illisibles sont écartés et les points d'un nuage ne se superposent plus.
 * Les identifiants v1 et v2 restent rejouables à l'identique.
 */
const LAST_FROZEN = 3;
/** v3 : écart relatif maximal entre la bonne option et la vraie valeur. */
export const MAX_OPTION_ERROR = 0.1;
/** v3 : au-delà de cette incertitude de lecture (relative), la valeur ne se lit pas sur le graphique. */
export const MAX_READ_ERROR = 0.5;
const EPS = 1e-9;

/** Compteur des causes de rejet (diagnostic et tests de qualité des modèles). */
const DIAG = new Map<string, number>();
const reject = (why: string): null => {
  DIAG.set(why, (DIAG.get(why) ?? 0) + 1);
  return null;
};
export function giDiagnostics(): Record<string, number> {
  const out = Object.fromEntries(DIAG);
  DIAG.clear();
  return out;
}

export const INSTRUCTIONS = 'Select the option from each drop-down menu that best completes each statement based on the information in the graph.';

// ---------------------------------------------------------------------------
// Contextes (santé, éducation, environnement, sciences, économie)
// ---------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug'];
const BAR: Array<{ id: string; title: string; cats: string[]; series: string[]; what: string; base: string; catWord: string }> = [
  { id: 'admissions', title: 'Hospital admissions by month', cats: MONTHS, series: ['Emergency', 'Planned'], what: 'admissions', base: 'patients', catWord: 'months' },
  { id: 'recycling', title: 'Material recycled by district', cats: ['North', 'South', 'East', 'West', 'Center', 'Harbor', 'Hills', 'Lakes'], series: ['Paper', 'Plastic'], what: 'material recycled', base: 'tons', catWord: 'districts' },
  { id: 'applications', title: 'Applications received by program', cats: ['Biology', 'Chemistry', 'Economics', 'History', 'Law', 'Medicine', 'Physics', 'Design'], series: ['Domestic', 'International'], what: 'applications', base: 'applications', catWord: 'programs' },
  { id: 'sales', title: 'Units sold by product line', cats: ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta'], series: ['Online', 'In store'], what: 'units sold', base: 'units', catWord: 'product lines' },
  { id: 'experiments', title: 'Experiments completed by laboratory', cats: ['Lab A', 'Lab B', 'Lab C', 'Lab D', 'Lab E', 'Lab F', 'Lab G', 'Lab H'], series: ['Successful', 'Inconclusive'], what: 'experiments', base: 'experiments', catWord: 'laboratories' },
];
const STACK: Array<{ id: string; title: string; cats: string[]; comps: string[]; what: string; base: string }> = [
  { id: 'energy', title: 'Renewable electricity generation by country', cats: ['Arland', 'Belmar', 'Corvia', 'Dravos', 'Estria', 'Fenlow'], comps: ['Solar', 'Wind', 'Hydro'], what: 'renewable generation', base: 'gigawatt-hours' },
  { id: 'enrollment', title: 'Student enrollment by region and level', cats: ['North', 'South', 'East', 'West', 'Central', 'Coast'], comps: ['Primary', 'Secondary', 'Tertiary'], what: 'enrollment', base: 'students' },
  { id: 'revenue', title: 'Revenue by segment and quarter', cats: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'], comps: ['Hardware', 'Software', 'Services'], what: 'revenue', base: 'dollars' },
];
const LINE: Array<{ id: string; title: string; series: string[]; what: string; base: string }> = [
  { id: 'park', title: 'Annual visitors to two national parks', series: ['Park A', 'Park B'], what: 'visitors', base: 'visitors' },
  { id: 'clinic', title: 'Patients treated each year at two clinics', series: ['Clinic East', 'Clinic West'], what: 'patients treated', base: 'patients' },
  { id: 'emissions', title: 'Carbon emissions of two plants', series: ['Plant 1', 'Plant 2'], what: 'emissions', base: 'tons of CO₂' },
  { id: 'online', title: 'Online orders of two retailers', series: ['Retailer X', 'Retailer Y'], what: 'orders', base: 'orders' },
];
// Bornes choisies pour que chaque graduation (5 en x, 6 en y) et chaque quart de graduation tombent juste.
const SCATTER: Array<{ id: string; title: string; x: string; y: string; xr: [number, number]; yr: [number, number] }> = [
  { id: 'study', title: 'Weekly study hours and exam score of students', x: 'Study hours per week', y: 'Exam score', xr: [0, 20], yr: [40, 100] },
  { id: 'ads', title: 'Advertising spending and sales of stores', x: 'Advertising ($ thousands)', y: 'Sales ($ thousands)', xr: [0, 50], yr: [100, 400] },
  { id: 'rain', title: 'Rainfall and crop yield of fields', x: 'Rainfall (mm)', y: 'Yield (t/ha)', xr: [200, 800], yr: [2, 14] },
  { id: 'beds', title: 'Size and average stay of hospitals', x: 'Beds', y: 'Average stay (days)', xr: [100, 600], yr: [2, 14] },
  { id: 'altitude', title: 'Altitude and average temperature of towns', x: 'Altitude (m)', y: 'Average temperature (°C)', xr: [0, 2000], yr: [0, 30] },
];
export const PIE: Array<{ id: string; title: string; slices: string[]; base: string }> = [
  { id: 'budget', title: 'City budget allocation', slices: ['Education', 'Health', 'Transport', 'Housing', 'Parks', 'Safety'], base: 'millions of dollars' },
  { id: 'land', title: 'Land use in a county', slices: ['Farmland', 'Forest', 'Urban', 'Wetland', 'Grassland', 'Water'], base: 'square kilometers' },
  { id: 'survey', title: 'Preferred commuting mode in a survey', slices: ['Car', 'Bus', 'Train', 'Bicycle', 'Walking', 'Other'], base: 'respondents' },
  { id: 'species', title: 'Bird sightings in a reserve', slices: ['Waders', 'Raptors', 'Songbirds', 'Waterfowl', 'Seabirds', 'Other'], base: 'sightings' },
];

const YEARS = (n: number, start: number) => Array.from({ length: n }, (_, i) => String(start + i));
export const fmtN = (x: number, d = 0) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const pct = (x: number) => `${fmtN(x)}%`;
const snap = (x: number, s: number) => Math.round(x / s) * s;
export const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Tolérance de lecture : valeurs sur les graduations (niv. 1), à mi-graduation (2), au cinquième ensuite. */
const readTolFor = (step: number, level: number) => (level <= 1 ? step / 10 : level === 2 ? step / 8 : step / 4);
const valueSnap = (step: number, level: number) => (level <= 1 ? step : level === 2 ? step / 2 : step / 5);

// ---------------------------------------------------------------------------
// Résolveur indépendant
// ---------------------------------------------------------------------------

export interface GIVerdict {
  /** Valeur vraie (ou index de catégorie) calculée sur les données tracées. */
  value: number;
  /** Incertitude sur cette valeur due à la lecture du graphique. */
  tol: number;
  invalid?: string;
}

function pearson(points: Array<[number, number]>): number {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p[0], 0) / n;
  const my = points.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const [x, y] of points) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}

const tooClose = (v: number, t: number, tol: number) => v === t || Math.abs(v - t) < tol - EPS;

/**
 * v4 : calcule une expression, puis la recalcule en décalant chaque lecture d'une tolérance. La somme
 * des écarts est l'incertitude. Barres empilées : on lit les frontières des segments, pas les segments.
 */
function evalExpr(chart: Chart, expr: GIExpr): GIVerdict {
  const t = chart.labeled ? 0 : chart.readTol;
  const stacked = chart.type === 'stacked';
  const reads = chart.series.map((x, s) => x.values.map((v, c) => (stacked ? chart.series.slice(0, s + 1).reduce((a, y) => a + y.values[c]!, 0) : v)));
  const cell = (s: number, c: number) => reads[s]![c]! - (stacked && s > 0 ? reads[s - 1]![c]! : 0);
  let invalid: string | undefined;
  const chosen = new Map<GIExpr, number>(); // catégorie retenue par « at », fixée sur les vraies valeurs
  const run = (x: GIExpr): number => {
    switch (x.e) {
      case 'cell':
        return cell(x.s, x.c);
      case 'const':
        return x.v;
      case 'at': {
        let c = chosen.get(x);
        if (c === undefined) {
          const totals = chart.categories.map((_, k) => x.by.reduce((a, s) => a + cell(s, k), 0));
          const order = totals.map((v, k) => ({ v, k })).sort((a, b) => (x.dir === 'high' ? b.v - a.v : a.v - b.v));
          if (Math.abs(order[0]!.v - order[1]!.v) < Math.max(2 * t * (stacked ? 1 : x.by.length), EPS) - EPS) invalid = 'extrême trop proche du deuxième';
          c = order[0]!.k;
          chosen.set(x, c);
        }
        return x.s.reduce((a, s) => a + cell(s, c), 0);
      }
      case 'sum':
      case 'mean': {
        const total = x.xs.reduce((a, y) => a + run(y), 0);
        return x.e === 'sum' ? total : total / x.xs.length;
      }
      case 'diff':
        return run(x.a) - run(x.b);
      case 'times':
        return run(x.a) * run(x.b);
      case 'quot':
      case 'growth': {
        const a = run(x.a);
        const b = run(x.b);
        const den = x.e === 'quot' ? b : a;
        if (Math.abs(den) < EPS) {
          invalid = 'division par zéro';
          return 0;
        }
        return x.e === 'quot' ? a / b : ((b - a) / a) * 100;
      }
    }
  };
  const value = run(expr);
  let tol = 0;
  if (t > 0 && !invalid) {
    for (const row of reads) {
      for (let c = 0; c < row.length; c++) {
        const keep = row[c]!;
        row[c] = keep + t;
        const up = Math.abs(run(expr) - value);
        row[c] = keep - t;
        const down = Math.abs(run(expr) - value);
        row[c] = keep;
        tol += Math.max(up, down);
      }
    }
  }
  return { value, tol, ...(invalid ? { invalid } : {}) };
}

export function solveGI(chart: Chart, spec: GISpec): GIVerdict {
  const t = chart.labeled ? 0 : chart.readTol;
  const val = (s: number, c: number) => chart.series[s]!.values[c]!;
  switch (spec.op) {
    case 'ratio': {
      const a = val(...spec.a);
      const b = val(...spec.b);
      const r = (a / b) * 100;
      return { value: r, tol: r * (t / a + t / b) };
    }
    case 'count-above': {
      const vs = chart.series[spec.s]!.values;
      if (vs.some((v) => tooClose(v, spec.t, t))) return { value: 0, tol: 0, invalid: 'valeur trop proche du seuil' };
      return { value: vs.filter((v) => v > spec.t).length, tol: 0 };
    }
    case 'diff-max-min': {
      const vs = chart.series[spec.s]!.values;
      return { value: (Math.max(...vs) - Math.min(...vs)) * spec.mult, tol: 2 * t * spec.mult };
    }
    case 'stack-total': {
      const total = chart.series.reduce((s, x) => s + x.values[spec.c]!, 0);
      return { value: total * spec.mult, tol: t * spec.mult };
    }
    case 'stack-share': {
      const total = chart.series.reduce((s, x) => s + x.values[spec.c]!, 0);
      const v = chart.series[spec.comp]!.values[spec.c]!;
      return { value: (v / total) * 100, tol: 100 * ((2 * t) / total + (v * t) / total ** 2) };
    }
    case 'pct-change': {
      const a = val(spec.s, spec.c1);
      const b = val(spec.s, spec.c2);
      return { value: Math.abs(((b - a) / a) * 100), tol: 100 * (t / a + (b * t) / a ** 2) };
    }
    case 'peak': {
      const vs = chart.series[spec.s]!.values;
      const sorted = [...vs].sort((a, b) => b - a);
      if (sorted[0]! - sorted[1]! < 2 * t - EPS || sorted[0] === sorted[1]) return { value: -1, tol: 0, invalid: 'maximum trop proche du deuxième' };
      return { value: vs.indexOf(sorted[0]!), tol: 0 };
    }
    case 'corr': {
      const r = pearson(chart.points!);
      if (Math.abs(r) < 0.6 && Math.abs(r) > 0.15) return { value: 0, tol: 0, invalid: 'corrélation ambiguë' };
      return { value: Math.abs(r) <= 0.15 ? 0 : Math.sign(r), tol: 0 };
    }
    case 'count-quadrant': {
      const xt = chart.xReadTol ?? 0;
      for (const [x, y] of chart.points!) {
        if (tooClose(x, spec.x, xt) || tooClose(y, spec.y, t)) return { value: 0, tol: 0, invalid: 'point trop proche d’un seuil' };
      }
      return { value: chart.points!.filter(([x, y]) => x > spec.x && y > spec.y).length, tol: 0 };
    }
    case 'pie-share': {
      const vs = chart.series[0]!.values;
      return { value: (vs[spec.i]! / vs.reduce((s, x) => s + x, 0)) * 100, tol: 0 };
    }
    case 'expr': {
      const { value, tol, invalid } = evalExpr(chart, spec.x);
      return { value: spec.abs ? Math.abs(value) : value, tol, ...(invalid ? { invalid } : {}) };
    }
    case 'best': {
      const all = spec.xs.map((x) => evalExpr(chart, x));
      const bad = all.find((v) => v.invalid);
      if (bad) return bad;
      const order = all.map((v, i) => ({ ...v, i })).sort((a, b) => (spec.dir === 'high' ? b.value - a.value : a.value - b.value));
      const gap = Math.abs(order[0]!.value - order[1]!.value);
      if (gap <= EPS || gap < order[0]!.tol + order[1]!.tol - EPS) return { value: -1, tol: 0, invalid: 'extrême trop proche du deuxième' };
      return { value: order[0]!.i + (spec.offset ?? 0), tol: 0 };
    }
    case 'count-more': {
      let n = 0;
      for (const [a, b] of spec.pairs) {
        const d = evalExpr(chart, { e: 'diff', a, b });
        if (d.invalid) return d;
        if (Math.abs(d.value) <= EPS || Math.abs(d.value) < d.tol - EPS) return { value: 0, tol: 0, invalid: 'deux valeurs trop proches' };
        if (d.value > 0) n++;
      }
      return { value: n, tol: 0 };
    }
    case 'cond-share': {
      const pts = chart.points!;
      if (pts.some(([x, y]) => tooClose(x, spec.x, chart.xReadTol ?? 0) || tooClose(y, spec.y, t))) return { value: 0, tol: 0, invalid: 'point trop proche d’un seuil' };
      const share = (side: Array<[number, number]>) => (100 * side.filter(([, y]) => y > spec.y).length) / side.length;
      const right = pts.filter(([x]) => x > spec.x);
      const left = pts.filter(([x]) => x < spec.x);
      if (right.length < 3 || left.length < 3) return { value: 0, tol: 0, invalid: 'trop peu de points d’un côté' };
      return { value: share(right) - (spec.minusLeft ? share(left) : 0), tol: 0 };
    }
    case 'pie-times': {
      const vs = chart.series[0]!.values;
      return { value: vs[spec.i]! / vs[spec.j]!, tol: 0 };
    }
  }
}

/** Avance minimale de la bonne option sur toutes les autres (« approximately »). */
export const closestFloor = (v: GIVerdict) => Math.max(2 * v.tol, Math.abs(v.value) * 0.02, 0.05);

/** Index de la seule option correcte, ou null si la réponse n'est pas unique avec la tolérance de lecture. */
export function uniqueAnswer(b: Pick<GIBlank, 'match' | 'values'>, v: GIVerdict): number | null {
  if (v.invalid) return null;
  if (b.match === 'exact' || b.match === 'category') {
    const idx = b.values.flatMap((x, i) => (x === v.value ? [i] : []));
    return idx.length === 1 ? idx[0]! : null;
  }
  const dist = b.values.map((x) => Math.abs(x - v.value));
  const best = Math.min(...dist);
  const i = dist.indexOf(best);
  const floor = closestFloor(v);
  return dist.every((d, k) => k === i || d - best >= floor - EPS) ? i : null;
}

export function validateGI(q: GIQuestion): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const v3 = Number(q.id.split(':')[2]) >= 3;
  const points = q.chart.points ?? [];
  if (v3 && new Set(points.map(String)).size !== points.length) problems.push('points superposés');
  q.blanks.forEach((b, k) => {
    if (b.options.length < 3 || b.options.length > 5) problems.push(`menu ${k + 1} : 3 à 5 options attendues`);
    if (new Set(b.options).size !== b.options.length || new Set(b.values).size !== b.values.length) problems.push(`menu ${k + 1} : options en double`);
    if (b.errors.length !== b.options.length || b.errors[b.answer] !== null || b.errors.some((e, i) => i !== b.answer && !e)) {
      problems.push(`menu ${k + 1} : chaque mauvaise option doit avoir une erreur nommée`);
    }
    const v = solveGI(q.chart, b.spec);
    if (v.invalid) problems.push(`menu ${k + 1} : ${v.invalid}`);
    const u = uniqueAnswer(b, v);
    if (u === null) problems.push(`menu ${k + 1} : réponse non unique avec la tolérance de lecture`);
    else if (u !== b.answer) problems.push(`menu ${k + 1} : réponse ${b.answer} mais le résolveur trouve ${u}`);
    if (v3 && b.match === 'closest' && Math.abs(b.values[b.answer]! - v.value) > MAX_OPTION_ERROR * v.value + EPS) {
      problems.push(`menu ${k + 1} : bonne option trop éloignée de la vraie valeur`);
    }
  });
  if (q.blanks[0].text === q.blanks[1].text) problems.push('deux menus identiques');
  return { ok: problems.length === 0, problems };
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface Cand {
  v: number;
  err: NamedError | null;
}

/**
 * Version du modèle en cours de génération (v1 rejouée telle quelle pour les identifiants existants).
 * v2 (correction du 4/12) : le distracteur « units » (lecture sans le × 1 000) n'est plus arrondi à
 * l'espacement des options — en v1 il tombait à 0 et disparaissait.
 */
let modelVersion = LAST_FROZEN;

/** 4 options triées : la bonne + 3 distracteurs (les erreurs nommées d'abord). */
export function finalize(correct: number, distractors: Cand[], fmt: (x: number) => string, max = 4) {
  const keys = new Set([fmt(correct)]);
  const chosen: Cand[] = [{ v: correct, err: null }];
  for (const c of distractors) {
    if (chosen.length === max) break;
    if (!Number.isFinite(c.v) || c.v < 0 || keys.has(fmt(c.v))) continue;
    keys.add(fmt(c.v));
    chosen.push(c);
  }
  if (chosen.length < 3) return null;
  chosen.sort((a, b) => a.v - b.v);
  return { options: chosen.map((c) => fmt(c.v)), values: chosen.map((c) => c.v), errors: chosen.map((c) => c.err), answer: chosen.findIndex((c) => c.err === null) };
}

/**
 * Menu « approximately / closest to » : l'espacement g des options (multiple de `unitStep`) est au moins
 * l'avance exigée ; un distracteur trop proche de la vraie valeur est écarté, puis complété par des
 * options plus éloignées (erreur « misread-scale »).
 * v3 : g ne sert plus qu'à espacer les options. La valeur affichée est arrondie à part, au plus grand
 * pas qui la laisse à moins de 5 % de la vraie valeur (`fineStep` au pire).
 */
function closestBlank(text: string, spec: GISpec, chart: Chart, raw: Cand[], fmt: (x: number) => string, unitStep: number, fineStep = unitStep): GIBlank | null {
  const truth = solveGI(chart, spec);
  if (truth.invalid) return reject(`${spec.op} : ${truth.invalid}`);
  if (modelVersion >= 3 && truth.tol > MAX_READ_ERROR * truth.value) return reject(`${spec.op} : valeur trop petite pour être lue`);
  const floor = closestFloor(truth);
  const g = [1, 2, 4, 5, 10, 20, 50, 100].map((k) => k * unitStep).find((x) => x >= floor) ?? 100 * unitStep;
  if (modelVersion >= 3) return closestBlankV3(text, spec, truth, floor, g, raw, fmt, unitStep, fineStep);
  const correct = Math.max(g, Math.round(truth.value / g) * g);
  const dBest = Math.abs(correct - truth.value);
  const far = (v: number) => Math.abs(v - truth.value) - dBest >= floor - EPS;
  // « units » (v2) : la valeur lue sans le × 1 000 garde sa propre précision (sinon elle s'arrondit à 0).
  const keepRaw = (c: Cand) => modelVersion >= 2 && c.err === 'units';
  const named = raw
    .map((c) => ({ v: keepRaw(c) ? Math.round(c.v * 100) / 100 : Math.round(c.v / g) * g, err: c.err }))
    .filter((c) => c.v > 0 && c.v !== correct && far(c.v));
  const fills: Cand[] = [];
  for (let k = 1; k <= 6; k++) for (const sgn of [1, -1]) fills.push({ v: correct + sgn * k * g, err: 'misread-scale' });
  const f = finalize(correct, [...named, ...fills.filter((c) => c.v > 0 && far(c.v))], fmt);
  if (!f) return reject(`${spec.op} : options insuffisantes`);
  const b: GIBlank = { text, spec, match: 'closest', ...f, explanation: '' };
  return uniqueAnswer(b, truth) === b.answer ? b : reject(`${spec.op} : réponse non unique`);
}

export function closestBlankV3(text: string, spec: GISpec, truth: GIVerdict, floor: number, g: number, raw: Cand[], fmt: (x: number) => string, unitStep: number, fineStep: number, limit = Infinity): GIBlank | null {
  // Arrondi décimal final : évite 2.3000000000000003 quand le pas est de 0,1.
  const roundTo = (x: number, u: number) => Math.round(Math.round(x / u) * u * 1e6) / 1e6;
  const steps = [...[10, 5, 1].map((k) => k * unitStep).filter((x) => x <= g), fineStep];
  const u = steps.find((x) => Math.abs(roundTo(truth.value, x) - truth.value) <= 0.05 * truth.value) ?? fineStep;
  const correct = roundTo(truth.value, u);
  if (Math.abs(correct - truth.value) > MAX_OPTION_ERROR * truth.value) return reject(`${spec.op} : arrondi trop grossier`);
  const dBest = Math.abs(correct - truth.value);
  const far = (v: number) => Math.abs(v - truth.value) - dBest >= floor - EPS;
  const kept: Cand[] = [];
  // Une part du total ne peut pas atteindre 100 % : une telle option s'éliminerait sans calcul.
  const max = spec.op === 'stack-share' || spec.op === 'pie-share' ? 100 : limit;
  const add = (c: Cand) => {
    // Deux mauvaises options presque égales se désigneraient l'une l'autre : au moins g/2 entre elles.
    if (c.v > 0 && c.v < max && c.v !== correct && far(c.v) && kept.every((o) => Math.abs(o.v - c.v) >= g / 2 - EPS)) kept.push(c);
  };
  for (const c of raw) add({ v: c.err === 'units' ? Math.round(c.v * 100) / 100 : roundTo(c.v, u), err: c.err });
  for (let k = 1; k <= 6; k++) for (const sgn of [1, -1]) add({ v: roundTo(correct + sgn * k * g, u), err: 'misread-scale' });
  // Rang de la bonne option tiré au sort (graine tirée de la valeur : rejouable) : sinon elle serait
  // presque toujours la deuxième. Le premier distracteur nommé (« units » s'il existe) est toujours gardé.
  const first = kept.find((c) => c.err === 'units') ?? kept[0];
  const rest = kept.filter((c) => c !== first);
  const below = rest.filter((c) => c.v < correct);
  const wanted = Math.max(0, rng(Math.round(truth.value * 1000) + text.length).int(0, 3) - (first && first.v < correct ? 1 : 0));
  const low = below.slice(0, wanted);
  const high = rest.filter((c) => c.v > correct).slice(0, 2 - Math.min(2, low.length));
  const f = finalize(correct, [...(first ? [first] : []), ...low, ...high, ...rest], fmt);
  if (!f) return reject(`${spec.op} : options insuffisantes`);
  const b: GIBlank = { text, spec, match: 'closest', ...f, explanation: '' };
  return uniqueAnswer(b, truth) === b.answer ? b : reject(`${spec.op} : réponse non unique`);
}

export function exactBlank(text: string, spec: GISpec, chart: Chart, raw: Cand[], fmt: (x: number) => string, lo: number, hi: number): GIBlank | null {
  const truth = solveGI(chart, spec);
  if (truth.invalid) return reject(`${spec.op} : ${truth.invalid}`);
  const correct = truth.value;
  const fills: Cand[] = [];
  for (let k = 1; k <= 4; k++) for (const sgn of [1, -1]) fills.push({ v: correct + sgn * k, err: 'off-by-one' });
  const f = finalize(correct, [...raw, ...fills].filter((c) => c.v !== correct && c.v >= lo && c.v <= hi), fmt);
  if (!f) return reject(`${spec.op} : options insuffisantes`);
  return { text, spec, match: 'exact', ...f, explanation: '' };
}

/** Seuil « rond » entre les valeurs, à ≥ 1 tolérance de chacune (graduation, puis mi-graduation, puis quart). */
export function pickThreshold(r: Rng, values: number[], step: number, tol: number): number | null {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const tiers: number[][] = [[], [], []];
  for (let t = Math.ceil(lo / (step / 4)) * (step / 4); t < hi; t += step / 4) {
    const tt = Math.round(t * 1e6) / 1e6;
    if (tt <= lo || values.some((v) => tooClose(v, tt, tol))) continue;
    const k = Math.round(tt / (step / 4));
    tiers[k % 4 === 0 ? 0 : k % 2 === 0 ? 1 : 2]!.push(tt);
  }
  const tier = tiers.find((x) => x.length);
  return tier ? r.pick(tier) : null;
}

// ---------------------------------------------------------------------------
// Graphiques et menus
// ---------------------------------------------------------------------------

function yAxis(r: Rng, maxValue: number, level: number) {
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500];
  const step = steps.find((s) => maxValue / s <= 8 && maxValue / s >= 4) ?? 100;
  const grid = Math.ceil(maxValue / step) + 1;
  // Niveau 3+ : l'axe peut ne pas partir de zéro (piège « baseline »), plus souvent au niveau 5.
  const yMin = level >= 3 && r.chance(level >= 5 ? 0.6 : 0.35) ? step * r.int(1, 2) : 0;
  return { step, yMin, yMax: step * grid };
}

const thousandsAt = (r: Rng, level: number) => level >= 5 || (level >= 3 && r.chance(0.5));

function barChart(r: Rng, level: number) {
  const ctx = r.pick(BAR);
  const nCat = level <= 1 ? 5 : level === 2 ? 6 : level >= 5 ? 8 : r.int(6, 7);
  const nSer = level <= 1 ? 1 : 2;
  const cats = ctx.cats.slice(0, nCat);
  const thousands = thousandsAt(r, level);
  const top = r.pick([40, 60, 80, 100, 200, 400]);
  const { step, yMin, yMax } = yAxis(r, top, level);
  const sn = valueSnap(step, level);
  const series = ctx.series.slice(0, nSer).map((name) => ({
    name,
    values: cats.map(() => Math.min(yMax - sn, Math.max(yMin + step, snap(yMin + step + r.next() * (top - yMin - step), sn)))),
  }));
  const unit = thousands ? `thousands of ${ctx.base}` : ctx.base;
  const tol = readTolFor(step, level);
  const chart: Chart = { type: 'bar', title: ctx.title, categories: cats, series, xLabel: '', yLabel: cap(unit), yMin, yMax, yStep: step, unit, readTol: tol };
  const mult = thousands ? 1000 : 1;
  const s = r.int(0, nSer - 1);
  const [ia, ib, ic] = r.sample(cats.map((_, i) => i), 3) as [number, number, number];
  const vs = series[s]!.values;
  const sName = nSer > 1 ? `${series[s]!.name.toLowerCase()} ` : '';
  const t = pickThreshold(r, vs, step, tol);
  const above = (k: number) => series[k]!.values.filter((v) => t !== null && v > t).length;
  const d = Math.max(...vs) - Math.min(...vs);
  const blanks: Array<GIBlank | null> = [
    closestBlank(
      `In ${cats[ia]}, the number of ${sName}${ctx.what} was closest to {} of the number in ${cats[ib]}.`,
      { op: 'ratio', a: [s, ia], b: [s, ib] },
      chart,
      [
        { v: (vs[ib]! / vs[ia]!) * 100, err: 'wrong-base' },
        { v: (vs[ic]! / vs[ib]!) * 100, err: 'wrong-period' },
        ...(yMin > 0 ? [{ v: ((vs[ia]! - yMin) / (vs[ib]! - yMin)) * 100, err: 'baseline' as const }] : []),
        { v: (Math.abs(vs[ib]! - vs[ia]!) / vs[ib]!) * 100, err: 'pct-of-vs-change' as const },
      ],
      pct,
      5,
      1,
    ),
    t === null
      ? reject('count-above : aucun seuil net')
      : exactBlank(
          `${nSer > 1 ? `${series[s]!.name} ${ctx.what}` : cap(ctx.what)} exceeded ${fmtN(t * mult)} in {} of the ${nCat} ${ctx.catWord}.`,
          { op: 'count-above', s, t },
          chart,
          nSer > 1 ? [{ v: above(1 - s), err: 'wrong-series' }] : [],
          (x) => fmtN(x),
          0,
          nCat,
        ),
    level >= 3
      ? closestBlank(
          `The difference between the highest and the lowest number of ${sName}${ctx.what} was approximately {} ${ctx.base}.`,
          { op: 'diff-max-min', s, mult },
          chart,
          [
            ...(thousands ? [{ v: d, err: 'units' as const }] : []),
            ...(yMin > 0 ? [{ v: (Math.max(...vs) - yMin) * mult, err: 'baseline' as const }] : []),
            ...(nSer > 1 ? [{ v: (Math.max(...series[1 - s]!.values) - Math.min(...series[1 - s]!.values)) * mult, err: 'wrong-series' as const }] : []),
          ],
          (x) => fmtN(x),
          sn * mult,
        )
      : null,
  ];
  return pickTwo(r, chart, blanks);
}

function stackedChart(r: Rng, level: number) {
  const ctx = r.pick(STACK);
  const nCat = level >= 5 ? 6 : r.int(4, 6);
  const nComp = level <= 2 ? 2 : 3;
  const cats = ctx.cats.slice(0, nCat);
  const step = r.pick([10, 20, 25, 50]);
  const sn = valueSnap(step, level);
  const series = ctx.comps.slice(0, nComp).map((name) => ({ name, values: cats.map(() => snap(step + r.next() * step * 2.5, sn)) }));
  const totals = cats.map((_, c) => series.reduce((s, x) => s + x.values[c]!, 0));
  const yMax = Math.ceil(Math.max(...totals) / step) * step + step;
  const thousands = thousandsAt(r, level);
  const unit = thousands ? `thousands of ${ctx.base}` : ctx.base;
  const chart: Chart = { type: 'stacked', title: ctx.title, categories: cats, series, xLabel: '', yLabel: cap(unit), yMin: 0, yMax, yStep: step, unit, readTol: readTolFor(step, level) };
  const mult = thousands ? 1000 : 1;
  const [c, c2] = r.sample(cats.map((_, i) => i), 2) as [number, number];
  const comp = r.int(0, nComp - 1);
  const blanks: Array<GIBlank | null> = [
    closestBlank(
      `The total ${ctx.what} for ${cats[c]} was approximately {} ${ctx.base}.`,
      { op: 'stack-total', c, mult },
      chart,
      [
        { v: series[nComp - 1]!.values[c]! * mult, err: 'sum-of-parts' },
        { v: totals[c2]! * mult, err: 'wrong-period' },
        ...(thousands ? [{ v: totals[c]!, err: 'units' as const }] : []),
      ],
      (x) => fmtN(x),
      sn * mult,
    ),
    closestBlank(
      `${series[comp]!.name} accounted for approximately {} of the total ${ctx.what} for ${cats[c]}.`,
      { op: 'stack-share', c, comp },
      chart,
      [
        { v: (series[comp]!.values[c2]! / totals[c2]!) * 100, err: 'wrong-period' },
        { v: (series[comp]!.values[c]! / (totals[c]! - series[comp]!.values[c]!)) * 100, err: 'wrong-base' },
        { v: (series.slice(0, comp + 1).reduce((s, x) => s + x.values[c]!, 0) / totals[c]!) * 100, err: 'sum-of-parts' },
      ],
      pct,
      5,
      1,
    ),
  ];
  return pickTwo(r, chart, blanks);
}

function lineChart(r: Rng, level: number) {
  const ctx = r.pick(LINE);
  const n = level <= 2 ? 7 : level >= 5 ? 10 : r.int(8, 9);
  const years = YEARS(n, r.int(2012, 2015));
  const nSer = level <= 2 ? 1 : 2;
  const step = r.pick([10, 20, 50, 100]);
  const sn = valueSnap(step, level);
  const tol = readTolFor(step, level);
  const lo = step * r.int(2, 4);
  const series = ctx.series.slice(0, nSer).map((name) => {
    let v = lo + step * r.int(0, 3);
    const values = years.map(() => (v = Math.max(step, snap(v + (r.next() - 0.4) * step * 1.6, sn))));
    // Sommet net : au moins 2 tolérances au-dessus du deuxième point.
    const sorted = [...values].sort((a, b) => b - a);
    if (sorted[0]! - sorted[1]! < 2 * tol) values[values.indexOf(sorted[0]!)] = sorted[1]! + Math.ceil((2 * tol) / sn) * sn;
    return { name, values };
  });
  const all = series.flatMap((x) => x.values);
  const yMax = Math.ceil(Math.max(...all) / step) * step + step;
  const yMin = level >= 3 && Math.min(...all) > 2 * step && r.chance(level >= 5 ? 0.6 : 0.35) ? step : 0;
  const thousands = thousandsAt(r, level);
  const unit = thousands ? `thousands of ${ctx.base}` : ctx.base;
  const chart: Chart = { type: 'line', title: ctx.title, categories: years, series, xLabel: 'Year', yLabel: cap(unit), yMin, yMax, yStep: step, unit, readTol: tol };
  const s = r.int(0, nSer - 1);
  const vs = series[s]!.values;
  let c1 = r.int(0, n - 3);
  let c2 = r.int(c1 + 2, n - 1);
  if (modelVersion >= 3) {
    // Deux années entre lesquelles l'évolution se lit vraiment sur le graphique.
    const readable: Array<[number, number]> = [];
    for (let i = 0; i <= n - 3; i++) {
      for (let j = i + 2; j < n; j++) {
        const v = solveGI(chart, { op: 'pct-change', s, c1: i, c2: j });
        if (v.value > 0 && v.tol <= MAX_READ_ERROR * v.value) readable.push([i, j]);
      }
    }
    if (readable.length) [c1, c2] = r.pick(readable);
  }
  const a = vs[c1]!;
  const b = vs[c2]!;
  const t = pickThreshold(r, vs, step, tol);
  const above = (k: number) => series[k]!.values.filter((v) => t !== null && v > t).length;
  const order = vs.map((v, i) => ({ v, i })).sort((x, y) => y.v - x.v);
  const who = nSer > 1 ? ` at ${series[s]!.name}` : '';
  const blanks: Array<GIBlank | null> = [
    a === b
      ? null
      : closestBlank(
          `From ${years[c1]} to ${years[c2]}, the number of ${ctx.what}${who} ${b > a ? 'increased' : 'decreased'} by approximately {}.`,
          { op: 'pct-change', s, c1, c2 },
          chart,
          [
            { v: (b / a) * 100, err: 'pct-of-vs-change' },
            { v: (Math.abs(b - a) / b) * 100, err: 'wrong-base' },
            ...(c2 + 1 < n ? [{ v: (Math.abs(vs[c2 + 1]! - a) / a) * 100, err: 'wrong-period' as const }] : []),
          ],
          pct,
          5,
          1,
        ),
    t === null
      ? reject('count-above : aucun seuil net')
      : exactBlank(
          `The number of ${ctx.what}${who} was greater than ${fmtN(t * (thousands ? 1000 : 1))} in {} of the ${n} years shown.`,
          { op: 'count-above', s, t },
          chart,
          nSer > 1 ? [{ v: above(1 - s), err: 'wrong-series' }] : [],
          (x) => fmtN(x),
          0,
          n,
        ),
    (() => {
      const best = order[0]!.i;
      const raw: Cand[] = [
        { v: order[1]!.i, err: 'wrong-period' },
        { v: order[order.length - 1]!.i, err: 'sort-direction' },
        ...(nSer > 1 ? [{ v: series[1 - s]!.values.indexOf(Math.max(...series[1 - s]!.values)), err: 'wrong-series' as const }] : []),
        { v: order[2]!.i, err: 'wrong-period' },
      ];
      const f = finalize(best, raw, (x) => years[x]!);
      if (!f) return reject('peak : options insuffisantes');
      const blank: GIBlank = { text: `The number of ${ctx.what}${who} was highest in {}.`, spec: { op: 'peak', s }, match: 'category', ...f, explanation: '' };
      return uniqueAnswer(blank, solveGI(chart, blank.spec)) === blank.answer ? blank : reject('peak : sommet ambigu');
    })(),
  ];
  return pickTwo(r, chart, blanks);
}

export function scatterChart(r: Rng, level: number) {
  const ctx = r.pick(SCATTER);
  const n = level <= 2 ? 15 : level >= 5 ? 25 : r.int(18, 22);
  const [x0, x1] = ctx.xr;
  const [y0, y1] = ctx.yr;
  const xStep = (x1 - x0) / 5;
  const yStep = (y1 - y0) / 6;
  const kind = r.pick([1, -1, 0]);
  // Points jamais sur une graduation (au quart de graduation) : un seuil posé sur une graduation reste net.
  const q = (v: number, lo: number, st: number) => {
    let k = Math.round((v - lo) / (st / 4));
    if (k % 4 === 0) k += r.chance(0.5) ? 1 : -1;
    return lo + (k * st) / 4;
  };
  const noiseAmp = kind === 0 ? 0.9 : level >= 5 ? 0.55 : level >= 4 ? 0.45 : 0.35;
  const points: Array<[number, number]> = [];
  const taken = new Set<string>();
  // v3 : un point tombant sur un autre est retiré au sort (deux points superposés n'en montrent qu'un).
  for (let tries = 0; points.length < n; tries++) {
    if (tries > 40 * n) return reject('scatter : points superposés');
    const u = 0.05 + r.next() * 0.9;
    const noise = (r.next() - 0.5) * noiseAmp;
    const fy = kind === 0 ? 0.5 + noise : kind === 1 ? u * 0.8 + 0.1 + noise : 0.9 - u * 0.8 + noise;
    const x = Math.min(x1 - xStep / 4, Math.max(x0 + xStep / 4, q(x0 + u * (x1 - x0), x0, xStep)));
    const y = Math.min(y1 - yStep / 4, Math.max(y0 + yStep / 4, q(y0 + Math.min(0.95, Math.max(0.05, fy)) * (y1 - y0), y0, yStep)));
    if (modelVersion >= 3 && taken.has(`${x},${y}`)) continue;
    taken.add(`${x},${y}`);
    points.push([x, y]);
  }
  const chart: Chart = {
    type: 'scatter',
    title: ctx.title,
    categories: [],
    series: [],
    points,
    xLabel: ctx.x,
    yLabel: ctx.y,
    yMin: y0,
    yMax: y1,
    yStep,
    xMin: x0,
    xMax: x1,
    xStep,
    unit: '',
    readTol: yStep / 4,
    xReadTol: xStep / 4,
  };
  const rel = solveGI(chart, { op: 'corr' });
  const xt = x0 + xStep * r.int(1, 4);
  const yt = y0 + yStep * r.int(1, 5);
  // v3 : seule l'initiale passe en minuscule, pour garder les unités (« °C », pas « °c »).
  const axis = (s: string) => (modelVersion >= 3 ? s[0]!.toLowerCase() + s.slice(1) : s.toLowerCase());
  const fmtAxis = (v: number) => fmtN(v, Number.isInteger(v) ? 0 : 1);
  const blanks: Array<GIBlank | null> = [
    rel.invalid
      ? reject('corr : corrélation ambiguë')
      : {
          text: `For the data shown, there is {} relationship between ${axis(ctx.x)} and ${axis(ctx.y)}.`,
          spec: { op: 'corr' },
          match: 'category',
          options: ['a negative', 'no clear', 'a positive'],
          values: [-1, 0, 1],
          answer: [-1, 0, 1].indexOf(rel.value),
          errors: [-1, 0, 1].map((v) => (v === rel.value ? null : 'correlation-sign')) as Array<NamedError | null>,
          explanation: '',
        },
    exactBlank(
      `{} of the ${n} points show ${axis(ctx.x)} greater than ${fmtAxis(xt)} and ${axis(ctx.y)} greater than ${fmtAxis(yt)}.`,
      { op: 'count-quadrant', x: xt, y: yt },
      chart,
      [{ v: points.filter(([x]) => x > xt).length, err: 'one-condition' }],
      (x) => fmtN(x),
      0,
      n,
    ),
  ];
  return pickTwo(r, chart, blanks);
}

function pieChart(r: Rng, level: number) {
  const ctx = r.pick(PIE);
  const k = level <= 2 ? 4 : r.int(5, 6);
  const names = ctx.slices.slice(0, k);
  const values = names.map(() => r.int(level <= 2 ? 4 : 3, 30) * (level <= 2 ? 5 : 1));
  const chart: Chart = { type: 'pie', title: `${ctx.title} (${ctx.base})`, categories: names, series: [{ name: ctx.title, values }], xLabel: '', yLabel: '', yMin: 0, yMax: 0, yStep: 1, unit: ctx.base, readTol: 0, labeled: true };
  const total = values.reduce((s, x) => s + x, 0);
  const [p0, p1] = r.sample(names.map((_, x) => x), 2) as [number, number];
  // « A est environ k fois B » : A est le plus grand des deux secteurs.
  const [i, j] = values[p0]! >= values[p1]! ? [p0, p1] : [p1, p0];
  const largest = Math.max(...values);
  const ratio = values[i]! / values[j]!;
  const blanks: Array<GIBlank | null> = [
    closestBlank(
      `${names[i]} represents approximately {} of the total.`,
      { op: 'pie-share', i },
      chart,
      [
        { v: (values[j]! / total) * 100, err: 'wrong-period' },
        ...(values[i] !== largest ? [{ v: (values[i]! / largest) * 100, err: 'wrong-base' as const }] : []),
        { v: (values[i]! / (total - values[i]!)) * 100, err: 'wrong-base' },
      ],
      pct,
      5,
      1,
    ),
    ratio < 1.25
      ? null
      : closestBlank(
          `${names[i]} is approximately {} as large as ${names[j]}.`,
          { op: 'pie-times', i, j },
          chart,
          [{ v: values[j]! / values[i]! + 1, err: 'wrong-base' }],
          (x) => `${fmtN(x, Number.isInteger(x) ? 0 : 1)} times`,
          0.5,
          0.1,
        ),
  ];
  return pickTwo(r, chart, blanks);
}

function pickTwo(r: Rng, chart: Chart, blanks: Array<GIBlank | null>) {
  const ok = blanks.filter((b): b is GIBlank => b !== null);
  if (ok.length < 2) return reject(`${chart.type} : moins de 2 menus valides`);
  return { chart, blanks: r.sample(ok, 2) };
}

// ---------------------------------------------------------------------------
// Explications (en anglais)
// ---------------------------------------------------------------------------

function explain(chart: Chart, b: GIBlank): string {
  const v = solveGI(chart, b.spec);
  const ans = b.options[b.answer]!;
  const thousands = chart.unit.startsWith('thousands') ? ' (the axis is in thousands)' : '';
  switch (b.spec.op) {
    case 'ratio':
      return `Ratio = ${fmtN(chart.series[b.spec.a[0]]!.values[b.spec.a[1]]!, 1)} / ${fmtN(chart.series[b.spec.b[0]]!.values[b.spec.b[1]]!, 1)} ≈ ${v.value.toFixed(1)}%, closest to ${ans}.${chart.yMin > 0 ? ' The axis does not start at zero: compare values, not bar heights.' : ''}`;
    case 'pct-change':
      return `Percent change = (new − old) / old ≈ ${v.value.toFixed(1)}%, closest to ${ans}. Dividing new by old gives “percent of”, not the change.`;
    case 'stack-share':
      return `Share = segment / column total ≈ ${v.value.toFixed(1)}%, closest to ${ans}.`;
    case 'stack-total':
      return `Read the top of the stacked bar, not one segment: ≈ ${fmtN(v.value)}${thousands}, closest to ${ans}.`;
    case 'diff-max-min':
      return `Highest − lowest ≈ ${fmtN(v.value)}${thousands}, closest to ${ans}.`;
    case 'count-above':
      return `Values above the threshold: ${ans}.`;
    case 'count-quadrant':
      return `Points meeting both conditions: ${ans}.`;
    case 'peak':
      return `The highest point of the series is in ${ans}.`;
    case 'corr':
      return `As one variable increases, the other ${v.value > 0 ? 'tends to increase' : v.value < 0 ? 'tends to decrease' : 'shows no consistent trend'}: ${ans} relationship.`;
    case 'pie-share':
      return `Share = slice / total ≈ ${v.value.toFixed(1)}%, closest to ${ans}.`;
    case 'pie-times':
      return `Ratio of the two slices ≈ ${v.value.toFixed(2)}, closest to ${ans}.`;
    default: // v4 : l'explication est écrite avec le menu (gi4.ts)
      return b.explanation;
  }
}

// ---------------------------------------------------------------------------
// Génération
// ---------------------------------------------------------------------------

const TYPES_BY_LEVEL: Record<number, ChartType[]> = {
  1: ['bar', 'pie', 'line'],
  2: ['bar', 'pie', 'line', 'stacked'],
  3: ['bar', 'stacked', 'line', 'scatter', 'pie'],
  4: ['bar', 'stacked', 'line', 'scatter'],
  5: ['bar', 'stacked', 'line', 'scatter'],
};

const giId = (level: number, seed: number) => `gen:gi:${modelVersion}:${level}:${seed}`;

function generateGIOnce(level: number, seed: number): GIQuestion | null {
  const r = rng(seed);
  const type = r.pick(TYPES_BY_LEVEL[level]!);
  const built =
    type === 'bar' ? barChart(r, level) : type === 'stacked' ? stackedChart(r, level) : type === 'line' ? lineChart(r, level) : type === 'scatter' ? scatterChart(r, level) : pieChart(r, level);
  if (!built) return null;
  const blanks = built.blanks.map((b) => ({ ...b, explanation: explain(built.chart, b) })) as [GIBlank, GIBlank];
  const q: GIQuestion = { kind: 'GI', id: giId(level, seed), level, seed, context: built.chart.title, chart: built.chart, instructions: INSTRUCTIONS, blanks };
  const v = validateGI(q);
  return v.ok ? q : reject(`validation : ${v.problems[0]}`);
}

/** Rejoue à l'identique une question des versions 1 à 3. */
export function generateFrozenGI(level: number, seed: number, maxTries: number, version: number): { q: GIQuestion; tries: number } | null {
  const before = modelVersion;
  modelVersion = version;
  try {
    for (let k = 0; k < maxTries; k++) {
      const q = generateGIOnce(level, derive(seed, k));
      if (q) return { q, tries: k + 1 };
    }
    return null;
  } finally {
    modelVersion = before;
  }
}
