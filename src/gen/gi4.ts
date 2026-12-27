// Graphics Interpretation, version 4 (27/12) : la difficulté vient du raisonnement, pas de la lecture.
//  - niveau 1 : une opération ; niveau 5 : jusqu'à quatre, enchaînées ;
//  - valeurs posées sur une graduation ou au milieu : elles se lisent sans effort à tous les niveaux ;
//  - chaque mauvaise option est le résultat d'une étape ratée, nommée dans la correction.
// Le générateur calcule la réponse ; le résolveur (solveGI) la recalcule depuis `spec` sur le graphique.

import { cap, closestBlankV3, closestFloor, exactBlank, finalize, fmtN, generateFrozenGI, INSTRUCTIONS, pct, PIE, pickThreshold, scatterChart, solveGI, validateGI, type Cand } from './gi.ts';
import { derive, rng, type Rng } from './rng.ts';
import type { Chart, GIBlank, GIExpr, GIQuestion, GISpec } from './types.ts';

export const GI_VERSION = 4;
export const GI_SUPPORTED_VERSIONS = [1, 2, 3, 4];

// ---------------------------------------------------------------------------
// Scénarios
// ---------------------------------------------------------------------------

interface Scenario {
  id: string;
  title: string;
  /** Catégories dans l'ordre du temps (évolutions, projections) ou non. */
  time: boolean;
  cats: string[];
  one: string;
  many: string;
  prep: string;
  /** « the number of » / « the amount of », puis une expression par série et une pour le total. */
  amount: string;
  series: Array<{ name: string; what: string }>;
  total: string;
  base: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug'];
const YEARS = ['2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023'];
const QUARTERS = ['Q1 2022', 'Q2 2022', 'Q3 2022', 'Q4 2022', 'Q1 2023', 'Q2 2023', 'Q3 2023', 'Q4 2023'];

const SCENARIOS: Scenario[] = [
  { id: 'admissions', title: 'Hospital admissions by month', time: true, cats: MONTHS, one: 'month', many: 'months', prep: 'in', amount: 'the number of', series: [{ name: 'Emergency', what: 'emergency admissions' }, { name: 'Planned', what: 'planned admissions' }, { name: 'Day care', what: 'day-care admissions' }], total: 'admissions of all types', base: 'patients' },
  { id: 'parks', title: 'Annual visitors to national parks', time: true, cats: YEARS, one: 'year', many: 'years', prep: 'in', amount: 'the number of', series: [{ name: 'Park A', what: 'visitors to Park A' }, { name: 'Park B', what: 'visitors to Park B' }, { name: 'Park C', what: 'visitors to Park C' }], total: 'visitors to all the parks shown', base: 'visitors' },
  { id: 'clinics', title: 'Patients treated each year by clinic', time: true, cats: YEARS, one: 'year', many: 'years', prep: 'in', amount: 'the number of', series: [{ name: 'Clinic East', what: 'patients treated at Clinic East' }, { name: 'Clinic West', what: 'patients treated at Clinic West' }, { name: 'Clinic South', what: 'patients treated at Clinic South' }], total: 'patients treated at all the clinics shown', base: 'patients' },
  { id: 'emissions', title: 'Annual carbon emissions by plant', time: true, cats: YEARS, one: 'year', many: 'years', prep: 'in', amount: 'the amount of', series: [{ name: 'Plant 1', what: 'carbon emitted by Plant 1' }, { name: 'Plant 2', what: 'carbon emitted by Plant 2' }, { name: 'Plant 3', what: 'carbon emitted by Plant 3' }], total: 'carbon emitted by all the plants shown', base: 'tons of CO₂' },
  { id: 'revenue', title: 'Quarterly revenue by segment', time: true, cats: QUARTERS, one: 'quarter', many: 'quarters', prep: 'in', amount: 'the amount of', series: [{ name: 'Hardware', what: 'hardware revenue' }, { name: 'Software', what: 'software revenue' }, { name: 'Services', what: 'services revenue' }], total: 'revenue from all segments', base: 'dollars' },
  { id: 'rides', title: 'Bicycle-share rides by month', time: true, cats: MONTHS, one: 'month', many: 'months', prep: 'in', amount: 'the number of', series: [{ name: 'Members', what: 'rides by members' }, { name: 'Visitors', what: 'rides by visitors' }, { name: 'Students', what: 'rides by students' }], total: 'rides by all users', base: 'rides' },
  { id: 'recycling', title: 'Material recycled by city', time: false, cats: ['Avalon', 'Brimford', 'Calder', 'Dunmore', 'Elston', 'Fairhaven', 'Glenrock', 'Halston'], one: 'city', many: 'cities', prep: 'in', amount: 'the amount of', series: [{ name: 'Paper', what: 'paper recycled' }, { name: 'Plastic', what: 'plastic recycled' }, { name: 'Glass', what: 'glass recycled' }], total: 'material recycled', base: 'tons' },
  { id: 'applications', title: 'Applications received by program', time: false, cats: ['Biology', 'Chemistry', 'Economics', 'History', 'Law', 'Medicine', 'Physics', 'Design'], one: 'program', many: 'programs', prep: 'for', amount: 'the number of', series: [{ name: 'Domestic', what: 'domestic applications' }, { name: 'International', what: 'international applications' }, { name: 'Transfer', what: 'transfer applications' }], total: 'applications of all types', base: 'applications' },
  { id: 'sales', title: 'Units sold by product line', time: false, cats: ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta'], one: 'product line', many: 'product lines', prep: 'for', amount: 'the number of', series: [{ name: 'Online', what: 'units sold online' }, { name: 'In store', what: 'units sold in stores' }, { name: 'By phone', what: 'units sold by phone' }], total: 'units sold through all channels', base: 'units' },
  { id: 'experiments', title: 'Experiments completed by laboratory', time: false, cats: ['Lab A', 'Lab B', 'Lab C', 'Lab D', 'Lab E', 'Lab F', 'Lab G', 'Lab H'], one: 'laboratory', many: 'laboratories', prep: 'for', amount: 'the number of', series: [{ name: 'Successful', what: 'successful experiments' }, { name: 'Failed', what: 'failed experiments' }, { name: 'Inconclusive', what: 'inconclusive experiments' }], total: 'experiments of all types', base: 'experiments' },
  { id: 'energy', title: 'Renewable electricity generated by country', time: false, cats: ['Arland', 'Belmar', 'Corvia', 'Dravos', 'Estria', 'Fenlow', 'Galdia', 'Hestan'], one: 'country', many: 'countries', prep: 'in', amount: 'the amount of', series: [{ name: 'Solar', what: 'solar electricity generated' }, { name: 'Wind', what: 'wind electricity generated' }, { name: 'Hydro', what: 'hydroelectricity generated' }], total: 'renewable electricity generated', base: 'gigawatt-hours' },
  { id: 'enrollment', title: 'Student enrollment by region and level', time: false, cats: ['North', 'South', 'East', 'West', 'Central', 'Coast', 'Lakes', 'Hills'], one: 'region', many: 'regions', prep: 'for', amount: 'the number of', series: [{ name: 'Primary', what: 'primary students' }, { name: 'Secondary', what: 'secondary students' }, { name: 'Tertiary', what: 'tertiary students' }], total: 'students at all levels', base: 'students' },
];

// ---------------------------------------------------------------------------
// Familles : nombre d'opérations et niveaux
// ---------------------------------------------------------------------------

type Shape = 'axes' | 'pie' | 'scatter';
interface Family {
  name: string;
  shape: Shape;
  levels: number[];
  steps: number;
  /** Conditions sur le graphique : catégories dans le temps, au moins deux séries. */
  time?: boolean;
  multi?: boolean;
}

export const GI4_FAMILIES: Family[] = [
  { name: 'peak', shape: 'axes', levels: [1], steps: 1 },
  { name: 'count-above', shape: 'axes', levels: [1, 2], steps: 1 },
  { name: 'difference', shape: 'axes', levels: [1], steps: 1 },
  { name: 'ratio', shape: 'axes', levels: [1], steps: 1 },
  { name: 'pie-share', shape: 'pie', levels: [1], steps: 1 },
  { name: 'pie-times', shape: 'pie', levels: [1], steps: 1 },
  { name: 'change', shape: 'axes', levels: [2], steps: 2, time: true },
  { name: 'total', shape: 'axes', levels: [2], steps: 2, multi: true },
  { name: 'share', shape: 'axes', levels: [2], steps: 2, multi: true },
  { name: 'lead-count', shape: 'axes', levels: [2], steps: 2, multi: true },
  { name: 'at-peak', shape: 'axes', levels: [2], steps: 2, multi: true },
  { name: 'pie-two', shape: 'pie', levels: [2, 3], steps: 2 },
  { name: 'pie-gap', shape: 'pie', levels: [2], steps: 2 },
  { name: 'corr', shape: 'scatter', levels: [2, 3], steps: 1 },
  { name: 'quadrant', shape: 'scatter', levels: [2, 3, 4], steps: 2 },
  { name: 'total-change', shape: 'axes', levels: [3], steps: 3, time: true, multi: true },
  { name: 'share-of-all', shape: 'axes', levels: [3], steps: 3 },
  { name: 'biggest-rise', shape: 'axes', levels: [3], steps: 3, time: true },
  { name: 'mean', shape: 'axes', levels: [3], steps: 2 },
  { name: 'widest-gap', shape: 'axes', levels: [3], steps: 3, multi: true },
  { name: 'pie-rest', shape: 'pie', levels: [3, 4], steps: 3 },
  { name: 'cond-share', shape: 'scatter', levels: [3, 4], steps: 3 },
  { name: 'share-points', shape: 'axes', levels: [4], steps: 3, multi: true },
  { name: 'share-at-peak', shape: 'axes', levels: [4], steps: 3, multi: true },
  { name: 'mean-count', shape: 'axes', levels: [4], steps: 3 },
  { name: 'above-mean', shape: 'axes', levels: [4], steps: 3 },
  { name: 'pie-after', shape: 'pie', levels: [4, 5], steps: 4 },
  { name: 'rise-share', shape: 'axes', levels: [5], steps: 4, time: true, multi: true },
  { name: 'projection', shape: 'axes', levels: [5], steps: 3, time: true },
  { name: 'group-share', shape: 'axes', levels: [5], steps: 4, multi: true },
  { name: 'half-growth', shape: 'axes', levels: [5], steps: 4, time: true },
  { name: 'total-at-peaks', shape: 'axes', levels: [5], steps: 4, multi: true },
  { name: 'pie-shift', shape: 'pie', levels: [5], steps: 4 },
  { name: 'cond-gap', shape: 'scatter', levels: [5], steps: 4 },
];

// ---------------------------------------------------------------------------
// Graphiques
// ---------------------------------------------------------------------------

interface Drawn {
  chart: Chart;
  id: string;
  sc?: Scenario;
  /** 1 000 si l'axe est en milliers. */
  mult: number;
  /** Nuages : menus déjà construits avec le graphique (relation, comptage). */
  known: GIBlank[];
}

function drawAxes(r: Rng, level: number): Drawn {
  const sc = r.pick(SCENARIOS);
  const type = r.pick(level === 1 ? (sc.time ? (['line', 'bar'] as const) : (['bar'] as const)) : sc.time ? (['line', 'bar', 'stacked'] as const) : (['bar', 'stacked'] as const));
  const nSer = level === 1 ? 1 : type === 'stacked' && level >= 3 ? 3 : 2;
  const nCat = level <= 1 ? 5 : type === 'stacked' || level <= 3 ? r.int(5, 6) : r.int(6, 7);
  const start = sc.time ? r.int(0, 8 - nCat) : 0;
  const cats = sc.cats.slice(start, start + nCat);
  const step = r.pick([10, 20, 50, 100, 200]);
  const half = step / 2;
  const top = type === 'stacked' ? 4 : 8;
  const series = r.sample(sc.series, nSer).map((x) => {
    // Une tendance par série : hausse, baisse ou plateau (catégories dans le temps), sinon valeurs libres.
    const slope = sc.time ? r.pick([-0.35, 0.3, 0.6, 0.8]) : 0;
    const base = r.int(2, type === 'stacked' ? 3 : slope < 0 ? 6 : 4);
    const values = cats.map((_, c) => {
      const v = sc.time ? base + slope * c + (r.next() - 0.5) * 1.8 : 1 + r.next() * (top - 1.5);
      return Math.min(top, Math.max(1, Math.round(v * 2) / 2)) * 2 * half;
    });
    return { name: x.name, values };
  });
  // Axe qui ne part pas de zéro (piège « baseline ») : les valeurs montent pour laisser une graduation dessous.
  const lifted = level >= 3 && type !== 'stacked' && r.chance(0.45);
  if (lifted) {
    const lift = Math.max(0, 2 * step - Math.min(...series.flatMap((x) => x.values)));
    for (const x of series) x.values = x.values.map((v) => v + lift);
  }
  const tops = type === 'stacked' ? cats.map((_, c) => series.reduce((a, x) => a + x.values[c]!, 0)) : series.flatMap((x) => x.values);
  const thousands = level >= 3 && r.chance(0.5);
  const unit = thousands ? `thousands of ${sc.base}` : sc.base;
  const yMin = lifted ? step : 0;
  const chart: Chart = { type, title: sc.title, categories: cats, series, xLabel: '', yLabel: cap(unit), yMin, yMax: (Math.ceil(Math.max(...tops) / step) + 1) * step, yStep: step, unit, readTol: step / 8 };
  return { chart, id: sc.id, sc, mult: thousands ? 1000 : 1, known: [] };
}

function drawPie(r: Rng, level: number): Drawn {
  const ctx = r.pick(PIE);
  const names = ctx.slices.slice(0, level <= 2 ? 4 : 5);
  const values = names.map(() => r.int(2, 24) * 5);
  const chart: Chart = { type: 'pie', title: `${ctx.title} (${ctx.base})`, categories: names, series: [{ name: ctx.title, values }], xLabel: '', yLabel: '', yMin: 0, yMax: 0, yStep: 1, unit: ctx.base, readTol: 0, labeled: true };
  return { chart, id: ctx.id, mult: 1, known: [] };
}

function drawScatter(r: Rng, level: number): Drawn | null {
  const built = scatterChart(r, level);
  if (!built) return null;
  return { chart: built.chart, id: built.chart.title, mult: 1, known: [...built.blanks] };
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------

const cell = (s: number, c: number): GIExpr => ({ e: 'cell', s, c });
const konst = (v: number): GIExpr => ({ e: 'const', v });
const add = (...xs: GIExpr[]): GIExpr => ({ e: 'sum', xs });
const two = (e: 'diff' | 'quot' | 'times' | 'growth', a: GIExpr, b: GIExpr): GIExpr => ({ e, a, b });
const percent = (a: GIExpr, b: GIExpr): GIExpr => two('times', konst(100), two('quot', a, b));
const total = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
const n0 = (x: number) => fmtN(x, Number.isInteger(x) ? 0 : 1);
const p1 = (x: number) => `${x.toFixed(1)}%`;

/** Au-delà de 35 % d'incertitude relative, le résultat ne se lit pas sur le graphique. */
const MAX_UNCERTAINTY = 0.35;

/** Menu « approximately » : la vraie valeur vient du résolveur, `value` du générateur ; elles doivent concorder. */
function closest(chart: Chart, text: string, x: GIExpr, value: number, raw: Cand[], fmt: (v: number) => string, unit: number, fine: number, explanation: string, abs = false, limit = Infinity): GIBlank | null {
  const spec: GISpec = { op: 'expr', x, ...(abs ? { abs } : {}) };
  const truth = solveGI(chart, spec);
  if (truth.invalid || truth.value <= 0 || truth.tol > MAX_UNCERTAINTY * truth.value) return null;
  if (Math.abs(truth.value - value) > 1e-6 * Math.max(1, value)) return disagree(text);
  const floor = closestFloor(truth);
  const g = [1, 2, 4, 5, 10, 20, 50, 100].map((k) => k * unit).find((k) => k >= floor) ?? 100 * unit;
  const b = closestBlankV3(text, spec, truth, floor, g, raw.filter((c) => Number.isFinite(c.v)), fmt, unit, fine, limit);
  return b && { ...b, explanation };
}

const DIAG = new Map<string, number>();
function disagree(text: string): null {
  DIAG.set(text, (DIAG.get(text) ?? 0) + 1);
  return null;
}
/** Menus où générateur et résolveur se contredisent : toujours vide, sinon le modèle a une erreur. */
export function gi4Disagreements(): string[] {
  const out = [...DIAG.keys()];
  DIAG.clear();
  return out;
}

function pickCategory(chart: Chart, text: string, spec: GISpec, answer: number, raw: Cand[], explanation: string): GIBlank | null {
  const v = solveGI(chart, spec);
  if (v.invalid) return null;
  if (v.value !== answer) return disagree(text);
  const f = finalize(answer, raw, (i) => chart.categories[i]!);
  if (!f) return null;
  return { text, spec, match: 'category', ...f, explanation };
}

function counted(chart: Chart, text: string, spec: GISpec, value: number, raw: Cand[], max: number, explanation: string): GIBlank | null {
  const b = exactBlank(text, spec, chart, raw, (x) => fmtN(x), 0, max);
  if (!b) return null;
  return solveGI(chart, spec).value === value ? { ...b, explanation } : disagree(text);
}

function buildAxes(name: string, r: Rng, { chart, sc: scenario, mult }: Drawn): GIBlank | null {
  const sc = scenario!;
  const S = chart.series.map((x) => x.values);
  const cats = chart.categories;
  const n = cats.length;
  const ser = S.map((_, i) => i);
  const idx = cats.map((_, i) => i);
  const s = r.pick(ser);
  const o = S.length > 1 ? r.pick(ser.filter((x) => x !== s)) : s;
  const [c, d] = r.sample(idx, 2) as [number, number];
  const what = (k: number) => sc.series.find((x) => x.name === chart.series[k]!.name)!.what;
  const qty = (k: number) => `${sc.amount} ${what(k)}`;
  const all = `${sc.amount} ${sc.total}`;
  const at = (k: number) => `${sc.prep} ${cats[k]}`;
  const T = idx.map((k) => total(S.map((x) => x[k]!)));
  const tot = (k: number) => add(...ser.map((q) => cell(q, k)));
  const v = (q: number, k: number) => S[q]![k]!;
  const order = (xs: number[]) => xs.map((x, i) => ({ x, i })).sort((a, b) => b.x - a.x).map((k) => k.i);
  const u = (chart.yStep / 2) * mult;
  const amount = (x: number) => fmtN(x);
  const inUnits = mult > 1 ? ` (the axis is in thousands)` : '';
  /** Hauteurs mesurées depuis le bas d'un axe qui ne part pas de zéro (en % de variation). */
  const base0 = chart.yMin;
  const baseline = (a: number, b: number, k = 1): Cand[] => (base0 > 0 ? [{ v: (Math.abs(b - a) / (a - k * base0)) * 100, err: 'baseline' }] : []);
  const scaled = (x: GIExpr) => (mult > 1 ? two('times', konst(mult), x) : x);
  const unitsTrap = (x: number): Cand[] => (mult > 1 ? [{ v: x, err: 'units' }] : []);

  switch (name) {
    case 'peak': {
      const high = r.chance(0.6);
      const by = order(S[s]!);
      if (!high) by.reverse();
      return pickCategory(chart, `${cap(qty(s))} was ${high ? 'highest' : 'lowest'} ${sc.prep} {}.`, { op: 'best', xs: idx.map((k) => cell(s, k)), dir: high ? 'high' : 'low' }, by[0]!, [{ v: by[n - 1]!, err: 'sort-direction' }, { v: by[1]!, err: 'misread-scale' }, { v: by[2]!, err: 'misread-scale' }], `${high ? 'Highest' : 'Lowest'} value of the series: ${cats[by[0]!]} (${n0(v(s, by[0]!))}), then ${cats[by[1]!]} (${n0(v(s, by[1]!))}).`);
    }
    case 'count-above': {
      const t = pickThreshold(r, S[s]!, chart.yStep, chart.readTol);
      if (t === null) return null;
      const good = S[s]!.filter((x) => x > t).length;
      return counted(chart, `${cap(qty(s))} exceeded ${n0(t * mult)} ${sc.prep} {} of the ${n} ${sc.many}.`, { op: 'count-above', s, t }, good, [{ v: n - good, err: 'complement' }, ...(o !== s ? [{ v: S[o]!.filter((x) => x > t).length, err: 'wrong-series' as const }] : [])], n, `${good} of the ${n} values are above ${n0(t * mult)}${good ? `: ${idx.filter((k) => v(s, k) > t).map((k) => cats[k]).join(', ')}` : ''}.`);
    }
    case 'difference': {
      const [hi, lo] = v(s, c) > v(s, d) ? [c, d] : [d, c];
      const x = v(s, hi) - v(s, lo);
      const e = r.pick(idx.filter((k) => k !== hi && k !== lo));
      return closest(chart, `${cap(qty(s))} was approximately {} greater ${at(hi)} than ${at(lo)}.`, two('diff', cell(s, hi), cell(s, lo)), x, [{ v: Math.abs(v(s, hi) - v(s, e)), err: 'wrong-period' }, { v: v(s, lo), err: 'misread-scale' }, { v: v(s, hi), err: 'wrong-period' }], amount, chart.yStep / 2, chart.yStep / 2, `${n0(v(s, hi))} − ${n0(v(s, lo))} = ${n0(x)}.`);
    }
    case 'ratio': {
      const x = (v(s, c) / v(s, d)) * 100;
      const e = r.pick(idx.filter((k) => k !== c && k !== d));
      return closest(chart, `${cap(qty(s))} ${at(c)} was approximately {} of the corresponding value ${at(d)}.`, percent(cell(s, c), cell(s, d)), x, [{ v: 1e4 / x, err: 'wrong-base' }, { v: Math.abs(x - 100), err: 'pct-of-vs-change' }, { v: (v(s, e) / v(s, d)) * 100, err: 'wrong-period' }], pct, 5, 1, `${n0(v(s, c))} / ${n0(v(s, d))} = ${p1(x)}. The value ${at(d)} is the base.`);
    }
    case 'change': {
      const [i, j] = c < d ? [c, d] : [d, c];
      const [a, b] = [v(s, i), v(s, j)];
      const x = (Math.abs(b - a) / a) * 100;
      return closest(chart, `From ${cats[i]} to ${cats[j]}, ${qty(s)} ${b > a ? 'increased' : 'decreased'} by approximately {}.`, two('growth', cell(s, i), cell(s, j)), x, [{ v: (Math.abs(b - a) / b) * 100, err: 'wrong-base' }, { v: (b / a) * 100, err: 'pct-of-vs-change' }, { v: (Math.abs(v(o, j) - v(o, i)) / v(o, i)) * 100, err: 'wrong-series' }], pct, 5, 1, `|${n0(b)} − ${n0(a)}| / ${n0(a)} = ${p1(x)}. ${n0(b)} / ${n0(a)} = ${p1((b / a) * 100)} is “percent of”, not the change.`, true);
    }
    case 'total': {
      const x = T[c]! * mult;
      return closest(chart, `${cap(all)} ${at(c)} was approximately {} ${sc.base}.`, scaled(tot(c)), x, [...unitsTrap(T[c]!), { v: Math.max(...S.map((q) => q[c]!)) * mult, err: 'sum-of-parts' }, { v: T[d]! * mult, err: 'wrong-period' }], amount, u, u, `${S.map((q) => n0(q[c]!)).join(' + ')} = ${n0(T[c]!)}${inUnits}.`);
    }
    case 'share': {
      const x = (v(s, c) / T[c]!) * 100;
      return closest(chart, `${cap(what(s))} accounted for approximately {} of ${all} ${at(c)}.`, percent(cell(s, c), tot(c)), x, [{ v: (v(s, c) / (T[c]! - v(s, c))) * 100, err: 'wrong-base' }, { v: (v(o, c) / T[c]!) * 100, err: 'wrong-series' }, { v: (v(s, d) / T[d]!) * 100, err: 'wrong-period' }], pct, 5, 1, `${n0(v(s, c))} / ${n0(T[c]!)} = ${p1(x)}. The base is the total, not the rest.`, false, 100);
    }
    case 'lead-count': {
      const good = idx.filter((k) => v(s, k) > v(o, k)).length;
      return counted(chart, `${cap(qty(s))} was greater than ${qty(o)} ${sc.prep} {} of the ${n} ${sc.many}.`, { op: 'count-more', pairs: idx.map((k) => [cell(s, k), cell(o, k)]) }, good, [{ v: n - good, err: 'wrong-series' }], n, `Compare the two series ${sc.one} by ${sc.one}: ${good ? idx.filter((k) => v(s, k) > v(o, k)).map((k) => cats[k]).join(', ') : 'none'}.`);
    }
    case 'at-peak': {
      const by = order(S[o]!);
      const x = v(s, by[0]!) * mult;
      return closest(chart, `${cap(sc.prep)} the ${sc.one} in which ${qty(o)} was highest, ${qty(s)} was approximately {} ${sc.base}.`, scaled({ e: 'at', s: [s], by: [o], dir: 'high' }), x, [...unitsTrap(v(s, by[0]!)), { v: v(o, by[0]!) * mult, err: 'wrong-series' }, { v: Math.max(...S[s]!) * mult, err: 'wrong-period' }, { v: v(s, by[n - 1]!) * mult, err: 'sort-direction' }], amount, u, u, `The highest value for ${what(o)} is ${at(by[0]!)} (${n0(v(o, by[0]!))}). There, ${what(s)}: ${n0(v(s, by[0]!))}${inUnits}.`);
    }
    case 'total-change': {
      const [i, j] = c < d ? [c, d] : [d, c];
      const x = (Math.abs(T[j]! - T[i]!) / T[i]!) * 100;
      const each = ser.map((q) => ((v(q, j) - v(q, i)) / v(q, i)) * 100);
      return closest(chart, `From ${cats[i]} to ${cats[j]}, ${all} ${T[j]! > T[i]! ? 'increased' : 'decreased'} by approximately {}.`, two('growth', tot(i), tot(j)), x, [...baseline(T[i]!, T[j]!, S.length), { v: Math.abs(total(each)), err: 'sum-of-parts' }, { v: Math.abs(total(each)) / each.length, err: 'averaged-percents' }, { v: Math.abs(each[s]!), err: 'wrong-series' }, { v: (T[j]! / T[i]!) * 100, err: 'pct-of-vs-change' }], pct, 5, 1, `Totals: ${n0(T[i]!)} then ${n0(T[j]!)}. Change = ${n0(Math.abs(T[j]! - T[i]!))} / ${n0(T[i]!)} = ${p1(x)}. Percent changes of the parts (${each.map(p1).join(', ')}) cannot be added or averaged.`, true);
    }
    case 'share-of-all': {
      const sum = total(S[s]!);
      const x = (v(s, c) / sum) * 100;
      return closest(chart, `${cap(sc.prep)} ${cats[c]}, ${qty(s)} was approximately {} of the total for the ${n} ${sc.many}.`, percent(cell(s, c), add(...idx.map((k) => cell(s, k)))), x, [{ v: (v(s, c) / (sum - v(s, c))) * 100, err: 'wrong-base' }, { v: (v(s, c) / Math.max(...S[s]!)) * 100 - (v(s, c) === Math.max(...S[s]!) ? 100 : 0), err: 'wrong-period' }, ...(o !== s ? [{ v: (v(s, c) / T[c]!) * 100, err: 'share-of-total' as const }] : [])], pct, 5, 1, `Sum over the ${n} ${sc.many}: ${n0(sum)}. ${n0(v(s, c))} / ${n0(sum)} = ${p1(x)}.`, false, 100);
    }
    case 'biggest-rise': {
      const rise = idx.slice(1).map((k) => v(s, k) - v(s, k - 1));
      const by = order(rise).map((k) => k + 1);
      if (rise[by[0]! - 1]! <= 0) return null;
      return pickCategory(chart, `Compared with the previous ${sc.one}, ${qty(s)} increased the most in {}.`, { op: 'best', xs: idx.slice(1).map((k) => two('diff', cell(s, k), cell(s, k - 1))), dir: 'high', offset: 1 }, by[0]!, [{ v: order(S[s]!)[0]!, err: 'wrong-period' }, { v: by[0]! - 1, err: 'wrong-period' }, { v: by[by.length - 1]!, err: 'sort-direction' }, { v: by[1]!, err: 'misread-scale' }, { v: by[2]!, err: 'misread-scale' }], `Changes from one ${sc.one} to the next: ${idx.slice(1).map((k) => `${cats[k]} ${rise[k - 1]! >= 0 ? '+' : '−'}${n0(Math.abs(rise[k - 1]!))}`).join(', ')}. The highest value is not the largest increase.`);
    }
    case 'mean': {
      const x = (total(S[s]!) / n) * mult;
      const sorted = [...S[s]!].sort((a, b) => a - b);
      return closest(chart, `The average (arithmetic mean) of ${qty(s)} over the ${n} ${sc.many} was approximately {} ${sc.base}.`, scaled({ e: 'mean', xs: idx.map((k) => cell(s, k)) }), x, [...unitsTrap(x / mult), { v: ((sorted[0]! + sorted[n - 1]!) / 2) * mult, err: 'mean-vs-median' }, ...(o !== s ? [{ v: (total(S[o]!) / n) * mult, err: 'wrong-series' as const }] : []), { v: sorted[n - 1]! * mult, err: 'wrong-period' }], amount, u, u / 5, `Sum ${n0(total(S[s]!))} / ${n} = ${n0(x / mult)}${inUnits}.`);
    }
    case 'widest-gap': {
      const gap = idx.map((k) => v(s, k) - v(o, k));
      const by = order(gap);
      if (gap[by[2]!]! <= 0) return null; // au moins trois catégories où la première série dépasse l'autre
      return pickCategory(chart, `${cap(qty(s))} exceeded ${qty(o)} by the greatest margin ${sc.prep} {}.`, { op: 'best', xs: idx.map((k) => two('diff', cell(s, k), cell(o, k))), dir: 'high' }, by[0]!, [{ v: order(S[s]!)[0]!, err: 'wrong-period' }, { v: by[n - 1]!, err: 'wrong-series' }, { v: order(S[o]!)[n - 1]!, err: 'one-condition' }, { v: by[1]!, err: 'misread-scale' }, { v: by[2]!, err: 'misread-scale' }], `Differences: ${idx.map((k) => `${cats[k]} ${gap[k]! >= 0 ? '' : '−'}${n0(Math.abs(gap[k]!))}`).join(', ')}.`);
    }
    case 'share-points': {
      const [i, j] = c < d ? [c, d] : [d, c];
      const [a, b] = [(v(s, i) / T[i]!) * 100, (v(s, j) / T[j]!) * 100];
      const x = Math.abs(b - a);
      const link = sc.time ? `From ${cats[i]} to ${cats[j]}, the share of ${what(s)} in ${all} ${b > a ? 'rose' : 'fell'} by approximately {} percentage points.` : `The share of ${what(s)} in ${all} was approximately {} percentage points ${b > a ? 'lower' : 'higher'} ${at(i)} than ${at(j)}.`;
      return closest(chart, link, two('diff', percent(cell(s, j), tot(j)), percent(cell(s, i), tot(i))), x, [{ v: (x / a) * 100, err: 'pct-of-vs-change' }, { v: (Math.abs(v(s, j) - v(s, i)) / v(s, i)) * 100, err: 'raw-not-ratio' }, { v: b, err: 'one-condition' }], (y) => fmtN(y), 5, 1, `Shares: ${n0(v(s, i))} / ${n0(T[i]!)} = ${p1(a)} and ${n0(v(s, j))} / ${n0(T[j]!)} = ${p1(b)}. Difference: ${x.toFixed(1)} points.`, true);
    }
    case 'share-at-peak': {
      const high = r.chance(0.6);
      const by = order(T);
      if (!high) by.reverse();
      const k = by[0]!;
      const x = (v(s, k) / T[k]!) * 100;
      const own = order(S[s]!)[high ? 0 : n - 1]!;
      return closest(chart, `${cap(sc.prep)} the ${sc.one} with the ${high ? 'greatest' : 'smallest'} overall total, ${what(s)} accounted for approximately {} of that total.`, two('times', konst(100), two('quot', { e: 'at', s: [s], by: ser, dir: high ? 'high' : 'low' }, { e: 'at', s: ser, by: ser, dir: high ? 'high' : 'low' })), x, [{ v: (v(s, own) / T[own]!) * 100, err: 'wrong-period' }, { v: (v(s, k) / (T[k]! - v(s, k))) * 100, err: 'wrong-base' }, { v: (v(s, by[n - 1]!) / T[by[n - 1]!]!) * 100, err: 'sort-direction' }], pct, 5, 1, `Totals: ${idx.map((q) => `${cats[q]} ${n0(T[q]!)}`).join(', ')}. ${cats[k]}: ${n0(v(s, k))} / ${n0(T[k]!)} = ${p1(x)}.`, false, 100);
    }
    case 'mean-count': {
      const m = total(S[s]!) / n;
      const good = S[s]!.filter((x) => x > m).length;
      const sorted = [...S[s]!].sort((a, b) => a - b);
      const mid = (sorted[0]! + sorted[n - 1]!) / 2;
      const avg: GIExpr = { e: 'mean', xs: idx.map((k) => cell(s, k)) };
      return counted(chart, `${cap(qty(s))} was greater than its average (arithmetic mean) for the ${n} ${sc.many} ${sc.prep} {} of these ${sc.many}.`, { op: 'count-more', pairs: idx.map((k) => [cell(s, k), avg]) }, good, [{ v: n - good, err: 'complement' }, { v: S[s]!.filter((x) => x > mid).length, err: 'mean-vs-median' }], n, `Mean = ${n0(total(S[s]!))} / ${n} = ${n0(m)}. Values above it: ${idx.filter((k) => v(s, k) > m).map((k) => `${cats[k]} ${n0(v(s, k))}`).join(', ')}.`);
    }
    case 'above-mean': {
      const k = order(S[s]!)[0]!;
      const m = total(S[s]!) / n;
      const x = ((v(s, k) - m) / m) * 100;
      const others = (total(S[s]!) - v(s, k)) / (n - 1);
      return closest(chart, `${cap(qty(s))} ${at(k)} was approximately {} greater than the average (arithmetic mean) for the ${n} ${sc.many}.`, two('growth', { e: 'mean', xs: idx.map((q) => cell(s, q)) }, cell(s, k)), x, [...baseline(m, v(s, k)), { v: x + 100, err: 'pct-of-vs-change' }, { v: ((v(s, k) - m) / v(s, k)) * 100, err: 'wrong-base' }, { v: ((v(s, k) - others) / others) * 100, err: 'filter-skipped' }], pct, 5, 1, `Mean = ${n0(m)}. (${n0(v(s, k))} − ${n0(m)}) / ${n0(m)} = ${p1(x)}.`);
    }
    case 'rise-share': {
      const [i, j] = c < d ? [c, d] : [d, c];
      const [ds, dt] = [v(s, j) - v(s, i), T[j]! - T[i]!];
      if (ds <= 0 || dt <= 0 || ds >= dt) return null;
      const x = (ds / dt) * 100;
      return closest(chart, `The increase in ${what(s)} represents approximately {} of the increase in ${all} from ${cats[i]} to ${cats[j]}.`, percent(two('diff', cell(s, j), cell(s, i)), two('diff', tot(j), tot(i))), x, [{ v: (v(s, j) / T[j]!) * 100, err: 'share-of-total' }, { v: (ds / v(s, i)) * 100, err: 'pct-of-vs-change' }, { v: (ds / T[i]!) * 100, err: 'wrong-base' }], pct, 5, 1, `Increase in ${what(s)}: ${n0(ds)}. Increase in the total: ${n0(T[j]!)} − ${n0(T[i]!)} = ${n0(dt)}. ${n0(ds)} / ${n0(dt)} = ${p1(x)}.`, false, 100);
    }
    case 'projection': {
      const i = r.int(0, n - 2);
      const j = n - 1;
      const [a, b] = [v(s, i), v(s, j)];
      if (b === a) return null;
      const x = ((b * b) / a) * mult;
      const span = `from ${cats[i]} to ${cats[j]}`;
      return closest(chart, `${cap(qty(s))} changed by a certain percent ${span}. If it changes by that same percent again, starting from its ${cats[j]} value, it will be approximately {} ${sc.base}.`, scaled(two('quot', two('times', cell(s, j), cell(s, j)), cell(s, i))), x, [...unitsTrap(x / mult), { v: (2 * b - a) * mult, err: 'absolute-vs-percent' }, { v: b * mult, err: 'one-condition' }], amount, u, u / 5, `${n0(a)} to ${n0(b)}: multiplied by ${(b / a).toFixed(2)}. ${n0(b)} × ${(b / a).toFixed(2)} = ${n0(x / mult)}${inUnits}. Adding the same amount again would give ${n0(2 * b - a)}.`);
    }
    case 'group-share': {
      const k = r.int(2, 3);
      const from = r.int(0, n - k);
      const g = idx.slice(from, from + k);
      const [a, b] = [total(g.map((q) => v(s, q))), total(g.map((q) => T[q]!))];
      const x = (a / b) * 100;
      const naive = total(g.map((q) => (v(s, q) / T[q]!) * 100)) / k;
      const label = `${g.slice(0, -1).map((q) => cats[q]).join(', ')} and ${cats[g[k - 1]!]}`;
      return closest(chart, `For ${label} taken together, ${what(s)} accounted for approximately {} of ${all}.`, percent(add(...g.map((q) => cell(s, q))), add(...g.map(tot))), x, [{ v: naive, err: 'averaged-percents' }, { v: (a / (b - a)) * 100, err: 'wrong-base' }, { v: (total(S[s]!) / total(T)) * 100, err: 'filter-skipped' }, { v: (a / total(S[s]!)) * 100, err: 'share-of-total' }], pct, 5, 1, `${g.map((q) => n0(v(s, q))).join(' + ')} = ${n0(a)}. Totals: ${g.map((q) => n0(T[q]!)).join(' + ')} = ${n0(b)}. ${n0(a)} / ${n0(b)} = ${p1(x)}.`, false, 100);
    }
    case 'half-growth': {
      const k = Math.floor(n / 2);
      const [first, last] = [idx.slice(0, k), idx.slice(n - k)];
      const [a, b] = [total(first.map((q) => v(s, q))), total(last.map((q) => v(s, q)))];
      const x = (Math.abs(b - a) / a) * 100;
      return closest(chart, `Considering only ${qty(s)}, the combined value for the last ${k} ${sc.many} shown was approximately {} ${b > a ? 'greater' : 'less'} than the combined value for the first ${k}.`, two('growth', add(...first.map((q) => cell(s, q))), add(...last.map((q) => cell(s, q)))), x, [...baseline(a, b, k), { v: (b / a) * 100, err: 'pct-of-vs-change' }, { v: (Math.abs(b - a) / b) * 100, err: 'wrong-base' }, { v: (Math.abs(v(s, n - 1) - v(s, 0)) / v(s, 0)) * 100, err: 'wrong-period' }], pct, 5, 1, `First ${k}: ${first.map((q) => n0(v(s, q))).join(' + ')} = ${n0(a)}. Last ${k}: ${last.map((q) => n0(v(s, q))).join(' + ')} = ${n0(b)}. Change = ${p1(x)}.`, true);
    }
    case 'total-at-peaks': {
      const [hi, lo] = [order(S[s]!)[0]!, order(S[s]!)[n - 1]!];
      const x = (T[hi]! / T[lo]!) * 100;
      return closest(chart, `Compare two ${sc.many}: the one in which ${qty(s)} was highest and the one in which it was lowest. ${cap(all)} for the first was approximately {} of the corresponding value for the second.`, two('times', konst(100), two('quot', { e: 'at', s: ser, by: [s], dir: 'high' }, { e: 'at', s: ser, by: [s], dir: 'low' })), x, [{ v: (v(s, hi) / v(s, lo)) * 100, err: 'wrong-series' }, { v: 1e4 / x, err: 'wrong-base' }, { v: Math.abs(x - 100), err: 'pct-of-vs-change' }, { v: (Math.max(...T) / Math.min(...T)) * 100, err: 'wrong-period' }], pct, 5, 1, `Highest value for ${what(s)}: ${cats[hi]} (total ${n0(T[hi]!)}). Lowest: ${cats[lo]} (total ${n0(T[lo]!)}). ${n0(T[hi]!)} / ${n0(T[lo]!)} = ${p1(x)}.`);
    }
  }
  return null;
}

function buildPie(name: string, r: Rng, { chart }: Drawn): GIBlank | null {
  const vs = chart.series[0]!.values;
  const names = chart.categories;
  const sum = total(vs);
  const whole = add(...vs.map((_, k) => cell(0, k)));
  const [i, j, k] = r.sample(vs.map((_, x) => x), 3) as [number, number, number];
  const [a, b] = [vs[i]!, vs[j]!];
  const share = (x: number) => (x / sum) * 100;
  const times = (x: number) => `${fmtN(x, Number.isInteger(x) ? 0 : 1)} times`;
  switch (name) {
    case 'pie-share':
      return closest(chart, `${names[i]} represents approximately {} of the total.`, percent(cell(0, i), whole), share(a), [{ v: (a / (sum - a)) * 100, err: 'wrong-base' }, { v: share(b), err: 'wrong-period' }, { v: a < Math.max(...vs) ? (a / Math.max(...vs)) * 100 : -1, err: 'wrong-period' }], pct, 5, 1, `Total ${n0(sum)}. ${n0(a)} / ${n0(sum)} = ${p1(share(a))}.`, false, 100);
    case 'pie-times': {
      if (a / b < 1.3) return null;
      return closest(chart, `${names[i]} is approximately {} as large as ${names[j]}.`, two('quot', cell(0, i), cell(0, j)), a / b, [{ v: a / b - 1, err: 'pct-of-vs-change' }, { v: a / vs[k]!, err: 'wrong-period' }, { v: a / b + 1, err: 'pct-of-vs-change' }], times, 0.5, 0.1, `${n0(a)} / ${n0(b)} = ${(a / b).toFixed(2)}.`);
    }
    case 'pie-two':
      return closest(chart, `Together, ${names[i]} and ${names[j]} represent approximately {} of the total.`, percent(add(cell(0, i), cell(0, j)), whole), share(a + b), [{ v: ((a + b) / (sum - a - b)) * 100, err: 'wrong-base' }, { v: share(Math.max(a, b)), err: 'sum-of-parts' }, { v: 100 - share(a + b), err: 'complement' }], pct, 5, 1, `(${n0(a)} + ${n0(b)}) / ${n0(sum)} = ${p1(share(a + b))}.`, false, 100);
    case 'pie-gap': {
      if (a <= b) return null;
      return closest(chart, `${names[i]} exceeds ${names[j]} by approximately {} of the total.`, percent(two('diff', cell(0, i), cell(0, j)), whole), share(a - b), [{ v: ((a - b) / b) * 100, err: 'wrong-base' }, { v: ((a - b) / a) * 100, err: 'wrong-base' }, { v: share(a), err: 'one-condition' }], pct, 5, 1, `(${n0(a)} − ${n0(b)}) / ${n0(sum)} = ${p1(share(a - b))}. The base is the total, not ${names[j]}.`, false, 100);
    }
    case 'pie-rest': {
      const x = (a / (sum - b)) * 100;
      return closest(chart, `If ${names[j]} were excluded, ${names[i]} would represent approximately {} of what remains.`, percent(cell(0, i), two('diff', whole, cell(0, j))), x, [{ v: share(a), err: 'share-of-total' }, { v: (a / (sum - a - b)) * 100, err: 'wrong-base' }, { v: share(a) + share(b), err: 'sum-of-parts' }], pct, 5, 1, `Remaining: ${n0(sum)} − ${n0(b)} = ${n0(sum - b)}. ${n0(a)} / ${n0(sum - b)} = ${p1(x)}. Out of the original total it was ${p1(share(a))}.`, false, 100);
    }
    case 'pie-after': {
      const g = r.pick([20, 40, 50, 60, 100]);
      const na = a * (1 + g / 100);
      const x = (na / (sum + na - a)) * 100;
      const grown = two('times', konst(1 + g / 100), cell(0, i));
      return closest(chart, `If ${names[i]} increased by ${g}% and every other category stayed the same, ${names[i]} would represent approximately {} of the new total.`, percent(grown, add(grown, ...vs.flatMap((_, q) => (q === i ? [] : [cell(0, q)])))), x, [{ v: share(na), err: 'wrong-base' }, { v: Math.min(99, share(a) + g), err: 'pct-of-vs-change' }, { v: share(a), err: 'share-of-total' }], pct, 5, 1, `${names[i]}: ${n0(a)} × ${(1 + g / 100).toFixed(1)} = ${n0(na)}. New total: ${n0(sum + na - a)}. ${n0(na)} / ${n0(sum + na - a)} = ${p1(x)}. Keeping the old total would give ${p1(share(na))}.`, false, 100);
    }
    case 'pie-shift': {
      const m = r.pick([20, 25, 40, 50]);
      const moved = (a * m) / 100;
      const x = share(b + moved);
      return closest(chart, `If ${m}% of ${names[i]} were moved to ${names[j]}, ${names[j]} would represent approximately {} of the total.`, percent(add(cell(0, j), two('times', konst(m / 100), cell(0, i))), whole), x, [{ v: ((b + moved) / (sum + moved)) * 100, err: 'wrong-base' }, { v: Math.min(99, share(b) + m), err: 'percent-not-amount' }, { v: share(b * (1 + m / 100)), err: 'wrong-period' }, { v: share(b), err: 'share-of-total' }], pct, 5, 1, `Moved: ${m}% of ${n0(a)} = ${n0(moved)}. ${names[j]}: ${n0(b)} + ${n0(moved)} = ${n0(b + moved)}. The total stays ${n0(sum)}, so ${p1(x)}.`, false, 100);
    }
  }
  return null;
}

function buildScatter(name: string, r: Rng, { chart, known }: Drawn): GIBlank | null {
  if (name === 'corr' || name === 'quadrant') {
    const b = known.find((x) => (x.spec.op === 'corr') === (name === 'corr'))!;
    const v = solveGI(chart, b.spec);
    return { ...b, explanation: name === 'corr' ? `As one variable increases, the other ${v.value > 0 ? 'tends to increase' : v.value < 0 ? 'tends to decrease' : 'shows no consistent trend'}.` : `${v.value} points are both to the right of the vertical value and above the horizontal one.` };
  }
  const pts = chart.points!;
  const x = chart.xMin! + chart.xStep! * r.int(1, 4);
  const y = chart.yMin + chart.yStep * r.int(1, 5);
  const label = (s: string) => s[0]!.toLowerCase() + s.slice(1);
  const [X, Y] = [label(chart.xLabel), label(chart.yLabel)];
  const right = pts.filter((p) => p[0] > x);
  const left = pts.filter((p) => p[0] < x);
  const up = (s: typeof pts) => s.filter((p) => p[1] > y).length;
  if (right.length < 4 || left.length < 4) return null;
  const [sr, sl] = [(100 * up(right)) / right.length, (100 * up(left)) / left.length];
  const gap = name === 'cond-gap';
  const spec: GISpec = { op: 'cond-share', x, y, ...(gap ? { minusLeft: true } : {}) };
  const truth = solveGI(chart, spec);
  if (truth.invalid || truth.value <= 0 || (!gap && truth.value >= 100)) return null;
  const good = gap ? sr - sl : sr;
  const text = gap
    ? `The percent of points with ${Y} greater than ${n0(y)} is approximately {} percentage points higher among the points with ${X} greater than ${n0(x)} than among the other points.`
    : `Of the points with ${X} greater than ${n0(x)}, approximately {} have ${Y} greater than ${n0(y)}.`;
  if (Math.abs(good - truth.value) > 1e-9) return disagree(text);
  const all = pts.length;
  const raw: Cand[] = gap
    ? [{ v: sr, err: 'one-condition' }, { v: (100 * (up(right) - up(left))) / all, err: 'share-of-total' }, { v: sl, err: 'sort-direction' }]
    : [{ v: (100 * up(right)) / all, err: 'share-of-total' }, { v: (100 * up(right)) / Math.max(1, up(pts)), err: 'wrong-base' }, { v: (100 * right.length) / all, err: 'one-condition' }];
  const floor = Math.max(closestFloor(truth), 6);
  const b = closestBlankV3(text, spec, truth, floor, 10, raw, gap ? (v) => fmtN(v) : pct, 5, 1, gap ? Infinity : 100);
  return b && { ...b, explanation: `Right of ${n0(x)}: ${up(right)} of ${right.length} points are above ${n0(y)} (${p1(sr)}).${gap ? ` Other points: ${up(left)} of ${left.length} (${p1(sl)}). Difference: ${good.toFixed(1)} points.` : ` The base is these ${right.length} points, not all ${all}.`}` };
}

// ---------------------------------------------------------------------------
// Génération
// ---------------------------------------------------------------------------

const SHAPES: Record<number, Array<[Shape, number]>> = {
  1: [['axes', 0.7], ['pie', 0.3]],
  2: [['axes', 0.65], ['pie', 0.2], ['scatter', 0.15]],
  3: [['axes', 0.65], ['pie', 0.15], ['scatter', 0.2]],
  4: [['axes', 0.7], ['pie', 0.12], ['scatter', 0.18]],
  5: [['axes', 0.75], ['pie', 0.12], ['scatter', 0.13]],
};

const giId = (level: number, seed: number) => `gen:gi:${GI_VERSION}:${level}:${seed}`;

function generateOnce(level: number, seed: number): GIQuestion | null {
  const r = rng(seed);
  let p = r.next();
  const shape = SHAPES[level]!.find(([, w]) => (p -= w) < 0)?.[0] ?? 'axes';
  const drawn = shape === 'axes' ? drawAxes(r, level) : shape === 'pie' ? drawPie(r, level) : drawScatter(r, level);
  if (!drawn) return null;
  const fits = (f: Family) => f.shape === shape && (!f.time || drawn.sc?.time) && (!f.multi || drawn.chart.series.length > 1);
  const own = r.shuffle(GI4_FAMILIES.filter((f) => fits(f) && f.levels.includes(level)));
  const easier = r.shuffle(GI4_FAMILIES.filter((f) => fits(f) && f.levels.includes(level - 1) && !f.levels.includes(level)));
  // Premier menu du niveau ; le second, une fois sur trois, du niveau précédent.
  const list = r.chance(0.33) ? [own[0]!, ...easier, ...own.slice(1)] : [...own, ...easier];
  const blanks: GIBlank[] = [];
  for (const f of list) {
    if (blanks.length === 2) break;
    if (!blanks.length && !own.includes(f)) continue;
    for (let k = 0; k < 6; k++) {
      const b = shape === 'axes' ? buildAxes(f.name, r, drawn) : shape === 'pie' ? buildPie(f.name, r, drawn) : buildScatter(f.name, r, drawn);
      // Une option « lecture décalée » de trop : le menu n'aurait presque plus de piège de raisonnement.
      if (!b || (k < 4 && b.match === 'closest' && b.errors.filter((e) => e === 'misread-scale').length > 1)) continue;
      blanks.push({ ...b, family: f.name });
      break;
    }
  }
  if (blanks.length < 2) return null;
  const q: GIQuestion = { kind: 'GI', id: giId(level, seed), level, seed, context: drawn.id, chart: drawn.chart, instructions: INSTRUCTIONS, blanks: r.shuffle(blanks) as [GIBlank, GIBlank] };
  return validateGI(q).ok ? q : null;
}

/** `version` : la dernière par défaut ; 1 à 3 pour rejouer à l'identique une question déjà créée. */
export function generateGI(level: number, seed: number, maxTries = 40, version: number = GI_VERSION): { q: GIQuestion; tries: number } | null {
  if (version < 4) return generateFrozenGI(level, seed, maxTries, version);
  for (let k = 0; k < maxTries; k++) {
    const q = generateOnce(level, derive(seed, k));
    if (q) return { q, tries: k + 1 };
  }
  return null;
}
