// Table Analysis, version 2 (27/12) : la difficulté vient du raisonnement, pas du nombre de lignes.
//  - niveau 1 : une opération ; niveau 5 : quatre opérations enchaînées ; 15 lignes au plus ;
//  - colonnes liées entre elles (activité, moyens, taux), donc des ratios et des totaux qui ont un sens ;
//  - chaque affirmation vise une erreur précise : quand c'est possible, le seuil est placé entre le bon
//    résultat et celui de l'erreur, qui mène alors à la mauvaise réponse (`trapFlips`).
// Le générateur calcule lui-même la réponse ; le résolveur (solveTA) la recalcule depuis `spec`.

import { derive, rng, type Rng } from './rng.ts';
import { fmt, FORMAT_TEXT, generateTAv1, median, requiredMargin, solveTA, validateTA } from './ta.ts';
import type { NamedError, TACmp, TACond, TAColumn, TAFormat, TANum, TAQty, TAQuestion, TASet, TASpec, TAStatement } from './types.ts';

export const TA_VERSION = 2;
export const TA_SUPPORTED_VERSIONS = [1, 2];

// ---------------------------------------------------------------------------
// Scénarios : activité (deux années), moyens, taux
// ---------------------------------------------------------------------------

interface Scenario {
  id: string;
  title: string;
  /** Une ligne, en minuscules (« region »), et son pluriel. */
  one: string;
  many: string;
  names: string[];
  /** Activité annuelle : libellé sans l'année, nom dans une phrase (singulier), définition, bornes et pas d'arrondi. */
  activity: { label: string; noun: string; what: string; min: number; max: number; step: number };
  /** Moyens : nombre entier exact ; `per` = activité par unité de moyens. */
  means: { label: string; definition: string; per: [number, number]; ratio: string };
  /** Taux (% de l'activité 2023) : `part` = la quantité correspondante, `overall` = le taux d'un groupe. */
  rate: { label: string; definition: string; min: number; max: number; part: string; overall: string };
}

const letters = (prefix: string) => 'ABCDEFGHIJKLMNOPQRST'.split('').map((c) => `${prefix} ${c}`);

const SCENARIOS: Scenario[] = [
  {
    id: 'sales', title: 'Regional results of a retail company', one: 'region', many: 'regions',
    names: ['North', 'South', 'East', 'West', 'Central', 'Coastal', 'Mountain', 'Lakes', 'Delta', 'Plains', 'Harbor', 'Valley', 'Prairie', 'Ridge', 'Bay', 'Highlands', 'Islands', 'Riverside'],
    activity: { label: 'Revenue', noun: 'revenue', what: 'Revenue, in millions of dollars', min: 60, max: 600, step: 1 },
    means: { label: 'Stores', definition: 'Number of stores open in 2023.', per: [3, 9], ratio: 'revenue per store (in millions of dollars)' },
    rate: { label: 'Margin (%)', definition: 'Operating profit in 2023 as a percent of 2023 revenue.', min: 3, max: 24, part: 'operating profit (in millions of dollars)', overall: 'operating profit as a percent of revenue' },
  },
  {
    id: 'hospital', title: 'Departments of a regional hospital network', one: 'department', many: 'departments',
    names: ['Cardiology', 'Oncology', 'Neurology', 'Pediatrics', 'Orthopedics', 'Dermatology', 'Urology', 'Nephrology', 'Geriatrics', 'Pulmonology', 'Rheumatology', 'Hematology', 'Psychiatry', 'Radiology', 'Obstetrics', 'Emergency', 'Allergy', 'Vascular'],
    activity: { label: 'Patients', noun: 'the number of patients', what: 'Number of patients treated', min: 400, max: 6000, step: 10 },
    means: { label: 'Physicians', definition: 'Number of physicians employed in 2023.', per: [60, 180], ratio: 'the number of patients per physician' },
    rate: { label: 'Readmitted (%)', definition: 'Percent of 2023 patients who were readmitted within 30 days.', min: 2, max: 20, part: 'the number of readmitted patients', overall: 'the percent of patients who were readmitted' },
  },
  {
    id: 'schools', title: 'School districts of a state', one: 'district', many: 'districts',
    names: letters('District'),
    activity: { label: 'Students', noun: 'enrollment', what: 'Number of students enrolled', min: 1000, max: 20000, step: 100 },
    means: { label: 'Teachers', definition: 'Number of full-time teachers in 2023.', per: [12, 26], ratio: 'the number of students per teacher' },
    rate: { label: 'Bus riders (%)', definition: 'Percent of 2023 students who took a school bus.', min: 15, max: 75, part: 'the number of students who took a school bus', overall: 'the percent of students who took a school bus' },
  },
  {
    id: 'transit', title: 'Bus lines of a city', one: 'line', many: 'lines',
    names: Array.from({ length: 18 }, (_, i) => `Line ${i + 1}`),
    activity: { label: 'Trips', noun: 'the number of trips', what: 'Number of bus trips operated', min: 2000, max: 30000, step: 100 },
    means: { label: 'Buses', definition: 'Number of buses assigned to the line in 2023.', per: [600, 1500], ratio: 'the number of trips per bus' },
    rate: { label: 'Late (%)', definition: 'Percent of 2023 trips that arrived late.', min: 3, max: 35, part: 'the number of late trips', overall: 'the percent of trips that arrived late' },
  },
  {
    id: 'labs', title: 'Research laboratories of a university', one: 'laboratory', many: 'laboratories',
    names: letters('Lab'),
    activity: { label: 'Papers', noun: 'the number of papers', what: 'Number of papers published', min: 30, max: 260, step: 1 },
    means: { label: 'Researchers', definition: 'Number of researchers in 2023.', per: [1.2, 4], ratio: 'the number of papers per researcher' },
    rate: { label: 'International (%)', definition: 'Percent of 2023 papers with at least one co-author abroad.', min: 10, max: 70, part: 'the number of papers with a co-author abroad', overall: 'the percent of papers with a co-author abroad' },
  },
  {
    id: 'freight', title: 'Depots of a logistics company', one: 'depot', many: 'depots',
    names: ['Ashford', 'Brimley', 'Calder', 'Dunmore', 'Elston', 'Fairhaven', 'Glenrock', 'Halston', 'Irvale', 'Jasper', 'Kingsley', 'Lanford', 'Marlow', 'Northam', 'Oakridge', 'Pelham', 'Redford', 'Stanton'],
    activity: { label: 'Shipments', noun: 'the number of shipments', what: 'Number of shipments sent', min: 1000, max: 15000, step: 50 },
    means: { label: 'Trucks', definition: 'Number of trucks based at the depot in 2023.', per: [90, 260], ratio: 'the number of shipments per truck' },
    rate: { label: 'Damaged (%)', definition: 'Percent of 2023 shipments with at least one damaged item.', min: 1, max: 12, part: 'the number of damaged shipments', overall: 'the percent of shipments that were damaged' },
  },
  {
    id: 'farms', title: 'Farms in an agricultural cooperative', one: 'farm', many: 'farms',
    names: ['Ashgrove', 'Briar', 'Clearbrook', 'Dalewood', 'Elmfield', 'Foxhill', 'Greenacre', 'Hollins', 'Ivybank', 'Juniper', 'Kestrel', 'Larkspur', 'Nettlebed', 'Pinewood', 'Rowan', 'Sedgemoor', 'Tansy', 'Willowmere'],
    activity: { label: 'Harvest', noun: 'the harvest', what: 'Wheat harvested, in metric tons', min: 200, max: 3000, step: 10 },
    means: { label: 'Hectares', definition: 'Number of hectares planted with wheat in 2023.', per: [3, 9], ratio: 'the harvest per hectare (in metric tons)' },
    rate: { label: 'Organic (%)', definition: 'Percent of the 2023 harvest certified organic.', min: 5, max: 70, part: 'the organic harvest (in metric tons)', overall: 'the percent of the harvest that was organic' },
  },
  {
    id: 'trials', title: 'Sites of a multi-center clinical trial', one: 'site', many: 'sites',
    names: letters('Site'),
    activity: { label: 'Enrolled', noun: 'enrollment', what: 'Number of participants enrolled', min: 60, max: 700, step: 1 },
    means: { label: 'Nurses', definition: 'Number of research nurses in 2023.', per: [8, 26], ratio: 'the number of participants per nurse' },
    rate: { label: 'Dropouts (%)', definition: 'Percent of 2023 participants who left the trial early.', min: 3, max: 30, part: 'the number of participants who left early', overall: 'the percent of participants who left early' },
  },
  {
    id: 'hotels', title: 'Hotels of a tourism group', one: 'hotel', many: 'hotels',
    names: ['Alba', 'Belvedere', 'Corona', 'Dorada', 'Esplanade', 'Fontana', 'Granada', 'Horizon', 'Imperial', 'Jardin', 'Lagoon', 'Majestic', 'Nautica', 'Orion', 'Palace', 'Regent', 'Solaris', 'Terrace'],
    activity: { label: 'Nights', noun: 'the number of nights sold', what: 'Number of guest nights sold', min: 4000, max: 60000, step: 100 },
    means: { label: 'Rooms', definition: 'Number of rooms in 2023.', per: [130, 300], ratio: 'the number of nights sold per room' },
    rate: { label: 'Business (%)', definition: 'Percent of 2023 nights sold to business travelers.', min: 8, max: 65, part: 'the number of nights sold to business travelers', overall: 'the percent of nights sold to business travelers' },
  },
  {
    id: 'museums', title: 'Museums of a region', one: 'museum', many: 'museums',
    names: ['Archaeology', 'Aviation', 'Botany', 'Ceramics', 'Costume', 'Design', 'Fine Arts', 'Folk Art', 'Geology', 'History', 'Maritime', 'Modern Art', 'Music', 'Photography', 'Railway', 'Science', 'Textile', 'Zoology'],
    activity: { label: 'Visits', noun: 'the number of visits', what: 'Number of visits', min: 5000, max: 90000, step: 100 },
    means: { label: 'Employees', definition: 'Number of employees in 2023.', per: [500, 1600], ratio: 'the number of visits per employee' },
    rate: { label: 'Free entry (%)', definition: 'Percent of 2023 visits with free admission.', min: 10, max: 60, part: 'the number of free visits', overall: 'the percent of visits that were free' },
  },
  {
    id: 'wind', title: 'Wind farms of an energy producer', one: 'wind farm', many: 'wind farms',
    names: letters('Farm'),
    activity: { label: 'Output', noun: 'output', what: 'Electricity produced, in gigawatt-hours', min: 50, max: 700, step: 1 },
    means: { label: 'Turbines', definition: 'Number of turbines in service in 2023.', per: [4, 11], ratio: 'the output per turbine (in gigawatt-hours)' },
    rate: { label: 'Exported (%)', definition: 'Percent of the 2023 output sold abroad.', min: 5, max: 55, part: 'the exported output (in gigawatt-hours)', overall: 'the percent of the output that was exported' },
  },
  {
    id: 'calls', title: 'Call centers of an insurance company', one: 'center', many: 'centers',
    names: ['Avalon', 'Brimford', 'Colton', 'Denby', 'Everly', 'Farley', 'Granton', 'Hartwell', 'Inverness', 'Kirkby', 'Linden', 'Milford', 'Newbury', 'Orwell', 'Preston', 'Selby', 'Tilbury', 'Weston'],
    activity: { label: 'Calls', noun: 'the number of calls', what: 'Number of calls answered, in thousands', min: 40, max: 500, step: 1 },
    means: { label: 'Agents', definition: 'Number of agents employed in 2023.', per: [2, 6], ratio: 'the number of calls per agent (in thousands)' },
    rate: { label: 'Transferred (%)', definition: 'Percent of 2023 calls transferred to another service.', min: 4, max: 40, part: 'the number of transferred calls (in thousands)', overall: 'the percent of calls that were transferred' },
  },
];

