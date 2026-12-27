// Table Analysis : tableau triable + 3 affirmations, sans point partiel.
// Ce fichier contient le résolveur et la version 1 du modèle, figée pour rejouer les questions déjà
// faites. Les nouvelles questions viennent de ta2.ts.
// Le générateur choisit la vérité visée puis construit le seuil ; le résolveur (solveTA), écrit
// séparément, réévalue chaque affirmation sur les valeurs AFFICHÉES et renvoie une marge de sécurité.

import { derive, rng, type Rng } from './rng.ts';
import type { NamedError, TACmp, TACond, TAColumn, TANum, TAQty, TASet, TAFormat, TAQuestion, TASpec, TAStatement } from './types.ts';

const V1 = 1;

// ---------------------------------------------------------------------------
// Contextes (économie, santé, éducation, environnement, sciences, opérations)
// ---------------------------------------------------------------------------

interface ColDef {
  key: string;
  label: string;
  definition: string;
  decimals: number;
  min: number;
  max: number;
}
interface Context {
  id: string;
  title: string;
  rowHeader: string;
  /** Pluriel en minuscules (« regions », « laboratories »). */
  plural: string;
  names: string[];
  /** Deux colonnes de période (ancienne, récente) : la récente dérive de l'ancienne. */
  period: [ColDef, ColDef];
  others: ColDef[];
}

const letters = (prefix: string) => 'ABCDEFGHIJKLMNOPQRSTUVWXY'.split('').map((c) => `${prefix} ${c}`);

