// Questions générées par le code (V2.1). Contenu en anglais (questions, options, explications).
// Une question générée n'est jamais stockée : on la régénère depuis son identifiant.

export type GenModel = 'ta' | 'gi' | 'msr' | 'ds' | 'tpa';
export type GenType = 'TA' | 'GI' | 'MSR' | 'DS' | 'TPA';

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
  // Multi-Source Reasoning (V2.1b)
  'override-missed': 'Missed the correction in the email and used the outdated figure from the table.',
  'rule-ignored': 'Did not apply one of the rules (discount, fee or threshold).',
  'wrong-tier': 'Applied the wrong discount tier.',
  'fee-misapplied': 'Handled the fee incorrectly (added it when it does not apply, skipped it, or discounted it).',
  'min-order': 'Used the minimum order instead of the quantity actually ordered.',
  'wrong-row': 'Read the wrong row of the table.',
  'missed-requirement': 'Overlooked one of the requirements.',
  'failed-requirement': 'Chose an option that fails at least one requirement.',
  'not-best': 'Chose an option that meets the requirements but is not the best one.',
  miscount: 'Miscounted the rows that meet all of the requirements.',
  'skip-rule': 'Stopped at the first item that did not fit instead of skipping it and continuing down the ranking.',
  'rank-order': 'Went through the ranking in the wrong order.',
  'assumed-value': 'Treated the unknown as fixed: other allowed values give a different result.',
  // Table Analysis v2 : une étape du raisonnement manquée
  'filter-skipped': 'Skipped the first condition and used all the rows of the table.',
  'averaged-percents': 'Averaged the percents (or ratios) of the rows instead of recomputing one from the totals.',
  'absolute-vs-percent': 'Used the change in amount instead of the percent change (or the reverse).',
  'raw-not-ratio': 'Compared the raw totals without dividing.',
  'percent-not-amount': 'Compared the percents without applying them to their totals.',
  complement: 'Took the opposite: the values that do not meet the condition.',
  // Data Sufficiency
  'ds-two-cases': 'Stopped at the first case that works: another allowed case gives a different answer.',
  'ds-carry-over': 'Used information from the other statement while judging this one alone.',
  'ds-ratio-as-amount': 'Treated a ratio, a percent or a difference as if it gave the amounts themselves.',
  'ds-ratio-enough': 'Looked for the amounts, although a ratio or a percent is enough for this question.',
  'ds-integers': 'Forgot that the values must be positive integers (or that the question asks only for a combination): fewer cases remain than it seems.',
  'ds-forgot-negative': 'Tested positive numbers only: negative numbers can change the answer.',
  'ds-common-factor': 'Overlooked a shared factor: divisibility by two numbers is not always divisibility by their product.',
  'ds-overlap-ignored': 'Counted the overlap twice, or forgot the group that does neither.',
  'ds-no-is-sufficient': 'Forgot that a definite “no” answers the question: the statement is sufficient.',
  'ds-missed-sufficient': 'Did not see that the statement leaves only one possible answer.',
  'ds-one-was-enough': 'Combined the statements although one of them is sufficient alone.',
  'ds-not-combined': 'Did not combine the statements: together they leave only one answer.',
  'ds-redundant': 'Both statements give the same information, so together they add nothing.',
  'ds-together-assumed': 'Assumed that two statements are always enough: together, they still allow different answers.',
  // Two-Part Analysis
  'tpa-swapped': 'This is the answer to the other column.',
  'tpa-one-check': 'This value has no partner in the list that satisfies all of the information.',
  'tpa-reverse-percent': 'Reversed a percent change by applying the same percent in the other direction, instead of dividing.',
  'tpa-added-percents': 'Added or subtracted successive percents instead of applying them one after the other.',
  'tpa-wrong-base': 'Applied the percent to the wrong amount.',
  'tpa-stopped-early': 'Stopped one step before the end.',
  'tpa-change-ignored': 'Used the old price instead of the new one.',
  'tpa-fixed-ignored': 'Left out the fixed costs, or counted them twice.',
  'tpa-unit-cost-ignored': 'Divided by the price (or by the cost) instead of the difference between the two.',
  'tpa-head-start': 'Did not take into account that one of them started earlier.',
  'tpa-equal-split': 'Split the total equally although the two rates are different.',
  'tpa-product': 'Multiplied or added the intervals instead of using their least common multiple.',
  'tpa-wrong-extreme': 'Did not push the situation to its limit: this is not the least or greatest possible value.',
  'tpa-clue-missed': 'Overlooked one of the statements about the order.',
  'tpa-expression': 'Translated one step incorrectly: test the expression with simple numbers.',
  'overlooked-invariance': 'Every allowed value gives the same result, so it can be determined.',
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
  /** Nombre entier exact (magasins, enseignants) : un seuil peut être égal à une valeur du tableau. */
  exact?: boolean;
}