/** Colonnes : activité 2022, activité 2023, moyens, taux. */
const [A, B, S, P] = [0, 1, 2, 3] as const;
const COLS = [A, B, S, P];

// ---------------------------------------------------------------------------
// Familles : nombre d'opérations enchaînées et niveaux
// ---------------------------------------------------------------------------

export type TA2Family =
  | 'rank' | 'median' | 'half' | 'count' | 'lookup'
  | 'two-conditions' | 'change' | 'same-extremes' | 'growers' | 'ratio' | 'above-median'
  | 'top-share' | 'every' | 'ratio-gap' | 'group-mean' | 'top-count' | 'part'
  | 'group-growth' | 'top-vs-bottom' | 'every-decline' | 'part-gap' | 'group-fastest' | 'pct-above-median'
  | 'overall-rate' | 'group-top-share' | 'projection' | 'group-ratio' | 'two-condition-share' | 'part-of-group';

export const TA2_LEVELS: Record<number, { rows: [number, number]; steps: number; families: TA2Family[] }> = {
  1: { rows: [6, 8], steps: 1, families: ['rank', 'median', 'half', 'count', 'lookup'] },
  2: { rows: [8, 10], steps: 2, families: ['two-conditions', 'change', 'same-extremes', 'growers', 'ratio', 'above-median'] },
  3: { rows: [9, 12], steps: 3, families: ['top-share', 'every', 'ratio-gap', 'group-mean', 'top-count', 'part'] },
  4: { rows: [10, 13], steps: 3, families: ['group-growth', 'top-vs-bottom', 'every-decline', 'part-gap', 'group-fastest', 'pct-above-median'] },
  5: { rows: [12, 15], steps: 4, families: ['overall-rate', 'group-top-share', 'projection', 'group-ratio', 'two-condition-share', 'part-of-group'] },
};

// ---------------------------------------------------------------------------
// Tableau
// ---------------------------------------------------------------------------

interface Table {
  sc: Scenario;
  names: string[];
  columns: TAColumn[];
  rows: number[][];
}