const CONTEXTS: Context[] = [
  {
    id: 'sales',
    title: 'Regional sales of a retail company',
    rowHeader: 'Region',
    plural: 'regions',
    names: ['North', 'South', 'East', 'West', 'Central', 'Coastal', 'Mountain', 'Lakes', 'Delta', 'Plains', 'Harbor', 'Valley', 'Prairie', 'Ridge', 'Bay', 'Highlands', 'Islands', 'Riverside', 'Uplands', 'Forest', 'Metro', 'Border', 'Canyon', 'Summit', 'Gulf'],
    period: [
      { key: 'r22', label: 'Revenue 2022', definition: 'Revenue in 2022, in millions of dollars.', decimals: 0, min: 40, max: 600 },
      { key: 'r23', label: 'Revenue 2023', definition: 'Revenue in 2023, in millions of dollars.', decimals: 0, min: 0, max: 0 },
    ],
    others: [
      { key: 'stores', label: 'Stores', definition: 'Number of stores open at the end of 2023.', decimals: 0, min: 5, max: 140 },
      { key: 'margin', label: 'Margin (%)', definition: 'Operating margin in 2023: operating profit as a percent of revenue.', decimals: 1, min: 2, max: 25 },
    ],
  },
  {
    id: 'hospital',
    title: 'Departments of a regional hospital network',
    rowHeader: 'Department',
    plural: 'departments',
    names: ['Cardiology', 'Oncology', 'Neurology', 'Pediatrics', 'Orthopedics', 'Dermatology', 'Urology', 'Nephrology', 'Geriatrics', 'Pulmonology', 'Endocrinology', 'Rheumatology', 'Hematology', 'Gastroenterology', 'Psychiatry', 'Ophthalmology', 'Radiology', 'Obstetrics', 'Infectious diseases', 'Emergency', 'Rehabilitation', 'Allergy', 'Vascular', 'Palliative care', 'Sleep medicine'],
    period: [
      { key: 'p22', label: 'Patients 2022', definition: 'Number of patients treated in 2022.', decimals: 0, min: 200, max: 6000 },
      { key: 'p23', label: 'Patients 2023', definition: 'Number of patients treated in 2023.', decimals: 0, min: 0, max: 0 },
    ],
    others: [
      { key: 'stay', label: 'Average stay (days)', definition: 'Average length of stay in 2023, in days.', decimals: 1, min: 1.5, max: 12 },
      { key: 'readm', label: 'Readmission (%)', definition: 'Percent of 2023 patients readmitted within 30 days.', decimals: 1, min: 2, max: 20 },
    ],
  },
  {
    id: 'schools',
    title: 'School districts of a state',
    rowHeader: 'District',
    plural: 'districts',
    names: letters('District'),
    period: [
      { key: 's22', label: 'Students 2022', definition: 'Students enrolled in 2022.', decimals: 0, min: 1000, max: 40000 },
      { key: 's23', label: 'Students 2023', definition: 'Students enrolled in 2023.', decimals: 0, min: 0, max: 0 },
    ],
    others: [
      { key: 'teachers', label: 'Teachers', definition: 'Full-time teachers employed in 2023.', decimals: 0, min: 60, max: 2500 },
      { key: 'grad', label: 'Graduation rate (%)', definition: 'Percent of final-year students who graduated in 2023.', decimals: 1, min: 70, max: 98 },
    ],
  },
  {
    id: 'air',
    title: 'Air quality in mid-sized cities',
    rowHeader: 'City',
    plural: 'cities',
    names: ['Avalon', 'Brimford', 'Calder', 'Dunmore', 'Elston', 'Fairhaven', 'Glenrock', 'Halston', 'Irvale', 'Jasper', 'Kingsley', 'Lanford', 'Marlow', 'Northam', 'Oakridge', 'Pelham', 'Quarry', 'Redford', 'Stanton', 'Thornbury', 'Upton', 'Verwood', 'Westbury', 'Yarrow', 'Zennor'],
    period: [
      { key: 'pm22', label: 'PM2.5 2022', definition: 'Annual mean fine-particle concentration in 2022, in micrograms per cubic meter.', decimals: 1, min: 5, max: 40 },
      { key: 'pm23', label: 'PM2.5 2023', definition: 'Annual mean fine-particle concentration in 2023, in micrograms per cubic meter.', decimals: 1, min: 0, max: 0 },
    ],
    others: [
      { key: 'days', label: 'Days above limit', definition: 'Days in 2023 on which the daily limit was exceeded.', decimals: 0, min: 0, max: 120 },
      { key: 'green', label: 'Green area (%)', definition: 'Percent of the city area covered by parks and forests.', decimals: 1, min: 5, max: 45 },
    ],
  },
  {
    id: 'labs',
    title: 'Research laboratories of a university',
    rowHeader: 'Laboratory',
    plural: 'laboratories',
    names: letters('Lab'),
    period: [
      { key: 'pub22', label: 'Papers 2022', definition: 'Peer-reviewed papers published in 2022.', decimals: 0, min: 5, max: 220 },
      { key: 'pub23', label: 'Papers 2023', definition: 'Peer-reviewed papers published in 2023.', decimals: 0, min: 0, max: 0 },
    ],
    others: [
      { key: 'grants', label: 'Grants ($K)', definition: 'Research grants received in 2023, in thousands of dollars.', decimals: 0, min: 100, max: 5000 },
      { key: 'cites', label: 'Citations per paper', definition: 'Average citations per paper published in 2023.', decimals: 1, min: 1, max: 40 },
    ],
  },
  {
    id: 'routes',
    title: 'Freight routes of a logistics company',
    rowHeader: 'Route',
    plural: 'routes',
    names: Array.from({ length: 25 }, (_, i) => `Route ${String(i + 1).padStart(2, '0')}`),
    period: [
      { key: 'sh22', label: 'Shipments 2022', definition: 'Shipments carried in 2022.', decimals: 0, min: 100, max: 9000 },
      { key: 'sh23', label: 'Shipments 2023', definition: 'Shipments carried in 2023.', decimals: 0, min: 0, max: 0 },
    ],
    others: [
      { key: 'delay', label: 'Average delay (hours)', definition: 'Average delay of late shipments in 2023, in hours.', decimals: 1, min: 0.5, max: 48 },
      { key: 'ontime', label: 'On-time rate (%)', definition: 'Percent of 2023 shipments delivered on time.', decimals: 1, min: 60, max: 99 },
    ],
  },
  {
    id: 'farms',
    title: 'Farms in an agricultural cooperative',
    rowHeader: 'Farm',
    plural: 'farms',
    names: ['Ashgrove', 'Briar', 'Clearbrook', 'Dalewood', 'Elmfield', 'Foxhill', 'Greenacre', 'Hollins', 'Ivybank', 'Juniper', 'Kestrel', 'Larkspur', 'Meadowsweet', 'Nettlebed', 'Orchard End', 'Pinewood', 'Quillfield', 'Rowan', 'Sedgemoor', 'Tansy', 'Underwood', 'Vale End', 'Willowmere', 'Yewtree', 'Zephyr'],
    period: [
      { key: 'y22', label: 'Yield 2022 (t/ha)', definition: 'Wheat yield in 2022, in metric tons per hectare.', decimals: 1, min: 2, max: 12 },
      { key: 'y23', label: 'Yield 2023 (t/ha)', definition: 'Wheat yield in 2023, in metric tons per hectare.', decimals: 1, min: 0, max: 0 },
    ],
    others: [
      { key: 'water', label: 'Water use (thousand m³)', definition: 'Irrigation water used in 2023, in thousands of cubic meters.', decimals: 0, min: 10, max: 900 },
      { key: 'organic', label: 'Organic share (%)', definition: 'Percent of the farmed area certified organic.', decimals: 1, min: 0, max: 80 },
    ],
  },
  {
    id: 'trials',
    title: 'Sites of a multi-center clinical trial',
    rowHeader: 'Site',
    plural: 'sites',
    names: letters('Site'),
    period: [
      { key: 'e22', label: 'Enrolled 2022', definition: 'Participants enrolled in 2022.', decimals: 0, min: 10, max: 600 },
      { key: 'e23', label: 'Enrolled 2023', definition: 'Participants enrolled in 2023.', decimals: 0, min: 0, max: 0 },
    ],
    others: [
      { key: 'drop', label: 'Dropout rate (%)', definition: 'Percent of enrolled participants who left the trial in 2023.', decimals: 1, min: 1, max: 30 },
      { key: 'age', label: 'Average age (years)', definition: 'Average age of participants enrolled in 2023.', decimals: 1, min: 25, max: 70 },
    ],
  },
];

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