// Table Analysis v2 : une affirmation est une petite expression, évaluée pas à pas par le résolveur.
/** Grandeur d'une ligne : lue, ou calculée à partir de deux colonnes. */
export type TAQty =
  | { q: 'col'; col: number }
  | { q: 'change'; from: number; to: number } // variation en %
  | { q: 'diff'; from: number; to: number }
  | { q: 'ratio'; num: number; den: number }
  | { q: 'part'; base: number; pct: number }; // base × pct / 100
export type TACmp = '>' | '<' | '>=' | '<=';
export interface TACond {
  q: TAQty;
  cmp: TACmp;
  t: number;
}
/** Lignes retenues : liste imposée, puis conditions, puis les k plus hautes ou plus basses. */
export interface TASet {
  rows?: number[];
  conds?: TACond[];
  top?: { q: TAQty; k: number; dir: 'high' | 'low' };
}
export type TANum =
  | { n: 'const'; v: number }
  | { n: 'count'; set: TASet }
  | { n: 'agg'; fn: 'sum' | 'mean' | 'median'; q: TAQty; set: TASet }
  | { n: 'quot'; a: TANum; b: TANum; pct?: boolean }
  | { n: 'growth'; a: TANum; b: TANum } // variation en % de a vers b
  | { n: 'grow-again'; a: TANum; b: TANum }; // b × (b / a)

/** Spécification exécutable d'une affirmation : réévaluée par le résolveur indépendant. */
export type TASpec =
  | { op: 'rank-top'; col: number; row: number; k: number }
  | { op: 'median-gt'; col: number; t: number }
  | { op: 'count-at-least'; conds: Array<{ col: number; cmp: '>' | '<'; t: number }>; n: number }
  | { op: 'pct-change-gt'; from: number; to: number; row: number; pct: number }
  | { op: 'argmax-is-argmin'; colMax: number; colMin: number }
  | { op: 'more-than-half'; col: number; cmp: '>' | '<'; t: number }
  | { op: 'all-imply'; if: { col: number; cmp: '>' | '<'; t: number }; then: { col: number; cmp: '>' | '<'; t: number } }
  | { op: 'share-gt'; col: number; row: number; pct: number }
  // v2
  | { op: 'compare'; left: TANum; cmp: TACmp; right: TANum }
  | { op: 'same-row'; a: TASet; b: TASet } // deux sélections d'une seule ligne
  | { op: 'every'; set: TASet; cond: TACond };

export type TAFormat = 'yes-no' | 'true-false' | 'consistent';