function makeTable(r: Rng, level: number): Table {
  const sc = r.pick(SCENARIOS);
  const n = r.int(...TA2_LEVELS[level]!.rows);
  const { activity: a, means: m, rate: p } = sc;
  const snap = (x: number) => Math.max(a.step, Math.round(x / a.step) * a.step);
  const rows = r.sample(sc.names, n).map(() => {
    const y22 = snap(a.min * (a.max / a.min) ** r.next());
    // Croissance de −30 % à +45 %, jamais trop proche de zéro.
    const g = (r.chance(0.38) ? -1 : 1) * (0.03 + r.next() * (0.3 + 0.12 * r.next()));
    const y23 = snap(y22 * (1 + g));
    const per = m.per[0] + r.next() * (m.per[1] - m.per[0]);
    return [y22, y23, Math.max(2, Math.round(y23 / per)), Math.round((p.min + r.next() * (p.max - p.min)) * 10) / 10];
  });
  const names = r.sample(sc.names, n);
  const columns: TAColumn[] = [
    { key: 'y22', label: `${a.label} 2022`, definition: `${a.what} in 2022.`, decimals: 0 },
    { key: 'y23', label: `${a.label} 2023`, definition: `${a.what} in 2023.`, decimals: 0 },
    { key: 'means', label: m.label, definition: m.definition, decimals: 0, exact: true },
    { key: 'rate', label: p.label, definition: p.definition, decimals: 1 },
  ];
  return { sc, names, columns, rows };
}

// ---------------------------------------------------------------------------
// Outils de construction
// ---------------------------------------------------------------------------

interface Built {
  spec: TASpec;
  text: string;
  answer: boolean;
  trap: NamedError;
  trapFlips: boolean;
  explanation: string;
}

const NICE = [5000, 1000, 500, 100, 50, 10, 5, 1, 0.5, 0.1, 0.05, 0.01];

/** Valeur la plus ronde de [lo, hi], la plus proche possible de `target` ; null si rien ne tient. */
function roundIn(target: number, lo: number, hi: number, decimals: number): number | null {
  for (const step of NICE) {
    if (step < 10 ** -decimals - 1e-12) break;
    const t = Number((Math.round(target / step) * step).toFixed(decimals));
    if (t > 0 && t >= lo - 1e-9 && t <= hi + 1e-9) return t;
  }
  return null;
}

/**
 * Seuil d'une comparaison. Si l'erreur visée donne un résultat assez différent, le seuil tombe entre
 * les deux : celui qui se trompe répond à l'envers. Sinon, un seuil proche du bon résultat.
 */
function threshold(r: Rng, truth: number, wrong: number | null, gap: number, decimals: number): { t: number; flips: boolean } | null {
  if (wrong !== null && Math.abs(wrong - truth) >= 2 * gap) {
    const sgn = Math.sign(wrong - truth);
    const room = Math.min(Math.abs(wrong - truth) - 2 * gap, 5 * gap);
    const target = truth + sgn * (gap + r.next() * room);
    const near = truth + sgn * gap;
    const far = wrong - sgn * gap;
    const t = roundIn(target, Math.min(near, far), Math.max(near, far), decimals);
    if (t !== null) return { t, flips: true };
  }
  const sgn = r.chance(0.5) ? 1 : -1;
  const [near, far] = [truth + sgn * gap, truth + sgn * 6 * gap];
  const t = roundIn(truth + sgn * gap * (1.5 + 2 * r.next()), Math.min(near, far), Math.max(near, far), decimals);
  return t === null ? null : { t, flips: false };
}

const holds = (v: number, cmp: TACmp, t: number) => (cmp === '>' ? v > t : cmp === '<' ? v < t : cmp === '>=' ? v >= t : v <= t);
const WORD: Record<TACmp, string> = { '>': 'greater than', '<': 'less than', '>=': 'at least', '<=': 'at most' };
const col = (c: number): TAQty => ({ q: 'col', col: c });
const konst = (v: number): TANum => ({ n: 'const', v });
const agg = (fn: 'sum' | 'mean' | 'median', q: TAQty, set: TASet): TANum => ({ n: 'agg', fn, q, set });
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const mean = (xs: number[]) => sum(xs) / xs.length;
const f1 = (x: number) => fmt(x, 1);
/** Décimales d'un résultat calculé : 0 au-dessus de 100, sinon 1 (2 sous 10). */
const decFor = (x: number) => (Math.abs(x) >= 100 ? 0 : Math.abs(x) >= 10 ? 1 : 2);
const show = (x: number) => fmt(x, decFor(x));

