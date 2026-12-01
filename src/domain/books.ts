// Référentiel des livres officiels : plages de numéros par type et difficulté (données de CLAUDE.md).
// Ce sont des numéros et des étiquettes publics (table des matières), pas du contenu des livres.

export type BookId = 'og' | 'qr' | 'vr';
export type QType = 'PS' | 'DS' | 'TPA' | 'RC' | 'CR';
export type Diff = 'E' | 'M' | 'H';
export type Section = 'Quant' | 'Verbal' | 'DI';
export type AnswerKey = 'A' | 'B' | 'C' | 'D' | 'E';

export const BOOKS: Record<BookId, { label: string; short: string }> = {
  og: { label: 'OG 2024-2025', short: 'OG' },
  qr: { label: 'Quant Review 2025-2026', short: 'QRv' },
  vr: { label: 'Verbal Review 2025-2026', short: 'VRv' },
};

export const TYPES: Record<QType, { label: string; section: Section }> = {
  PS: { label: 'Problem Solving', section: 'Quant' },
  DS: { label: 'Data Sufficiency', section: 'DI' },
  TPA: { label: 'Two-Part Analysis', section: 'DI' },
  RC: { label: 'Reading Comprehension', section: 'Verbal' },
  CR: { label: 'Critical Reasoning', section: 'Verbal' },
};

export const SECTIONS: Record<Section, string> = {
  Quant: 'Quantitative Reasoning',
  Verbal: 'Verbal Reasoning',
  DI: 'Data Insights',
};

export const DIFFS: Record<Diff, string> = { E: 'Easy', M: 'Medium', H: 'Hard' };

export interface Range {
  book: BookId;
  type: QType;
  diff: Diff;
  from: number;
  to: number;
}

const r = (book: BookId, type: QType, e: [number, number], m: [number, number], h: [number, number]): Range[] => [
  { book, type, diff: 'E', from: e[0], to: e[1] },
  { book, type, diff: 'M', from: m[0], to: m[1] },
  { book, type, diff: 'H', from: h[0], to: h[1] },
];

export const RANGES: Range[] = [
  ...r('og', 'PS', [1, 100], [101, 176], [177, 271]),
  ...r('og', 'DS', [272, 321], [322, 364], [365, 407]),
  ...r('og', 'TPA', [408, 422], [423, 443], [444, 455]),
  ...r('og', 'RC', [456, 500], [501, 559], [560, 619]),
  ...r('og', 'CR', [620, 679], [680, 737], [738, 801]),
  ...r('qr', 'PS', [1, 82], [83, 151], [152, 207]),
  ...r('vr', 'RC', [1, 47], [48, 109], [110, 143]),
  ...r('vr', 'CR', [144, 187], [188, 235], [236, 290]),
];

export const BOOK_SIZE: Record<BookId, number> = { og: 801, qr: 207, vr: 290 };

/** Plage (type, difficulté) d'un numéro, ou null s'il est hors livre. */
export function rangeOf(book: BookId, n: number): Range | null {
  return RANGES.find((x) => x.book === book && n >= x.from && n <= x.to) ?? null;
}

/** Une même question présente dans deux livres : une seule entrée, comptée une fois. */
export const DUPLICATES: Array<[string, string]> = [
  ['og:667', 'vr:155'],
  ['og:741', 'vr:239'],
];

/**
 * Questions bloquées (identifiant canonique) : jamais proposées ni corrigées tant que la décision
 * n'est pas prise. Décision du 30/11 : VRv 239 / OG 741 bloquée jusqu'à la réponse de l'utilisateur
 * (même question avec une réponse propre à chaque livre, ou deux entrées distinctes ?).
 */
export const BLOCKED: Record<string, string> = {
  'og:741': 'VRv 239 / OG 741 : doublon à confirmer (même question ou deux entrées distinctes ?)',
};

/** Erratum : VRv 286, bonne réponse E (le corrigé imprimé indique B). */
export const ERRATA: Record<string, AnswerKey> = { 'vr:286': 'E' };

export const refId = (book: BookId, n: number): string => `${book}:${n}`;

export function refLabel(ref: string): string {
  const [b, n] = ref.split(':') as [BookId, string];
  return `${BOOKS[b]?.short ?? b} ${n}`;
}
