// Référentiel des livres officiels : plages de numéros par type et difficulté (données de CLAUDE.md).
// Ce sont des numéros et des étiquettes publics (table des matières), pas du contenu des livres.

export type BookId = 'og' | 'qr' | 'vr';
/** Types des livres (PS, DS, TPA, RC, CR) + types générés par le code (TA, GI : V2.1a ; MSR : V2.1b). */
export type QType = 'PS' | 'DS' | 'TPA' | 'RC' | 'CR' | 'TA' | 'GI' | 'MSR';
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
  TA: { label: 'Table Analysis', section: 'DI' },
  GI: { label: 'Graphics Interpretation', section: 'DI' },
  MSR: { label: 'Multi-Source Reasoning', section: 'DI' },
};

/** Types présents dans les livres (les autres ne sont que générés). */
export const BOOK_TYPES: QType[] = ['PS', 'DS', 'TPA', 'RC', 'CR'];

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

/** Une même question présente dans deux livres : une seule entrée, comptée une fois.
 *  VRv 239 / OG 741 n'en est pas un (décision du 3/12) : deux entrées distinctes. */
export const DUPLICATES: Array<[string, string]> = [['og:667', 'vr:155']];

/** Ancienne fusion à défaire dans les packs déjà importés (migration v7). */
export const SPLIT_DUPLICATES: Array<[string, string]> = [['og:741', 'vr:239']];

/**
 * Questions bloquées (identifiant canonique) : jamais proposées ni corrigées tant qu'une décision
 * est en attente. Vide depuis le 3/12 (VRv 239 / OG 741 tranchée : deux entrées distinctes).
 */
export const BLOCKED: Record<string, string> = {};

/** Erratum : VRv 286, bonne réponse E (le corrigé imprimé indique B). */
export const ERRATA: Record<string, AnswerKey> = { 'vr:286': 'E' };

export const refId = (book: BookId, n: number): string => `${book}:${n}`;

export function refLabel(ref: string): string {
  if (ref.startsWith('gen:')) {
    // « gen:ta:1:3:12345 » → « TA généré · niv. 3 · #9ix » ; MSR : « … · q2/3 » (rang dans l'ensemble).
    if (ref.startsWith('gen:drill:')) {
      // « gen:drill:calc:1:3:12345 » → « Entraîneur (calc) · niv. 3 · #9ix »
      const [, , mod, , lv, sd] = ref.split(':');
      return `Entraîneur (${mod}) · niv. ${lv} · #${Number(sd).toString(36).slice(-4)}`;
    }
    const [, model, , level, seed, index] = ref.split(':');
    const q = index !== undefined ? ` · q${Number(index) + 1}/3` : '';
    return `${model?.toUpperCase()} généré · niv. ${level} · #${Number(seed).toString(36).slice(-4)}${q}`;
  }
  const [b, n] = ref.split(':') as [BookId, string];
  return `${BOOKS[b]?.short ?? b} ${n}`;
}