function build(f: TA2Family, r: Rng, { sc, names, columns, rows }: Table): Built | null {
  const n = rows.length;
  const all = rows.map((_, i) => i);
  const label = (c: number) => columns[c]!.label;
  const at = (i: number, c: number) => rows[i]![c]!;
  const val = (i: number, c: number) => fmt(at(i, c), columns[c]!.decimals);
  const vals = (c: number, set = all) => set.map((i) => at(i, c));
  const order = (key: (i: number) => number, set = all) => [...set].sort((x, y) => key(y) - key(x));
  const byCol = (c: number, set = all) => order((i) => at(i, c), set);
  const growth = (i: number) => ((at(i, B) - at(i, A)) / at(i, A)) * 100;
  const per = (i: number) => at(i, B) / at(i, S);
  const part = (i: number) => (at(i, B) * at(i, P)) / 100;
  const list = (set: number[], c: number) => set.map((i) => `${names[i]} ${val(i, c)}`).join(', ');
  const many = (k: number) => `${k} ${k === 1 ? sc.one : sc.many}`;
  const nameList = (set: number[]) => set.map((i) => names[i]).join(', ');
  const cmp: TACmp = r.chance(0.5) ? '>' : '<';
  const gapOf = (x: number, c?: number) => (c === P ? 0.8 : Math.max(Math.abs(x) * 0.03, c === undefined ? 0 : 2));

  /** Comparaison d'un résultat à un seuil placé selon l'erreur visée. */
  const versus = (left: TANum, truth: number, wrong: number | null, gap: number, trap: NamedError, text: (cmp: string, t: string) => string, explanation: string, o: { decimals?: number; unit?: string } = {}): Built | null => {
    const decimals = o.decimals ?? decFor(truth);
    const th = threshold(r, truth, wrong, gap, decimals);
    if (!th) return null;
    const shown = fmt(th.t, Number.isInteger(th.t) ? 0 : decimals) + (o.unit ?? '');
    return { spec: { op: 'compare', left, cmp, right: konst(th.t) }, text: text(WORD[cmp], shown), answer: holds(truth, cmp, th.t), trap, trapFlips: th.flips, explanation };
  };

  /** « At least k … » ou « fewer than k … » : k placé entre le bon compte et le compte erroné. */
  const atLeast = (set: TASet, count: number, wrong: number, max: number, trap: NamedError, text: (k: string) => string, explanation: string): Built | null => {
    const flips = count !== wrong;
    const k = count > wrong ? r.int(Math.max(wrong + 1, count - 1), count) : count < wrong ? r.int(count + 1, Math.min(wrong, count + 2)) : count + r.int(0, 1);
    if (k < 2 || k > max) return null;
    // Les deux tournures équilibrent les vrais et les faux (l'erreur visée compte souvent trop de lignes).
    const least = r.chance(0.5);
    const sentence = text(`${least ? 'at least' : 'fewer than'} ${k}`);
    return { spec: { op: 'compare', left: { n: 'count', set }, cmp: least ? '>=' : '<', right: konst(k) }, text: sentence[0]!.toUpperCase() + sentence.slice(1), answer: least ? count >= k : count < k, trap, trapFlips: flips, explanation };
  };

  /** Condition gardant de `lo` à `hi` lignes de `from`, seuil rond entre deux valeurs. */
  const filterOn = (c: number, lo: number, hi: number, from = all): { cond: TACond; set: number[]; phrase: string } | null => {
    const high = r.chance(0.6);
    const sorted = byCol(c, from);
    if (!high) sorted.reverse();
    const keep = r.int(lo, Math.min(hi, from.length - 1));
    const a = at(sorted[keep - 1]!, c);
    const b = at(sorted[keep]!, c);
    const u = 10 ** -columns[c]!.decimals;
    const t = roundIn((a + b) / 2, Math.min(a, b) + u, Math.max(a, b) - u, columns[c]!.decimals);
    if (t === null) return null;
    const cond: TACond = { q: col(c), cmp: high ? '>' : '<', t };
    return { cond, set: sorted.slice(0, keep), phrase: `${label(c)} ${high ? 'greater' : 'less'} than ${fmt(t, columns[c]!.decimals)}` };
  };

  switch (f) {
    // --- Une opération ------------------------------------------------------
    case 'rank': {
      const c = r.pick(COLS);
      const k = Math.min(3, Math.floor(n / 2));
      const high = r.chance(0.5);
      const sorted = byCol(c);
      if (!high) sorted.reverse();
      const want = r.chance(0.5);
      const row = r.pick(want ? sorted.slice(0, k) : sorted.slice(n - k));
      if (vals(c).filter((v) => v === at(row, c)).length > 1) return null;
      return {
        // « Parmi les k plus hautes » : moins de k lignes sont strictement au-dessus.
        spec: { op: 'compare', left: { n: 'count', set: { rows: all.filter((i) => i !== row), conds: [{ q: col(c), cmp: high ? '>' : '<', t: at(row, c) }] } }, cmp: '<', right: konst(k) },
        text: `${names[row]} has one of the ${k} ${high ? 'highest' : 'lowest'} values of ${label(c)}.`,
        answer: want,
        trap: 'sort-direction',
        trapFlips: true,
        explanation: `Sorted by ${label(c)}, ${high ? 'highest' : 'lowest'} first: ${list(sorted.slice(0, k), c)}… ${names[row]} (${val(row, c)}) is number ${sorted.indexOf(row) + 1} of ${n}.`,
      };
    }
    case 'median': {
      const c = r.pick(COLS);
      const m = median(vals(c));
      const avg = mean(vals(c));
      const d = columns[c]!.decimals;
      const s = vals(c).sort((x, y) => x - y);
      const mid = n % 2 ? fmt(m, d) : `(${fmt(s[n / 2 - 1]!, d)} + ${fmt(s[n / 2]!, d)}) / 2 = ${fmt(m, d + 1)}`;
      return versus(agg('median', col(c), {}), m, avg, gapOf(m, c), 'mean-vs-median', (w, t) => `The median of ${label(c)} is ${w} ${t}.`, `With ${n} rows, the median of ${label(c)} is ${mid}. The mean (${fmt(avg, d + 1)}) is not what is asked.`, { decimals: d });
    }
    case 'half': {
      const c = r.pick(COLS);
      const above = r.chance(0.5) ? Math.floor(n / 2) + 1 : n % 2 === 0 && r.chance(0.7) ? n / 2 : Math.ceil(n / 2) - 1;
      const sorted = byCol(c);
      const [hi, lo] = [at(sorted[above - 1]!, c), at(sorted[above]!, c)];
      const u = 10 ** -columns[c]!.decimals;
      const t = roundIn((hi + lo) / 2, lo + u, hi - u, columns[c]!.decimals);
      if (t === null) return null;
      const set: TASet = { conds: [{ q: col(c), cmp: '>', t }] };
      return {
        spec: { op: 'compare', left: { n: 'count', set }, cmp: '>=', right: konst(Math.floor(n / 2) + 1) },
        text: `More than half of the ${sc.many} have a value of ${label(c)} greater than ${fmt(t, columns[c]!.decimals)}.`,
        answer: above > n / 2,
        trap: above === n / 2 ? 'exactly-half' : 'off-by-one',
        trapFlips: Math.abs(above - n / 2) <= 1,
        explanation: `${above} of the ${n} ${sc.many} have ${label(c)} greater than ${fmt(t, columns[c]!.decimals)}${above === n / 2 ? ': exactly half, which is not more than half' : ''}.`,
      };
    }
    case 'count': {
      // Seuil égal à une valeur du tableau : « greater than » et « at least » ne donnent pas le même compte.
      const sorted = byCol(S);
      const i = r.int(2, n - 2);
      const t = at(sorted[i]!, S);
      const strict = vals(S).filter((v) => v > t).length;
      const incl = vals(S).filter((v) => v >= t).length;
      const useStrict = r.chance(0.5);
      const c: TACmp = useStrict ? '>' : '>=';
      const [good, bad] = useStrict ? [strict, incl] : [incl, strict];
      return atLeast({ conds: [{ q: col(S), cmp: c, t }] }, good, bad, n, 'strict-vs-inclusive', (k) => `In ${k} ${sc.many}, the number of ${label(S).toLowerCase()} is ${useStrict ? 'greater than' : 'greater than or equal to'} ${fmt(t, 0)}.`, `${many(good)} ${good === 1 ? 'qualifies' : 'qualify'}. ${useStrict ? 'Exactly' : 'A value of exactly'} ${fmt(t, 0)} ${useStrict ? 'does not count as “greater than”' : 'counts'}: ${list(sorted.filter((x) => at(x, S) === t), S)}.`);
    }
    case 'lookup': {
      const [c, d] = r.sample(COLS, 2) as [number, number];
      const high = r.chance(0.5);
      const sorted = byCol(c);
      const [good, bad] = high ? [sorted[0]!, sorted[n - 1]!] : [sorted[n - 1]!, sorted[0]!];
      return versus(agg('sum', col(d), { top: { q: col(c), k: 1, dir: high ? 'high' : 'low' } }), at(good, d), at(bad, d), gapOf(at(good, d), d), 'sort-direction', (w, t) => `The ${sc.one} with the ${high ? 'highest' : 'lowest'} value of ${label(c)} has a value of ${label(d)} ${w} ${t}.`, `${high ? 'Highest' : 'Lowest'} ${label(c)}: ${names[good]} (${val(good, c)}). Its value of ${label(d)} is ${val(good, d)}.`, { decimals: columns[d]!.decimals });
    }

    // --- Deux opérations ----------------------------------------------------
    case 'two-conditions': {
      const [c, d] = r.sample([r.pick([A, B]), S, P], 2) as [number, number];
      const x = filterOn(c, 3, n - 3);
      const y = filterOn(d, 3, n - 3);
      if (!x || !y) return null;
      const both = x.set.filter((i) => y.set.includes(i));
      return atLeast({ conds: [x.cond, y.cond] }, both.length, x.set.length, n, 'one-condition', (k) => `${k} ${sc.many} have both ${x.phrase} and ${y.phrase}.`, `${many(both.length)} ${both.length === 1 ? 'meets' : 'meet'} both conditions${both.length ? ` (${nameList(both)})` : ''}; ${x.set.length} meet the first one, with or without the second.`);
    }
    case 'change': {
      const i = r.pick(all);
      const g = growth(i);
      const up = g > 0;
      const other = (Math.abs(at(i, B) - at(i, A)) / at(i, B)) * 100;
      const size = Math.abs(g);
      // Baisse : la variation est négative ; l'énoncé parle de « decreased by more than t % ».
      const th = threshold(r, size, other, 1.2, 0);
      if (!th) return null;
      const more = r.chance(0.5);
      const [a, b] = [agg('sum', col(A), { rows: [i] }), agg('sum', col(B), { rows: [i] })];
      const spec: TASpec = up
        ? { op: 'compare', left: { n: 'growth', a, b }, cmp: more ? '>' : '<', right: konst(th.t) }
        : { op: 'compare', left: { n: 'growth', a, b }, cmp: more ? '<' : '>', right: konst(-th.t) };
      return {
        spec,
        text: `From 2022 to 2023, ${sc.activity.noun} for ${names[i]} ${up ? 'increased' : 'decreased'} by ${more ? 'more' : 'less'} than ${fmt(th.t, 0)}%.`,
        answer: more ? size > th.t : size < th.t,
        trap: 'wrong-base',
        trapFlips: th.flips,
        explanation: `Percent change = |${val(i, B)} − ${val(i, A)}| / ${val(i, A)} = ${f1(size)}%. Dividing by the 2023 value would give ${f1(other)}%.`,
      };
    }
    case 'same-extremes': {
      const [c, d] = r.sample(COLS, 2) as [number, number];
      const [hc, hd] = [r.chance(0.5), r.chance(0.5)];
      const pickOne = (k: number, high: boolean) => (high ? byCol(k)[0]! : byCol(k)[n - 1]!);
      const [i, j] = [pickOne(c, hc), pickOne(d, hd)];
      // Presque toujours faux au hasard : la plupart des cas faux sont écartés.
      if (i !== j && r.chance(0.6)) return null;
      return {
        spec: { op: 'same-row', a: { top: { q: col(c), k: 1, dir: hc ? 'high' : 'low' } }, b: { top: { q: col(d), k: 1, dir: hd ? 'high' : 'low' } } },
        text: `The ${sc.one} with the ${hc ? 'highest' : 'lowest'} value of ${label(c)} also has the ${hd ? 'highest' : 'lowest'} value of ${label(d)}.`,
        answer: i === j,
        trap: 'sort-direction',
        trapFlips: (pickOne(d, !hd) === i) !== (i === j),
        explanation: `${hc ? 'Highest' : 'Lowest'} ${label(c)}: ${names[i]} (${val(i, c)}). ${hd ? 'Highest' : 'Lowest'} ${label(d)}: ${names[j]} (${val(j, d)}).`,
      };
    }
    case 'growers': {
      const up = r.chance(0.5);
      const hit = all.filter((i) => (up ? at(i, B) > at(i, A) : at(i, B) < at(i, A)));
      return atLeast({ conds: [{ q: { q: 'diff', from: A, to: B }, cmp: up ? '>' : '<', t: 0 }] }, hit.length, n - hit.length, n, 'wrong-period', (k) => `From 2022 to 2023, ${sc.activity.noun} ${up ? 'increased' : 'decreased'} in ${k} ${sc.many}.`, `Compare the two years row by row: ${sc.activity.noun} ${up ? 'increased' : 'decreased'} in ${hit.length} of the ${n} ${sc.many}${hit.length ? ` (${nameList(hit)})` : ''}.`);
    }
    case 'ratio': {
      const i = r.pick(all);
      const v = per(i);
      return versus({ n: 'quot', a: agg('sum', col(B), { rows: [i] }), b: agg('sum', col(S), { rows: [i] }) }, v, at(i, A) / at(i, S), gapOf(v), 'wrong-period', (w, t) => `In 2023, ${sc.means.ratio} for ${names[i]} was ${w} ${t}.`, `${label(B)} / ${label(S)} = ${val(i, B)} / ${val(i, S)} = ${show(v)}. (With the 2022 figure: ${show(at(i, A) / at(i, S))}.)`);
    }
    case 'above-median': {
      const c = r.pick(COLS);
      const m = median(vals(c));
      const avg = mean(vals(c));
      const between = all.filter((i) => at(i, c) > Math.min(m, avg) && at(i, c) < Math.max(m, avg));
      const near = order((i) => -Math.abs(at(i, c) - m)).filter((i) => at(i, c) !== m).slice(0, 5);
      const i = r.pick(between.length ? between : near);
      const v = at(i, c);
      return {
        spec: { op: 'compare', left: agg('sum', col(c), { rows: [i] }), cmp, right: agg('median', col(c), {}) },
        text: `${names[i]} has a value of ${label(c)} ${WORD[cmp]} the median for the ${n} ${sc.many}.`,
        answer: holds(v, cmp, m),
        trap: 'mean-vs-median',
        trapFlips: holds(v, cmp, m) !== holds(v, cmp, avg),
        explanation: `The median of ${label(c)} is ${fmt(m, columns[c]!.decimals + (n % 2 ? 0 : 1))} and ${names[i]} has ${val(i, c)}. The mean (${f1(avg)}) is not what is asked.`,
      };
    }

    // --- Trois opérations ---------------------------------------------------
    case 'top-share': {
      const c = r.pick([A, B]);
      const k = r.int(2, 3);
      const top = byCol(c).slice(0, k);
      const [x, total] = [sum(vals(c, top)), sum(vals(c))];
      const share = (x / total) * 100;
      return versus({ n: 'quot', a: agg('sum', col(c), { top: { q: col(c), k, dir: 'high' } }), b: agg('sum', col(c), {}), pct: true }, share, Math.min(96, (x / (total - x)) * 100), 1.5, 'wrong-base', (w, t) => `Together, the ${k} ${sc.many} with the highest ${label(c)} account for ${w === 'greater than' ? 'more than' : 'less than'} ${t} of the total ${label(c)} of all ${n} ${sc.many}.`, `${list(top, c)}: sum ${fmt(x, 0)}. Total ${fmt(total, 0)}. Share = ${f1(share)}%. Dividing by the other ${sc.many} only would give ${f1((x / (total - x)) * 100)}%.`, { decimals: 0, unit: '%' });
    }
    case 'every':
    case 'every-decline': {
      const c = f === 'every' ? r.pick([B, S, P]) : B;
      const d = r.pick([S, P].filter((x) => x !== c));
      const up = r.chance(0.5);
      const x = f === 'every' ? filterOn(c, 3, 5) : { cond: { q: { q: 'change', from: A, to: B }, cmp: up ? '>' : '<', t: up ? 10 : 0 } as TACond, set: all.filter((i) => (up ? growth(i) > 10 : growth(i) < 0)), phrase: '' };
      if (!x || x.set.length < 3 || x.set.length > 6) return null;
      const high = r.chance(0.5);
      const inside = byCol(d, x.set);
      if (!high) inside.reverse();
      const outside = all.filter((i) => !x.set.includes(i)).map((i) => at(i, d));
      const worst = at(inside[inside.length - 1]!, d);
      const second = at(inside[inside.length - 2]!, d);
      const want = r.chance(0.6);
      // Vrai : seuil juste au-delà de la dernière ligne concernée ; faux : un seul contre-exemple.
      const beyond = outside.filter((v) => (high ? v < worst : v > worst));
      if (want && !beyond.length) return null;
      const limit = want ? (high ? Math.max(...beyond) : Math.min(...beyond)) : second;
      const u = 10 ** -columns[d]!.decimals;
      const t = roundIn((worst + limit) / 2, Math.min(worst, limit) + u, Math.max(worst, limit) - u, columns[d]!.decimals);
      if (t === null) return null;
      const last = inside[inside.length - 1]!;
      const who = f === 'every' ? `with ${x.phrase}` : up ? `in which ${sc.activity.noun} grew by more than 10% from 2022 to 2023` : `in which ${sc.activity.noun} fell from 2022 to 2023`;
      const tShown = fmt(t, columns[d]!.decimals);
      return {
        spec: { op: 'every', set: { conds: [x.cond] }, cond: { q: col(d), cmp: high ? '>' : '<', t } },
        text: `Every ${sc.one} ${who} has a value of ${label(d)} ${high ? 'greater' : 'less'} than ${tShown}.`,
        answer: want,
        trap: want ? 'filter-skipped' : 'counterexample',
        trapFlips: true,
        explanation: want
          ? `The ${x.set.length} ${sc.many} concerned (${list(x.set, d)}) all have ${label(d)} ${high ? 'greater' : 'less'} than ${tShown}. The other ${sc.many} do not matter.`
          : `${names[last]} is one of the ${x.set.length} ${sc.many} concerned, but its value of ${label(d)} is ${val(last, d)}: a counterexample.`,
      };
    }
    case 'ratio-gap': {
      const [i, j] = r.sample(all, 2) as [number, number];
      const [x, y] = [per(i), per(j)];
      const flips = x > y !== at(i, B) > at(j, B);
      // On garde surtout les couples où le total le plus grand n'a pas le ratio le plus grand.
      if (!flips && r.chance(0.8)) return null;
      const q = (k: number): TANum => ({ n: 'quot', a: agg('sum', col(B), { rows: [k] }), b: agg('sum', col(S), { rows: [k] }) });
      return {
        spec: { op: 'compare', left: q(i), cmp, right: q(j) },
        text: `In 2023, ${sc.means.ratio} was ${cmp === '>' ? 'greater' : 'less'} for ${names[i]} than for ${names[j]}.`,
        answer: holds(x, cmp, y),
        trap: 'raw-not-ratio',
        trapFlips: flips,
        explanation: `${names[i]}: ${val(i, B)} / ${val(i, S)} = ${show(x)}. ${names[j]}: ${val(j, B)} / ${val(j, S)} = ${show(y)}. The totals alone do not decide.`,
      };
    }
    case 'group-mean': {
      const [c, d] = r.sample([B, S, P], 2) as [number, number];
      const x = filterOn(c, 3, 5);
      if (!x) return null;
      const m = mean(vals(d, x.set));
      const whole = mean(vals(d));
      const dec = columns[d]!.decimals;
      return versus(agg('mean', col(d), { conds: [x.cond] }), m, whole, gapOf(m, d), 'filter-skipped', (w, t) => `For the ${sc.many} with ${x.phrase}, the average (arithmetic mean) of ${label(d)} is ${w} ${t}.`, `${x.set.length} ${sc.many} qualify: ${list(x.set, d)}. Mean = ${fmt(m, dec + 1)}. Over the whole table it would be ${fmt(whole, dec + 1)}.`, { decimals: dec });
    }
    case 'top-count': {
      const [c, d] = r.sample(COLS, 2) as [number, number];
      const k = r.int(4, 5);
      const y = filterOn(d, 3, n - 3);
      if (!y) return null;
      const sorted = byCol(c);
      const [top, low] = [sorted.slice(0, k), sorted.slice(n - k)];
      const hit = top.filter((i) => y.set.includes(i));
      const bad = low.filter((i) => y.set.includes(i)).length;
      // Les k premières lignes, puis la condition : deux étapes dans cet ordre (liste explicite pour le résolveur).
      return atLeast({ rows: top, conds: [y.cond] }, hit.length, bad, k, 'sort-direction', (m) => `Of the ${k} ${sc.many} with the highest ${label(c)}, ${m} have ${y.phrase}.`, `Highest ${label(c)}: ${list(top, c)}. ${hit.length} of them ${hit.length === 1 ? 'has' : 'have'} ${y.phrase}${hit.length ? ` (${nameList(hit)})` : ''}.`);
    }
    case 'part': {
      const i = r.pick(all);
      const v = part(i);
      const bad = (at(i, A) * at(i, P)) / 100;
      return versus(agg('sum', { q: 'part', base: B, pct: P }, { rows: [i] }), v, bad, gapOf(v), 'wrong-period', (w, t) => `In 2023, ${sc.rate.part} for ${names[i]} was ${w} ${t}.`, `${val(i, P)}% of ${label(B)}: ${val(i, B)} × ${val(i, P)} / 100 = ${show(v)}. (Applied to 2022: ${show(bad)}.)`);
    }

    // --- Trois opérations, dont une sur un groupe ou une grandeur calculée --
    case 'group-growth': {
      const x = filterOn(r.pick([S, P]), 3, 4);
      if (!x) return null;
      const [a, b] = [sum(vals(A, x.set)), sum(vals(B, x.set))];
      const g = ((b - a) / a) * 100;
      if (g < 4) return null;
      const naive = mean(x.set.map(growth));
      const set: TASet = { conds: [x.cond] };
      return versus({ n: 'growth', a: agg('sum', col(A), set), b: agg('sum', col(B), set) }, g, naive, 1.2, 'averaged-percents', (w, t) => `For the ${sc.many} with ${x.phrase} taken together, ${sc.activity.noun} increased by ${w === 'greater than' ? 'more than' : 'less than'} ${t} from 2022 to 2023.`, `${nameList(x.set)}: ${fmt(a, 0)} in 2022 and ${fmt(b, 0)} in 2023, so +${f1(g)}%. Averaging the individual changes would give ${f1(naive)}%.`, { decimals: 0, unit: '%' });
    }
    case 'top-vs-bottom': {
      const c = r.pick([B, S]);
      const d = r.pick([P, 'growth'] as const);
      const k = 3;
      const sorted = byCol(c);
      const [top, low] = [sorted.slice(0, k), sorted.slice(n - k)];
      const q: TAQty = d === P ? col(P) : { q: 'change', from: A, to: B };
      const v = (set: number[]) => mean(set.map((i) => (d === P ? at(i, P) : growth(i))));
      const [x, y] = [v(top), v(low)];
      const what = d === P ? `average ${label(P)}` : `average percent change in ${sc.activity.noun} from 2022 to 2023`;
      const each = (set: number[]) => set.map((i) => `${names[i]} ${d === P ? val(i, P) : `${f1(growth(i))}%`}`).join(', ');
      return {
        spec: { op: 'compare', left: agg('mean', q, { top: { q: col(c), k, dir: 'high' } }), cmp, right: agg('mean', q, { top: { q: col(c), k, dir: 'low' } }) },
        text: `The ${what} is ${cmp === '>' ? 'greater' : 'less'} for the ${k} ${sc.many} with the highest ${label(c)} than for the ${k} with the lowest.`,
        answer: holds(x, cmp, y),
        trap: 'sort-direction',
        trapFlips: true,
        explanation: `Highest ${label(c)}: ${each(top)}, average ${f1(x)}%. Lowest: ${each(low)}, average ${f1(y)}%.`,
      };
    }
    case 'part-gap': {
      const [i, j] = r.sample(all, 2) as [number, number];
      const [x, y] = [part(i), part(j)];
      const flips = x > y !== at(i, P) > at(j, P);
      if (!flips && r.chance(0.8)) return null;
      const q: TAQty = { q: 'part', base: B, pct: P };
      return {
        spec: { op: 'compare', left: agg('sum', q, { rows: [i] }), cmp, right: agg('sum', q, { rows: [j] }) },
        text: `In 2023, ${sc.rate.part} was ${cmp === '>' ? 'greater' : 'less'} for ${names[i]} than for ${names[j]}.`,
        answer: holds(x, cmp, y),
        trap: 'percent-not-amount',
        trapFlips: flips,
        explanation: `${names[i]}: ${val(i, B)} × ${val(i, P)}% = ${show(x)}. ${names[j]}: ${val(j, B)} × ${val(j, P)}% = ${show(y)}. The percents alone do not decide.`,
      };
    }
    case 'group-fastest': {
      const c = r.pick([S, P]);
      const x = filterOn(c, 3, 5);
      if (!x) return null;
      const byGrowth = order(growth, x.set);
      const byAmount = order((i) => at(i, B) - at(i, A), x.set);
      const best = byGrowth[0]!;
      const want = r.chance(0.5);
      const who = want ? best : byAmount[0] !== best ? byAmount[0]! : byGrowth[1]!;
      if (growth(who) <= 0) return null;
      return {
        spec: { op: 'same-row', a: { conds: [x.cond], top: { q: { q: 'change', from: A, to: B }, k: 1, dir: 'high' } }, b: { rows: [who] } },
        text: `Among the ${sc.many} with ${x.phrase}, ${names[who]} had the greatest percent increase in ${sc.activity.noun} from 2022 to 2023.`,
        answer: want,
        trap: 'absolute-vs-percent',
        trapFlips: (byAmount[0] === who) !== want,
        explanation: `${byGrowth.map((i) => `${names[i]} ${f1(growth(i))}%`).join(', ')}. The greatest percent increase is ${names[best]}; the greatest increase in amount is ${names[byAmount[0]!]} (+${fmt(at(byAmount[0]!, B) - at(byAmount[0]!, A), 0)}).`,
      };
    }
    case 'pct-above-median': {
      const c = r.pick([A, B, S]);
      const m = median(vals(c));
      const avg = mean(vals(c));
      const i = r.pick(all.filter((k) => at(k, c) > m * 1.08));
      if (i === undefined) return null;
      const g = ((at(i, c) - m) / m) * 100;
      const bad = ((at(i, c) - avg) / avg) * 100;
      if (g > 250) return null;
      return versus({ n: 'growth', a: agg('median', col(c), {}), b: agg('sum', col(c), { rows: [i] }) }, g, bad > 0 ? bad : null, 1.5, 'mean-vs-median', (w, t) => `${label(c)} for ${names[i]} is ${w === 'greater than' ? 'more than' : 'less than'} ${t} above the median ${label(c)}.`, `Median: ${fmt(m, n % 2 ? 0 : 1)}. ${names[i]}: ${val(i, c)}, so ${f1(g)}% above the median (${f1(bad)}% compared with the mean).`, { decimals: 0, unit: '%' });
    }

    // --- Quatre opérations --------------------------------------------------
    case 'overall-rate': {
      const c = r.pick([S, 'growth'] as const);
      const x = c === S ? filterOn(S, 3, 4) : null;
      const k = 3;
      const top = c === S ? x?.set : order(growth).slice(0, k);
      if (!top) return null;
      const set: TASet = c === S ? { conds: [x!.cond] } : { top: { q: { q: 'change', from: A, to: B }, k, dir: 'high' } };
      const v = (sum(top.map(part)) / sum(vals(B, top))) * 100;
      const naive = mean(vals(P, top));
      const who = c === S ? `with ${x!.phrase}` : `with the ${k} greatest percent increases in ${sc.activity.noun} from 2022 to 2023`;
      return versus({ n: 'quot', a: agg('sum', { q: 'part', base: B, pct: P }, set), b: agg('sum', col(B), set), pct: true }, v, naive, 1.1, 'averaged-percents', (w, t) => `For the ${sc.many} ${who} taken together, ${sc.rate.overall} in 2023 was ${w} ${t}.`, `${top.map((i) => `${names[i]} ${val(i, B)} × ${val(i, P)}% = ${show(part(i))}`).join('; ')}. Overall: ${show(sum(top.map(part)))} / ${fmt(sum(vals(B, top)), 0)} = ${f1(v)}%. The simple average of the percents (${f1(naive)}%) ignores the sizes.`, { decimals: 1, unit: '%' });
    }
    case 'group-top-share': {
      const x = filterOn(r.pick([S, P]), 4, 5);
      if (!x) return null;
      const top = byCol(B, x.set).slice(0, 2);
      const [a, b] = [sum(vals(B, top)), sum(vals(B, x.set))];
      const v = (a / b) * 100;
      const bad = (a / sum(vals(B))) * 100;
      return versus({ n: 'quot', a: agg('sum', col(B), { conds: [x.cond], top: { q: col(B), k: 2, dir: 'high' } }), b: agg('sum', col(B), { conds: [x.cond] }), pct: true }, v, bad, 1.5, 'filter-skipped', (w, t) => `Among the ${sc.many} with ${x.phrase}, the 2 with the highest ${label(B)} account for ${w === 'greater than' ? 'more than' : 'less than'} ${t} of that group’s total ${label(B)}.`, `Group: ${list(byCol(B, x.set), B)}. Top 2: ${fmt(a, 0)} out of ${fmt(b, 0)} = ${f1(v)}%. Out of the whole table it would be ${f1(bad)}%.`, { decimals: 0, unit: '%' });
    }
    case 'projection': {
      const i = r.pick(all.filter((k) => growth(k) > 12));
      if (i === undefined) return null;
      const v = at(i, B) ** 2 / at(i, A);
      const linear = 2 * at(i, B) - at(i, A);
      // Autre ligne dont la valeur 2023 tombe entre les deux projections, si possible ; sinon un seuil.
      const [a, b] = [agg('sum', col(A), { rows: [i] }), agg('sum', col(B), { rows: [i] })];
      const j = all.find((k) => k !== i && at(k, B) > linear * 1.005 && at(k, B) < v * 0.98);
      const head = `If ${sc.activity.noun} for ${names[i]} grows by the same percent from 2023 to 2024 as it did from 2022 to 2023, it will be`;
      const why = `Growth: ${val(i, B)} / ${val(i, A)} = +${f1(growth(i))}%. Projection: ${val(i, B)} × ${(at(i, B) / at(i, A)).toFixed(3)} = ${show(v)}. Adding the same amount instead would give ${fmt(linear, 0)}.`;
      if (j !== undefined) {
        return { spec: { op: 'compare', left: { n: 'grow-again', a, b }, cmp, right: agg('sum', col(B), { rows: [j] }) }, text: `${head} ${WORD[cmp]} the ${label(B)} value for ${names[j]}.`, answer: holds(v, cmp, at(j, B)), trap: 'absolute-vs-percent', trapFlips: true, explanation: `${why} ${names[j]}: ${val(j, B)}.` };
      }
      return versus({ n: 'grow-again', a, b }, v, linear, v * 0.017, 'absolute-vs-percent', (w, t) => `${head} ${w} ${t} in 2024.`, why, { decimals: 0 });
    }
    case 'group-ratio': {
      const x = filterOn(P, 3, 4);
      if (!x) return null;
      const [a, b] = [sum(vals(B, x.set)), sum(vals(S, x.set))];
      const v = a / b;
      const naive = mean(x.set.map(per));
      const set: TASet = { conds: [x.cond] };
      return versus({ n: 'quot', a: agg('sum', col(B), set), b: agg('sum', col(S), set) }, v, naive, v * 0.02, 'averaged-percents', (w, t) => `For the ${sc.many} with ${x.phrase} taken together, ${sc.means.ratio} in 2023 was ${w} ${t}.`, `${nameList(x.set)}: ${fmt(a, 0)} / ${fmt(b, 0)} = ${show(v)}. The average of the individual ratios (${show(naive)}) gives each ${sc.one} the same weight.`);
    }
    case 'two-condition-share': {
      const up = r.chance(0.6);
      const grown = all.filter((i) => (up ? growth(i) > 0 : growth(i) < 0));
      if (grown.length < 5 && up) return null;
      const y = filterOn(P, 4, n - 3);
      if (!y) return null;
      const both = grown.filter((i) => y.set.includes(i));
      if (both.length < 2) return null;
      const total = sum(vals(B));
      const v = (sum(vals(B, both)) / total) * 100;
      const bad = (sum(vals(B, y.set)) / total) * 100;
      const conds: TACond[] = [{ q: { q: 'diff', from: A, to: B }, cmp: up ? '>' : '<', t: 0 }, y.cond];
      return versus({ n: 'quot', a: agg('sum', col(B), { conds }), b: agg('sum', col(B), {}), pct: true }, v, bad, 1.5, 'one-condition', (w, t) => `The ${sc.many} in which ${sc.activity.noun} ${up ? 'rose' : 'fell'} from 2022 to 2023 and that have ${y.phrase} account for ${w === 'greater than' ? 'more than' : 'less than'} ${t} of the total ${label(B)}.`, `Both conditions: ${list(both, B)}, sum ${fmt(sum(vals(B, both)), 0)} out of ${fmt(total, 0)} = ${f1(v)}%. With the second condition alone: ${f1(bad)}%.`, { decimals: 0, unit: '%' });
    }
    case 'part-of-group': {
      const k = 3;
      const top = byCol(B).slice(0, k);
      const i = r.pick(top);
      const v = (part(i) / sum(top.map(part))) * 100;
      const bad = (at(i, B) / sum(vals(B, top))) * 100;
      const q: TAQty = { q: 'part', base: B, pct: P };
      return versus({ n: 'quot', a: agg('sum', q, { rows: [i] }), b: agg('sum', q, { top: { q: col(B), k, dir: 'high' } }), pct: true }, v, bad, 1.5, 'share-of-total', (w, t) => `Consider ${sc.rate.part} in 2023. Of the combined amount for the ${k} ${sc.many} with the highest ${label(B)}, ${names[i]} accounts for ${w === 'greater than' ? 'more than' : 'less than'} ${t}.`, `${top.map((x) => `${names[x]} ${val(x, B)} × ${val(x, P)}% = ${show(part(x))}`).join('; ')}. ${names[i]}: ${f1(v)}% of the three. Its share of ${label(B)} alone would be ${f1(bad)}%.`, { decimals: 0, unit: '%' });
    }
  }
}

