// Questions générées par le code (V2.1). Contenu en anglais (questions, options, explications).
// Une question générée n'est jamais stockée : on la régénère depuis son identifiant.

export type GenModel = 'ta' | 'gi';
export type GenType = 'TA' | 'GI';

/** Erreurs nommées : chaque distracteur (ou piège d'affirmation) correspond à l'une d'elles. */
export const NAMED_ERRORS = {
  'sort-direction': 'Sorted in the wrong direction (ascending instead of descending, or the reverse).',
  'wrong-column': 'Read the wrong column.',
  'mean-vs-median': 'Used the mean instead of the median (or the reverse).',
  'median-position': 'Took the wrong middle value (even number of rows: the median is the average of the two middle values).',
  'strict-vs-inclusive': 'Treated “greater than” as “at least” (or the reverse).',
  'one-condition': 'Checked only one of the two conditions.',
  'pct-of-vs-change': 'Confused “percent of” with “percent change”.',
  'wrong-base': 'Divided by the wrong base (inverted the ratio).',
  'exactly-half': '“More than half” excludes exactly half.',
  'counterexample': 'Missed the row that contradicts the claim.',
  'share-of-total': 'Compared raw values instead of shares of the total.',
  'wrong-series': 'Read the wrong data series.',
  'wrong-period': 'Read the wrong year or category.',
  'units': 'Ignored the unit shown on the axis (e.g., thousands).',
  'baseline': 'Compared bar heights on an axis that does not start at zero.',
  'sum-of-parts': 'Read one segment instead of the stacked total (or the reverse).',
  'correlation-sign': 'Misjudged the direction of the relationship.',
  'off-by-one': 'Miscounted by one (boundary case).',
  'misread-scale': 'Misread the scale between gridlines (estimate too far from the plotted value).',
} as const;
export type NamedError = keyof typeof NAMED_ERRORS;

// ---------------------------------------------------------------------------
// Table Analysis
// ---------------------------------------------------------------------------

export interface TAColumn {
  key: string;
  label: string;
  /** Définition affichée sous le tableau (unité, période, mode de calcul). */
  definition: string;
  decimals: number;
}

/** Spécification exécutable d'une affirmation : réévaluée par le résolveur indépendant. */
export type TASpec =
  | { op: 'rank-top'; col: number; row: number; k: number }
  | { op: 'median-gt'; col: number; t: number }
  | { op: 'count-at-least'; conds: Array<{ col: number; cmp: '>' | '<'; t: number }>; n: number }
  | { op: 'pct-change-gt'; from: number; to: number; row: number; pct: number }
  | { op: 'argmax-is-argmin'; colMax: number; colMin: number }
  | { op: 'more-than-half'; col: number; cmp: '>' | '<'; t: number }
  | { op: 'all-imply'; if: { col: number; cmp: '>' | '<'; t: number }; then: { col: number; cmp: '>' | '<'; t: number } }
  | { op: 'share-gt'; col: number; row: number; pct: number };

export type TAFormat = 'yes-no' | 'true-false' | 'consistent';

export interface TAStatement {
  text: string;
  spec: TASpec;
  answer: boolean;
  /** Erreur nommée qui mène à la mauvaise réponse. */
  trap: NamedError;
  explanation: string;
}

export interface TAQuestion {
  kind: 'TA';
  id: string;
  level: number;
  seed: number;
  context: string;
  title: string;
  rowHeader: string;
  rowLabels: string[];
  columns: TAColumn[];
  /** Valeurs affichées (déjà arrondies à `decimals`) : la vérité se juge sur elles. */
  rows: number[][];
  format: TAFormat;
  instructions: string;
  statements: TAStatement[];
}

// ---------------------------------------------------------------------------
// Graphics Interpretation
// ---------------------------------------------------------------------------

export type ChartType = 'bar' | 'stacked' | 'line' | 'scatter' | 'pie';

export interface Chart {
  type: ChartType;
  title: string;
  /** Catégories (barres, courbes, secteurs) ; absent pour un nuage de points. */
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  /** Nuage de points : couples (x, y). */
  points?: Array<[number, number]>;
  xLabel: string;
  yLabel: string;
  /** Graduation de l'axe des valeurs. */
  yMin: number;
  yMax: number;
  yStep: number;
  xMin?: number;
  xMax?: number;
  xStep?: number;
  /** Unité de l'axe (ex. « thousands of units ») : piège « units ». */
  unit: string;
  /** Tolérance de lecture sur l'axe des valeurs (et des x pour un nuage) : une demi-graduation au plus. */
  readTol: number;
  xReadTol?: number;
  /** Valeurs affichées en étiquette (secteurs d'un camembert) : lecture exacte. */
  labeled?: boolean;
}

/** Spécification exécutable d'un menu déroulant (réévaluée par le résolveur indépendant). */
export type GISpec =
  | { op: 'ratio'; a: [number, number]; b: [number, number] } // [série, catégorie]
  | { op: 'count-above'; s: number; t: number }
  | { op: 'diff-max-min'; s: number; mult: number }
  | { op: 'stack-total'; c: number; mult: number }
  | { op: 'stack-share'; c: number; comp: number }
  | { op: 'pct-change'; s: number; c1: number; c2: number }
  | { op: 'peak'; s: number }
  | { op: 'corr' }
  | { op: 'count-quadrant'; x: number; y: number }
  | { op: 'pie-share'; i: number }
  | { op: 'pie-times'; i: number; j: number };

/** exact : la bonne option est la valeur exacte ; closest : l'option la plus proche (« approximately »). */
export type GIMatch = 'exact' | 'closest' | 'category';

export interface GIBlank {
  /** Phrase avec un trou « {} ». */
  text: string;
  spec: GISpec;
  match: GIMatch;
  options: string[];
  /** Valeur numérique de chaque option (index de catégorie pour « peak » / « corr »). */
  values: number[];
  answer: number;
  /** Erreur nommée de chaque option (null pour la bonne réponse). */
  errors: Array<NamedError | null>;
  explanation: string;
}

export interface GIQuestion {
  kind: 'GI';
  id: string;
  level: number;
  seed: number;
  context: string;
  chart: Chart;
  instructions: string;
  blanks: [GIBlank, GIBlank];
}

export type GeneratedQuestion = TAQuestion | GIQuestion;

/** Réponse de l'utilisateur à une question générée. */
export type GenResponse = { kind: 'TA'; answers: Array<boolean | null> } | { kind: 'GI'; answers: Array<number | null> };