export interface TAStatement {
  text: string;
  spec: TASpec;
  answer: boolean;
  /** Erreur nommée qui mène à la mauvaise réponse. */
  trap: NamedError;
  explanation: string;
  /** v2 : famille de l'affirmation (rotation), et vrai si l'erreur `trap` mène bien à la mauvaise réponse. */
  family?: string;
  trapFlips?: boolean;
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

/** v4 : calcul enchaîné sur les valeurs du graphique (l'incertitude de lecture est propagée). */
export type GIExpr =
  | { e: 'cell'; s: number; c: number }
  /** Valeur de la série `s` dans la catégorie où la somme des séries `by` est la plus haute ou la plus basse. */
  | { e: 'at'; s: number[]; by: number[]; dir: 'high' | 'low' }
  | { e: 'sum' | 'mean'; xs: GIExpr[] }
  | { e: 'const'; v: number }
  | { e: 'diff' | 'quot' | 'times' | 'growth'; a: GIExpr; b: GIExpr }; // growth : variation relative de a vers b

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
  | { op: 'pie-times'; i: number; j: number }
  // v4
  | { op: 'expr'; x: GIExpr; abs?: boolean }
  | { op: 'best'; xs: GIExpr[]; dir: 'high' | 'low'; offset?: number } // index (+ offset) de l'expression extrême
  | { op: 'count-more'; pairs: Array<[GIExpr, GIExpr]> } // nombre de couples où a > b
  /** % des points à droite de x qui sont au-dessus de y ; `minusLeft` : moins le même % à gauche de x. */
  | { op: 'cond-share'; x: number; y: number; minusLeft?: boolean };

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
  /** v4 : famille du menu (rotation). */
  family?: string;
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

// ---------------------------------------------------------------------------
// Multi-Source Reasoning calculable (V2.1b)
// ---------------------------------------------------------------------------

export type MSRTabId = 'table' | 'email' | 'policy';

export interface MSRTable {
  rowHeader: string;
  columns: Array<{ label: string; decimals: number; prefix?: string }>;
  rowLabels: string[];
  /** Valeurs affichées (unités d'affichage). */
  rows: number[][];
}

export interface MSRTab {
  id: MSRTabId;
  title: string;
  /** En-tête d'un courriel (From / To / Subject). */
  meta?: string[];
  paragraphs: string[];
  table?: MSRTable;
}

/** mc : choix multiple à 5 options ; les autres : tableau de 3 affirmations à deux réponses. */
export type MSRFormat = 'mc' | 'yes-no' | 'true-false' | 'determined';

export interface MSRStatement {
  text: string;
  answer: boolean;
  trap: NamedError;
  explanation: string;
}

export interface MSRItem {
  /** Famille de question (cost, best, count, comply, approval, determined, total, eligible, selected). */
  kind: string;
  format: MSRFormat;
  prompt: string;
  /** Choix multiple : options, bonne réponse, erreur nommée de chaque option (null = bonne). */
  options: string[];
  answer: number;
  errors: Array<NamedError | null>;
  /** Affirmations (formats à deux réponses). */
  statements: MSRStatement[];
  explanation: string;
  /** Onglets nécessaires (calculés : un onglet compte s'il change la réponse quand on l'ignore). */
  sources: MSRTabId[];
}

/** Une question d'un ensemble MSR : les onglets sont partagés par les 3 questions de l'ensemble. */
export interface MSRQuestion {
  kind: 'MSR';
  id: string;
  level: number;
  seed: number;
  /** Rang dans l'ensemble (0, 1, 2). */
  index: number;
  context: string;
  tabs: MSRTab[];
  item: MSRItem;
}

// ---------------------------------------------------------------------------
// Data Sufficiency
// ---------------------------------------------------------------------------

export interface DSQuestion {
  kind: 'DS';
  id: string;
  level: number;
  seed: number;
  context: string;
  /** Famille de question (rotation). */
  family: string;
  /** Données communes et question. */
  stem: string;
  statements: [string, string];
  /** Les 5 options officielles, toujours dans le même ordre. */
  options: string[];
  answer: number;
  errors: Array<NamedError | null>;
  /** Un paragraphe par étape : énoncé (1), énoncé (2), puis les deux ensemble si besoin. */
  explanation: string[];
}

// ---------------------------------------------------------------------------
// Two-Part Analysis
// ---------------------------------------------------------------------------

export interface TPAQuestion {
  kind: 'TPA';
  id: string;
  level: number;
  seed: number;
  context: string;
  family: string;
  stem: string;
  /** Consigne : ce que demande chaque colonne. */
  ask: string;
  columns: [string, string];
  /** Options communes aux deux colonnes. */
  options: string[];
  answers: [number, number];
  /** Par colonne, erreur nommée de chaque option (null pour la bonne). */
  errors: [Array<NamedError | null>, Array<NamedError | null>];
  explanation: string;
}

export type GeneratedQuestion = TAQuestion | GIQuestion | MSRQuestion | DSQuestion | TPAQuestion;

/** Réponse de l'utilisateur à une question générée (MSR : [option] ou une réponse par affirmation). */
export type GenResponse =
  | { kind: 'TA'; answers: Array<boolean | null> }
  | { kind: 'GI'; answers: Array<number | null> }
  | { kind: 'MSR'; answers: Array<number | boolean | null> }
  | { kind: 'DS'; answers: Array<number | null> }
  | { kind: 'TPA'; answers: Array<number | null> };