// ---------------------------------------------------------------------------
// Génération
// ---------------------------------------------------------------------------

const DIAG = new Map<string, number>();
/** Causes de rejet : une réponse contredite par le résolveur signalerait une erreur du modèle. */
export function ta2Diagnostics(): Record<string, number> {
  const out = Object.fromEntries(DIAG);
  DIAG.clear();
  return out;
}

const taId = (level: number, seed: number) => `gen:ta:${TA_VERSION}:${level}:${seed}`;

/** Une affirmation tient-elle devant le résolveur ? */
function check(q: Pick<TAQuestion, 'rows' | 'columns'>, b: Built): string {
  const v = solveTA(q, b.spec);
  if (v.invalid) return v.invalid;
  if (v.margin < requiredMargin(b.spec)) return 'marge trop faible';
  return v.truth === b.answer ? 'ok' : 'RÉPONSE CONTREDITE';
}

function generateOnce(level: number, seed: number): TAQuestion | null {
  const r = rng(seed);
  const t = makeTable(r, level);
  const format: TAFormat = level >= 4 && r.chance(0.3) ? 'consistent' : r.pick(['yes-no', 'true-false'] as const);
  // Deux affirmations du niveau, une du niveau précédent (niveau 1 : trois du niveau).
  const own = r.shuffle(TA2_LEVELS[level]!.families);
  const easier = level > 1 ? r.shuffle(TA2_LEVELS[level - 1]!.families) : [];
  const statements: TAStatement[] = [];
  const take = (families: TA2Family[], count: number) => {
    let left = count;
    // Six essais par famille ; les quatre premiers n'acceptent qu'un seuil où l'erreur visée fait échouer.
    for (const [f, k] of families.flatMap((x) => [0, 1, 2, 3, 4, 5].map((i) => [x, i] as const))) {
      if (!left) return;
      if (statements.some((s) => s.family === f)) continue;
      const b = build(f, r, t);
      if (!b || (k < 4 && !b.trapFlips)) continue;
      const q = { rows: t.rows, columns: t.columns };
      const v = check(q, b);
      if (v !== 'ok') {
        DIAG.set(`${f} : ${v}`, (DIAG.get(`${f} : ${v}`) ?? 0) + 1);
        continue;
      }
      statements.push({ ...b, family: f });
      left--;
    }
  };
  take(own, level > 1 ? 2 : 3);
  take(easier, 3 - statements.length);
  if (statements.length !== 3) return null;
  const q: TAQuestion = {
    kind: 'TA',
    id: taId(level, seed),
    level,
    seed,
    context: t.sc.id,
    title: t.sc.title,
    rowHeader: t.sc.one[0]!.toUpperCase() + t.sc.one.slice(1),
    rowLabels: t.names,
    columns: t.columns,
    rows: t.rows,
    format,
    instructions: FORMAT_TEXT[format].instructions,
    statements: r.shuffle(statements),
  };
  return validateTA(q).ok ? q : null;
}

/** `version` : la dernière par défaut ; 1 pour rejouer à l'identique une question déjà créée. */
export function generateTA(level: number, seed: number, maxTries = 40, version: number = TA_VERSION): { q: TAQuestion; tries: number } | null {
  if (version === 1) return generateTAv1(level, seed, maxTries);
  for (let k = 0; k < maxTries; k++) {
    const q = generateOnce(level, derive(seed, k));
    if (q) return { q, tries: k + 1 };
  }
  return null;
}