const unit = (d: number) => 10 ** -d;
const roundTo = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
export const fmt = (x: number, d: number) =>
  x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

const LEVELS: Record<number, { rows: [number, number]; families: Family[] }> = {
  1: { rows: [6, 8], families: ['rank', 'median', 'half'] },
  2: { rows: [9, 12], families: ['rank', 'median', 'half', 'count1'] },
  3: { rows: [13, 17], families: ['rank', 'median', 'count2', 'pct', 'half'] },
  4: { rows: [18, 21], families: ['rank', 'count2', 'pct', 'argmax', 'imply', 'median'] },
  5: { rows: [22, 25], families: ['count2', 'pct', 'argmax', 'imply', 'share', 'median', 'rank'] },
};
type Family = 'rank' | 'median' | 'half' | 'count1' | 'count2' | 'pct' | 'argmax' | 'imply' | 'share';

export const FORMAT_TEXT: Record<TAFormat, { labels: [string, string]; instructions: string }> = {
  'yes-no': {
    labels: ['Yes', 'No'],
    instructions: 'For each of the following statements, select Yes if the statement is supported by the information in the table. Otherwise, select No.',
  },
  'true-false': {
    labels: ['True', 'False'],
    instructions: 'For each of the following statements, select True if the statement is true based on the information in the table. Otherwise, select False.',
  },
  consistent: {
    labels: ['Consistent', 'Inconsistent'],
    instructions: 'For each of the following statements, select Consistent if the statement is consistent with the information in the table. Otherwise, select Inconsistent.',
  },
};

export const taLabels = (f: TAFormat) => FORMAT_TEXT[f].labels;

// ---------------------------------------------------------------------------
// Résolveur indépendant (n'utilise rien de la construction du générateur)
// ---------------------------------------------------------------------------

export interface Verdict {
  truth: boolean;
  /** Distance à la frontière de décision, en unités affichées (ou points de %) ; 0 = ambigu. */
  margin: number;
  /** Raison d'un rejet (égalité de rang, ensemble vide…). */
  invalid?: string;
}

function columnValues(rows: number[][], col: number): number[] {
  return rows.map((r) => r[col]!);
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const test = (v: number, cmp: '>' | '<', t: number) => (cmp === '>' ? v > t : v < t);

export function solveTA(q: Pick<TAQuestion, 'rows' | 'columns'>, spec: TASpec): Verdict {
  const u = (col: number) => unit(q.columns[col]!.decimals);
  switch (spec.op) {
    case 'rank-top': {
      const vals = columnValues(q.rows, spec.col);
      const v = vals[spec.row]!;
      if (vals.filter((x) => x === v).length > 1) return { truth: false, margin: 0, invalid: 'égalité de rang' };
      const desc = [...vals].sort((a, b) => b - a);
      const rank = desc.indexOf(v) + 1;
      const kth = desc[spec.k - 1]!;
      const next = desc[spec.k]!;
      if (kth === next) return { truth: false, margin: 0, invalid: 'égalité à la frontière du rang' };
      const truth = rank <= spec.k;
      const margin = (truth ? v - next : kth - v) / u(spec.col);
      return { truth, margin };
    }
    case 'median-gt': {
      const m = median(columnValues(q.rows, spec.col));
      return { truth: m > spec.t, margin: Math.abs(m - spec.t) / u(spec.col) };
    }
    case 'count-at-least': {
      let margin = Infinity;
      let c = 0;
      for (const r of q.rows) {
        let ok = true;
        for (const cd of spec.conds) {
          margin = Math.min(margin, Math.abs(r[cd.col]! - cd.t) / u(cd.col));
          if (!test(r[cd.col]!, cd.cmp, cd.t)) ok = false;
        }
        if (ok) c++;
      }
      return { truth: c >= spec.n, margin };
    }
    case 'pct-change-gt': {
      const a = q.rows[spec.row]![spec.from]!;
      const b = q.rows[spec.row]![spec.to]!;
      if (a === 0) return { truth: false, margin: 0, invalid: 'base nulle' };
      const change = ((b - a) / a) * 100;
      return { truth: change > spec.pct, margin: Math.abs(change - spec.pct) };
    }
    case 'argmax-is-argmin': {
      const mx = columnValues(q.rows, spec.colMax);
      const mn = columnValues(q.rows, spec.colMin);
      const max = Math.max(...mx);
      const min = Math.min(...mn);
      if (mx.filter((x) => x === max).length > 1 || mn.filter((x) => x === min).length > 1) {
        return { truth: false, margin: 0, invalid: 'maximum ou minimum non unique' };
      }
      return { truth: mx.indexOf(max) === mn.indexOf(min), margin: 1 };
    }
    case 'more-than-half': {
      const vals = columnValues(q.rows, spec.col);
      const margin = Math.min(...vals.map((v) => Math.abs(v - spec.t) / u(spec.col)));
      const c = vals.filter((v) => test(v, spec.cmp, spec.t)).length;
      return { truth: c > vals.length / 2, margin };
    }
    case 'all-imply': {
      let margin = Infinity;
      let antecedents = 0;
      let consistent = true;
      for (const r of q.rows) {
        margin = Math.min(margin, Math.abs(r[spec.if.col]! - spec.if.t) / u(spec.if.col), Math.abs(r[spec.then.col]! - spec.then.t) / u(spec.then.col));
        if (test(r[spec.if.col]!, spec.if.cmp, spec.if.t)) {
          antecedents++;
          if (!test(r[spec.then.col]!, spec.then.cmp, spec.then.t)) consistent = false;
        }
      }
      if (antecedents < 2) return { truth: consistent, margin: 0, invalid: 'affirmation vide (moins de 2 lignes concernées)' };
      return { truth: consistent, margin };
    }
    case 'share-gt': {
      const vals = columnValues(q.rows, spec.col);
      const total = vals.reduce((s, x) => s + x, 0);
      const share = (vals[spec.row]! / total) * 100;
      return { truth: share > spec.pct, margin: Math.abs(share - spec.pct) };
    }
    case 'compare':
    case 'same-row':
    case 'every':
      return solveExpr(q, spec);
  }
}

// --- v2 : évaluation pas à pas d'une expression ---------------------------------------------------

/** Égalité, division par zéro ou sélection vide : la question est rejetée, jamais tranchée au hasard. */
class Ambiguous extends Error {}

/** Valeur et plus petit écart qui se voit sans ambiguïté sur les données affichées. */
interface Num {
  v: number;
  tol: number;
}
const compare = (a: number, cmp: TACmp, b: number) => (cmp === '>' ? a > b : cmp === '<' ? a < b : cmp === '>=' ? a >= b : a <= b);
const isPct = (c: TAColumn) => c.label.includes('%');

function solveExpr(q: Pick<TAQuestion, 'rows' | 'columns'>, spec: Extract<TASpec, { op: 'compare' | 'same-row' | 'every' }>): Verdict {
  let margin = Infinity;
  const seen = (gap: number, tol: number) => {
    margin = Math.min(margin, gap / tol);
  };
  const qty = (row: number, x: TAQty): Num => {
    const at = (c: number) => q.rows[row]![c]!;
    const near = (v: number) => ({ v, tol: Math.max(Math.abs(v) * 0.015, 1e-9) });
    switch (x.q) {
      case 'col':
        return { v: at(x.col), tol: unit(q.columns[x.col]!.decimals) };
      case 'diff':
        return { v: at(x.to) - at(x.from), tol: unit(q.columns[x.to]!.decimals) };
      case 'change':
        if (at(x.from) === 0) throw new Ambiguous('base nulle');
        return { v: ((at(x.to) - at(x.from)) / at(x.from)) * 100, tol: 1 };
      case 'ratio':
        if (at(x.den) === 0) throw new Ambiguous('division par zéro');
        return near(at(x.num) / at(x.den));
      case 'part':
        return near((at(x.base) * at(x.pct)) / 100);
    }
  };
  const holds = (row: number, c: TACond) => {
    const n = qty(row, c.q);
    const exact = c.q.q === 'col' && q.columns[c.q.col]!.exact === true;
    if (!(exact && n.v === c.t)) seen(Math.abs(n.v - c.t), n.tol);
    return compare(n.v, c.cmp, c.t);
  };
  const pick = (s: TASet): number[] => {
    let rows = s.rows ?? q.rows.map((_, i) => i);
    if (s.conds) rows = rows.filter((i) => s.conds!.map((c) => holds(i, c)).every(Boolean));
    if (s.top) {
      const { q: x, k, dir } = s.top;
      if (rows.length < k) throw new Ambiguous('sélection trop petite');
      const order = rows.map((i) => ({ i, ...qty(i, x) })).sort((a, b) => (dir === 'high' ? b.v - a.v : a.v - b.v));
      if (order.length > k) {
        const gap = Math.abs(order[k - 1]!.v - order[k]!.v);
        if (gap === 0) throw new Ambiguous('égalité à la frontière du rang');
        seen(gap, Math.max(order[k - 1]!.tol, order[k]!.tol));
      }
      rows = order.slice(0, k).map((o) => o.i);
    }
    return rows;
  };
  const num = (x: TANum): Num => {
    switch (x.n) {
      case 'const':
        return { v: x.v, tol: 0 };
      case 'count':
        return { v: pick(x.set).length, tol: 0 };
      case 'agg': {
        const vs = pick(x.set).map((i) => qty(i, x.q));
        if (!vs.length) throw new Ambiguous('ensemble vide');
        const sum = vs.reduce((s, y) => s + y.v, 0);
        const v = x.fn === 'sum' ? sum : x.fn === 'mean' ? sum / vs.length : median(vs.map((y) => y.v));
        // Une seule valeur lue : l'unité affichée suffit. Un calcul : 1,5 % d'écart (0,5 point pour une colonne en %).
        const read = vs.length === 1 && x.q.q === 'col';
        const pctCol = x.q.q === 'col' && isPct(q.columns[x.q.col]!);
        return { v, tol: x.q.q === 'change' ? 1 : pctCol && !read ? 0.5 : read ? vs[0]!.tol : Math.max(vs[0]!.tol, Math.abs(v) * 0.015) };
      }
      case 'quot': {
        const a = num(x.a).v;
        const b = num(x.b).v;
        if (b === 0) throw new Ambiguous('division par zéro');
        return x.pct ? { v: (a / b) * 100, tol: 1 } : { v: a / b, tol: Math.abs(a / b) * 0.015 };
      }
      case 'growth': {
        const a = num(x.a).v;
        if (a === 0) throw new Ambiguous('base nulle');
        return { v: ((num(x.b).v - a) / a) * 100, tol: 1 };
      }
      case 'grow-again': {
        const a = num(x.a).v;
        const b = num(x.b).v;
        if (a === 0) throw new Ambiguous('base nulle');
        return { v: (b * b) / a, tol: ((b * b) / a) * 0.015 };
      }
    }
  };
  try {
    switch (spec.op) {
      case 'compare': {
        const a = num(spec.left);
        const b = num(spec.right);
        const tol = Math.max(a.tol, b.tol);
        if (tol > 0) seen(Math.abs(a.v - b.v), tol);
        return { truth: compare(a.v, spec.cmp, b.v), margin };
      }
      case 'same-row': {
        const a = pick(spec.a);
        const b = pick(spec.b);
        if (a.length !== 1 || b.length !== 1) return { truth: false, margin: 0, invalid: 'une seule ligne attendue' };
        return { truth: a[0] === b[0], margin };
      }
      case 'every': {
        const rows = pick(spec.set);
        if (rows.length < 2) return { truth: true, margin: 0, invalid: 'affirmation vide (moins de 2 lignes concernées)' };
        return { truth: rows.map((i) => holds(i, spec.cond)).every(Boolean), margin };
      }
    }
  } catch (e) {
    if (e instanceof Ambiguous) return { truth: false, margin: 0, invalid: e.message };
    throw e;
  }
}

/** Marge minimale exigée : 1 unité affichée ; 1 point de pourcentage pour une variation ou une part. */
export function requiredMargin(spec: TASpec): number {
  // v2 : la tolérance est déjà dans la marge ; 1e-9 absorbe l'arrondi binaire (0,3 − 0,2 ≠ 0,1).
  return spec.op === 'compare' || spec.op === 'same-row' || spec.op === 'every' ? 1 - 1e-9 : 1;
}

export interface Check {
  ok: boolean;
  problems: string[];
}

export function validateTA(q: TAQuestion): Check {
  const problems: string[] = [];
  if (q.rows.length < 6 || q.rows.length > 25) problems.push('nombre de lignes hors 6–25');
  if (q.statements.length !== 3) problems.push('3 affirmations attendues');
  if (new Set(q.statements.map((s) => s.text)).size !== q.statements.length) problems.push('affirmations en double');
  if (new Set(q.rowLabels).size !== q.rowLabels.length) problems.push('libellés de ligne en double');
  for (const r of q.rows) {
    r.forEach((v, c) => {
      if (!Number.isFinite(v) || roundTo(v, q.columns[c]!.decimals) !== v) problems.push('valeur non affichable telle quelle');
    });
  }
  q.statements.forEach((s, i) => {
    const v = solveTA(q, s.spec);
    if (v.invalid) problems.push(`affirmation ${i + 1} : ${v.invalid}`);
    else if (v.truth !== s.answer) problems.push(`affirmation ${i + 1} : réponse ${s.answer} mais le résolveur trouve ${v.truth}`);
    else if (v.margin < requiredMargin(s.spec)) problems.push(`affirmation ${i + 1} : marge ${v.margin.toFixed(2)} trop faible (l’arrondi affiché pourrait changer la réponse)`);
  });
  return { ok: problems.length === 0, problems };
}

// ---------------------------------------------------------------------------
// Générateur
// ---------------------------------------------------------------------------

function makeTable(r: Rng, level: number) {
  const ctx = r.pick(CONTEXTS);
  const [lo, hi] = LEVELS[level]!.rows;
  const n = r.int(lo, hi);
  const names = r.sample(ctx.names, n);
  const [p0, p1] = ctx.period;
  const columns: TAColumn[] = [p0, p1, ...ctx.others].map((c) => ({ key: c.key, label: c.label, definition: c.definition, decimals: c.decimals }));
  const rows = names.map(() => {
    const a = roundTo(p0.min + r.next() * (p0.max - p0.min), p0.decimals);
    const growth = -0.3 + r.next() * 0.7;
    const b = roundTo(Math.max(unit(p0.decimals), a * (1 + growth)), p0.decimals);
    const others = ctx.others.map((c) => roundTo(c.min + r.next() * (c.max - c.min), c.decimals));
    return [a, b, ...others];
  });
  return { ctx, names, columns, rows };
}

/** Seuil « rond » placé entre deux valeurs triées, à distance ≥ 1 unité de chacune ; null si impossible. */
function thresholdBetween(lowV: number, highV: number, d: number): number | null {
  const u = unit(d);
  if (highV - lowV < 2 * u) return null;
  const mid = (lowV + highV) / 2;
  // On arrondit le plus « rond » possible tout en restant à ≥ 1 unité des deux valeurs.
  for (const step of [100, 50, 10, 5, 1, 0.5, 0.1].filter((s) => s >= u)) {
    const t = Math.round(mid / step) * step;
    if (t - lowV >= u && highV - t >= u) return roundTo(t, d);
  }
  const t = roundTo(mid, d);
  return t - lowV >= u && highV - t >= u ? t : null;
}

interface Built {
  spec: TASpec;
  text: string;
  answer: boolean;
  trap: NamedError;
  explanation: string;
}

function build(f: Family, r: Rng, t: ReturnType<typeof makeTable>): Built | null {
  const { columns, rows, names } = t;
  const n = rows.length;
  const label = (c: number) => columns[c]!.label;
  const d = (c: number) => columns[c]!.decimals;
  const want = r.chance(0.5);
  const numCols = columns.map((_, i) => i);

  switch (f) {
    case 'rank': {
      const col = r.pick(numCols);
      const k = r.int(3, Math.min(5, n - 2));
      const order = rows.map((row, i) => ({ i, v: row[col]! })).sort((a, b) => b.v - a.v);
      const pickFrom = want ? order.slice(0, k) : order.slice(k);
      const row = r.pick(pickFrom).i;
      const pos = order.findIndex((o) => o.i === row) + 1;
      const top = order.slice(0, k + 1).map((o) => `${names[o.i]} ${fmt(o.v, d(col))}`).join(', ');
      return {
        spec: { op: 'rank-top', col, row, k },
        text: `${names[row]} has one of the ${k} highest values of ${label(col)}.`,
        answer: want,
        trap: 'sort-direction',
        explanation: `Sorted by ${label(col)}, highest first: ${top}… ${names[row]} is number ${pos} of ${n}.`,
      };
    }
    case 'median': {
      const col = r.pick(numCols);
      const sorted = rows.map((x) => x[col]!).sort((a, b) => a - b);
      const m = median(sorted);
      const u = unit(d(col));
      const delta = r.int(2, 8) * u * (d(col) === 0 && m > 200 ? 5 : 1);
      const thr = roundTo(want ? m - delta : m + delta, d(col));
      const mean = sorted.reduce((s, x) => s + x, 0) / n;
      const mid = n % 2 ? `${fmt(sorted[(n - 1) / 2]!, d(col))}` : `(${fmt(sorted[n / 2 - 1]!, d(col))} + ${fmt(sorted[n / 2]!, d(col))}) / 2 = ${fmt(m, d(col) + 1)}`;
      return {
        spec: { op: 'median-gt', col, t: thr },
        text: `The median of ${label(col)} is greater than ${fmt(thr, d(col))}.`,
        answer: want,
        trap: (mean > thr) !== (m > thr) ? 'mean-vs-median' : 'median-position',
        explanation: `With ${n} rows, the median of ${label(col)} is ${mid}. The mean (${fmt(mean, d(col) + 1)}) is not what is asked.`,
      };
    }
    case 'half': {
      const col = r.pick(numCols);
      const sorted = rows.map((x) => x[col]!).sort((a, b) => a - b);
      // Seuil à une position choisie : parfois exactement la moitié (piège « exactly-half »).
      const cutAbove = n % 2 === 0 && r.chance(0.35) ? n / 2 : want ? r.int(Math.floor(n / 2) + 1, n - 1) : r.int(1, Math.floor(n / 2) - (n % 2 === 0 ? 1 : 0) || 1);
      const lowIdx = n - cutAbove - 1;
      if (lowIdx < 0 || lowIdx + 1 >= n) return null;
      const thr = thresholdBetween(sorted[lowIdx]!, sorted[lowIdx + 1]!, d(col));
      if (thr === null) return null;
      const c = sorted.filter((v) => v > thr).length;
      const answer = c > n / 2;
      return {
        spec: { op: 'more-than-half', col, cmp: '>', t: thr },
        text: `More than half of the ${t.ctx.plural} have a value of ${label(col)} greater than ${fmt(thr, d(col))}.`,
        answer,
        trap: c === n / 2 ? 'exactly-half' : 'strict-vs-inclusive',
        explanation: `${c} of ${n} rows have ${label(col)} greater than ${fmt(thr, d(col))}${c === n / 2 ? ' — exactly half, which is not more than half' : ''}.`,
      };
    }
    case 'count1':
    case 'count2': {
      const cols = r.sample(numCols, f === 'count1' ? 1 : 2);
      const conds: Array<{ col: number; cmp: '>' | '<'; t: number }> = [];
      for (const col of cols) {
        const sorted = rows.map((x) => x[col]!).sort((a, b) => a - b);
        const i = r.int(Math.floor(n * 0.25), Math.ceil(n * 0.7) - 1);
        const thr = thresholdBetween(sorted[i]!, sorted[i + 1]!, d(col));
        if (thr === null) return null;
        conds.push({ col, cmp: r.chance(0.5) ? '>' : '<', t: thr });
      }
      const c = rows.filter((row) => conds.every((cd) => test(row[cd.col]!, cd.cmp, cd.t))).length;
      const c1 = rows.filter((row) => test(row[conds[0]!.col]!, conds[0]!.cmp, conds[0]!.t)).length;
      const nn = want ? Math.max(1, c - r.int(0, 1)) : c + 1 + r.int(0, 1);
      if (nn < 1 || nn > n) return null;
      const phrase = conds.map((cd) => `${label(cd.col)} ${cd.cmp === '>' ? 'greater than' : 'less than'} ${fmt(cd.t, d(cd.col))}`).join(' and ');
      return {
        spec: { op: 'count-at-least', conds, n: nn },
        text: `At least ${nn} ${t.ctx.plural} have ${phrase}.`,
        answer: c >= nn,
        trap: conds.length > 1 ? 'one-condition' : 'off-by-one',
        explanation: `${c} rows meet ${conds.length > 1 ? 'both conditions' : 'the condition'}${conds.length > 1 ? ` (${c1} meet the first one alone)` : ''}.`,
      };
    }
    case 'pct': {
      const row = r.int(0, n - 1);
      const a = rows[row]![0]!;
      const b = rows[row]![1]!;
      const change = ((b - a) / a) * 100;
      const candidates = [5, 10, 15, 20, 25, 30].filter((p) => Math.abs(change - p) >= 1.5 && change > p === want);
      if (!candidates.length) return null;
      const pct = r.pick(candidates);
      return {
        spec: { op: 'pct-change-gt', from: 0, to: 1, row, pct },
        text: `For ${names[row]}, ${label(1)} was more than ${pct}% greater than ${label(0)}.`,
        answer: change > pct,
        trap: 'pct-of-vs-change',
        explanation: `Percent change = (${fmt(b, d(1))} − ${fmt(a, d(0))}) / ${fmt(a, d(0))} = ${change.toFixed(1)}%. (${label(1)} is ${((b / a) * 100).toFixed(1)}% of ${label(0)} — that is not the change.)`,
      };
    }
    case 'argmax': {
      const [cMax, cMin] = r.sample(numCols, 2) as [number, number];
      const v = solveTA({ rows, columns }, { op: 'argmax-is-argmin', colMax: cMax, colMin: cMin });
      if (v.invalid) return null;
      // Presque toujours fausse au hasard : on écarte la plupart des cas qui ne vont pas dans le sens visé.
      if (v.truth !== want && r.chance(0.85)) return null;
      const iMax = rows.map((x) => x[cMax]!).indexOf(Math.max(...rows.map((x) => x[cMax]!)));
      const iMin = rows.map((x) => x[cMin]!).indexOf(Math.min(...rows.map((x) => x[cMin]!)));
      return {
        spec: { op: 'argmax-is-argmin', colMax: cMax, colMin: cMin },
        text: `The ${t.ctx.rowHeader.toLowerCase()} with the highest ${label(cMax)} also has the lowest ${label(cMin)}.`,
        answer: v.truth,
        trap: 'sort-direction',
        explanation: `Highest ${label(cMax)}: ${names[iMax]}. Lowest ${label(cMin)}: ${names[iMin]}.`,
      };
    }
    case 'imply': {
      const [cIf, cThen] = r.sample(numCols, 2) as [number, number];
      const sIf = rows.map((x) => x[cIf]!).sort((a, b) => a - b);
      const i = r.int(Math.floor(n * 0.5), n - 3);
      const tIf = thresholdBetween(sIf[i]!, sIf[i + 1]!, d(cIf));
      if (tIf === null) return null;
      const anteRows = rows.filter((x) => x[cIf]! > tIf);
      const thenVals = anteRows.map((x) => x[cThen]!).sort((a, b) => a - b);
      // Cohérent : seuil sous le minimum des lignes concernées ; incohérent : au-dessus d'au moins une.
      const all = rows.map((x) => x[cThen]!).sort((a, b) => a - b);
      const minAnte = thenVals[0]!;
      const below = all.filter((v) => v < minAnte);
      const tThen = want
        ? below.length
          ? thresholdBetween(below[below.length - 1]!, minAnte, d(cThen))
          : null
        : thresholdBetween(thenVals[0]!, thenVals[1]!, d(cThen));
      if (tThen === null) return null;
      const counter = anteRows.find((x) => !(x[cThen]! > tThen));
      return {
        spec: { op: 'all-imply', if: { col: cIf, cmp: '>', t: tIf }, then: { col: cThen, cmp: '>', t: tThen } },
        text: `Every ${t.ctx.rowHeader.toLowerCase()} with ${label(cIf)} greater than ${fmt(tIf, d(cIf))} has ${label(cThen)} greater than ${fmt(tThen, d(cThen))}.`,
        answer: !counter,
        trap: 'counterexample',
        explanation: counter
          ? `${names[rows.indexOf(counter)]} has ${label(cIf)} ${fmt(counter[cIf]!, d(cIf))} but ${label(cThen)} ${fmt(counter[cThen]!, d(cThen))}: a counterexample.`
          : `All ${anteRows.length} rows with ${label(cIf)} greater than ${fmt(tIf, d(cIf))} have ${label(cThen)} greater than ${fmt(tThen, d(cThen))}.`,
      };
    }
    case 'share': {
      const col = r.pick([0, 1, 2]);
      const row = r.int(0, n - 1);
      const total = rows.reduce((s, x) => s + x[col]!, 0);
      const share = (rows[row]![col]! / total) * 100;
      const candidates = [2, 3, 4, 5, 6, 8, 10, 12, 15].filter((p) => Math.abs(share - p) >= 1 && share > p === want);
      if (!candidates.length) return null;
      const pct = r.pick(candidates);
      return {
        spec: { op: 'share-gt', col, row, pct },
        text: `${names[row]} accounts for more than ${pct}% of the total ${label(col)} of all ${t.ctx.plural} in the table.`,
        answer: share > pct,
        trap: 'share-of-total',
        explanation: `Total ${label(col)} = ${fmt(total, d(col))}; ${names[row]}: ${fmt(rows[row]![col]!, d(col))}, i.e. ${share.toFixed(1)}% of the total.`,
      };
    }
  }
}

/** Un essai de génération (null si une contrainte n'a pas pu être tenue). */
export function generateTAOnce(level: number, seed: number): TAQuestion | null {
  const r = rng(seed);
  const t = makeTable(r, level);
  const families = r.shuffle(LEVELS[level]!.families);
  const format: TAFormat = families.includes('imply') && level >= 4 && r.chance(0.5) ? 'consistent' : r.pick(['yes-no', 'true-false'] as const);
  const statements: TAStatement[] = [];
  const order = format === 'consistent' ? ['imply' as Family, ...families.filter((f) => f !== 'imply')] : families;
  for (const f of [...order, ...order]) {
    if (statements.length === 3) break;
    const b = build(f, r, t);
    if (!b || statements.some((s) => s.text === b.text)) continue;
    statements.push({ text: b.text, spec: b.spec, answer: b.answer, trap: b.trap, explanation: b.explanation });
  }
  if (statements.length !== 3) return null;
  const q: TAQuestion = {
    kind: 'TA',
    id: taId(level, seed),
    level,
    seed,
    context: t.ctx.id,
    title: t.ctx.title,
    rowHeader: t.ctx.rowHeader,
    rowLabels: t.names,
    columns: t.columns,
    rows: t.rows,
    format,
    instructions: FORMAT_TEXT[format].instructions,
    statements,
  };
  return validateTA(q).ok ? q : null;
}

const taId = (level: number, seed: number) => `gen:ta:${V1}:${level}:${seed}`;

/** Génère une question valide à partir d'une graine (essais dérivés si une contrainte échoue). */
export function generateTAv1(level: number, seed: number, maxTries = 20): { q: TAQuestion; tries: number } | null {
  for (let k = 0; k < maxTries; k++) {
    const q = generateTAOnce(level, derive(seed, k));
    if (q) return { q, tries: k + 1 };
  }
  return null;
}
