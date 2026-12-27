// Plan de révision S1–S11 (CLAUDE.md, « Plan »). Données déclaratives : semaines et éléments.
// Le découpage en séances, le calendrier et le retard sont calculés dans schedule.ts.

import type { BookId, Diff, QType, Section } from './books.ts';
import { addDays, compareLocal, isoWeekday, type LocalDate } from './dates.ts';

/** F13 : test le 13 févr. (décision du 27/12). Les autres scénarios forment l'ancien plan, gardé consultable. */
export type Scenario = 'undecided' | 'A' | 'B' | 'A-retest' | 'F13';
export type WeekScenario = 'common' | 'A' | 'B' | 'F13';
/** none = sans chrono ; blocks = chrono par blocs de 10 ; strict = chrono strict. */
export type Timed = 'none' | 'blocks' | 'strict';
export type ItemKind = 'course' | 'range' | 'filter' | 'mock' | 'analysis' | 'review' | 'milestone' | 'test' | 'generated';

/** Séance de questions générées par le code (types et nombre). */
export interface GenSpec {
  types: QType[];
  count: number;
}

export interface WeekDef {
  id: string;
  scenario: WeekScenario;
  start: LocalDate;
  end: LocalDate;
  /** Heures prévues par le tableau du plan. */
  hours: number;
  timed: Timed;
  content: string;
}

/** Contenu choisi à la volée (index, notion ou section faible). */
export interface FilterSpec {
  books: BookId[];
  type?: QType;
  diff?: Diff;
  parity?: 'all' | 'odd' | 'even';
  /** Familles d'index (ex. 'alg') ; vide = toutes. */
  families?: string[];
  /** Critère qui dépend de mes résultats : résolu plus tard (V1.3 / V1.5 / V2). */
  dynamic?: 'weak-families' | 'weakest-section' | 'weakest-type' | 'weakest-section-hard-reviews';
  count: number;
  /** Numéros autorisés (ex. plage Easy 1–100). */
  from?: number;
  to?: number;
}

export interface PlanItem {
  id: string;
  week: string;
  kind: ItemKind;
  label: string;
  book?: BookId;
  type?: QType;
  section?: Section;
  from?: number;
  to?: number;
  parity?: 'all' | 'odd' | 'even';
  filter?: FilterSpec;
  /** Durée fixe (cours, mock, analyse, relecture). */
  minutes?: number;
  /** Date imposée (mocks, test, analyse, jalons). */
  date?: LocalDate;
  /** Jalon : date limite. */
  deadline?: LocalDate;
  /** Rappel : « until-done » = tous les jours jusqu'à ce qu'il soit coché ;
   *  « before-deadline » = tous les jours jusqu'à la date limite, sauf s'il est coché. */
  remind?: 'until-done' | 'before-deadline';
  /** Jamais coupé (mocks + analyse, révisions, Data Insights, Critical Reasoning). */
  protected: boolean;
  timed: Timed;
  /** Cours : types de questions qu'il prépare (une série de ces types ne passe jamais avant lui). */
  covers?: QType[];
  /** Questions explicites (éléments ajoutés par la règle 70/50, choisis à la validation). */
  refs?: string[];
  /** Questions générées (V2.1) : générées au démarrage de la séance. */
  gen?: GenSpec;
  /** Rang dans l'ordre de coupe pour un élément « filtre » entier (sinon calculé par question). */
  cutTier?: number;
  note?: string;
}

const PLAN_START_DATE: LocalDate = '2026-11-28';
export const PLAN_START: LocalDate = PLAN_START_DATE;

export const WEEKS: WeekDef[] = [
  { id: 'S1', scenario: 'common', start: '2026-11-28', end: '2026-11-29', hours: 5.5, timed: 'none', content: 'Fondations, sans chrono' },
  { id: 'S2', scenario: 'common', start: '2026-11-30', end: '2026-12-06', hours: 12.25, timed: 'none', content: 'Cours + Easy, sans chrono' },
  { id: 'S3', scenario: 'common', start: '2026-12-07', end: '2026-12-13', hours: 12.25, timed: 'none', content: 'Easy + TPA, mock 1' },
  { id: 'S4', scenario: 'common', start: '2026-12-14', end: '2026-12-20', hours: 12.25, timed: 'blocks', content: 'Medium, chrono par blocs de 10' },
  { id: 'S5', scenario: 'common', start: '2026-12-21', end: '2026-12-27', hours: 9, timed: 'blocks', content: 'Medium, chrono par blocs de 10' },
  { id: 'S6', scenario: 'common', start: '2026-12-28', end: '2027-01-03', hours: 10.5, timed: 'blocks', content: 'Medium, mock 2 et décision' },
  { id: 'S7-A', scenario: 'A', start: '2027-01-04', end: '2027-01-09', hours: 8, timed: 'strict', content: 'Mock 3, Hard ciblé, test' },
  { id: 'S7-B', scenario: 'B', start: '2027-01-04', end: '2027-01-10', hours: 14, timed: 'blocks', content: 'Reviews Medium' },
  { id: 'S8-B', scenario: 'B', start: '2027-01-11', end: '2027-01-17', hours: 14, timed: 'strict', content: 'Hard, chrono strict, mock 3' },
  { id: 'S9-B', scenario: 'B', start: '2027-01-18', end: '2027-01-24', hours: 14, timed: 'strict', content: 'QR Hard, mock 4' },
  { id: 'S10-B', scenario: 'B', start: '2027-01-25', end: '2027-01-31', hours: 14, timed: 'strict', content: 'Verbal Hard, mock 5' },
  { id: 'S11-B', scenario: 'B', start: '2027-02-01', end: '2027-02-05', hours: 6, timed: 'strict', content: 'Hard Reviews, révisions, test' },
];

const range = (
  week: string,
  book: BookId,
  type: QType,
  from: number,
  to: number,
  timed: Timed,
  parity: 'all' | 'odd' | 'even' = 'all',
  note?: string,
): PlanItem => ({
  id: `${week}-${type}-${book.toUpperCase()}-${from}-${to}${parity === 'all' ? '' : `-${parity}`}`,
  week,
  kind: 'range',
  label: `${type === 'PS' ? 'QR' : type} ${BOOK_SHORT[book]} ${from}–${to}${parity === 'odd' ? ' impairs' : parity === 'even' ? ' pairs' : ''}`,
  book,
  type,
  from,
  to,
  parity,
  protected: PROTECTED_TYPES.has(type),
  timed,
  note,
});

const ALL_TYPES: QType[] = ['PS', 'DS', 'TPA', 'RC', 'CR'];
const course = (week: string, slug: string, label: string, minutes: number, covers: QType[]): PlanItem => ({
  id: `${week}-COURS-${slug}`,
  week,
  kind: 'course',
  label,
  minutes,
  covers,
  protected: false,
  timed: 'none',
});

const mock = (week: string, n: number, date: LocalDate): PlanItem => ({
  id: `${week}-MOCK${n}`,
  week,
  kind: 'mock',
  label: `Examen blanc n° ${n}`,
  minutes: 150,
  date,
  protected: true,
  timed: 'strict',
  note: '2 h 15 de test + pauses et préparation.',
});

const BOOK_SHORT: Record<BookId, string> = { og: 'OG', qr: 'QRv', vr: 'VRv' };
/** Jamais coupés : Data Insights et Critical Reasoning. */
export const PROTECTED_TYPES = new Set<QType>(['DS', 'TPA', 'CR']);

const BASE_ITEMS: PlanItem[] = [
  // S1 — 28–29 nov.
  {
    id: 'S1-RESERVER-6-FEVR',
    week: 'S1',
    kind: 'milestone',
    label: 'Réserver le test du 6 févr.',
    date: PLAN_START_DATE,
    remind: 'until-done',
    protected: true,
    timed: 'none',
    note: 'Option sûre : à réserver dès maintenant, quel que soit le scénario.',
  },
  course('S1', 'OG2', 'OG ch.2 — stratégies', 60, ALL_TYPES),
  range('S1', 'og', 'CR', 620, 634, 'none'),
  {
    id: 'S1-QR-OG-EASY-ALG',
    week: 'S1',
    kind: 'filter',
    label: '15 QR Easy algèbre (index)',
    type: 'PS',
    filter: { books: ['og'], type: 'PS', diff: 'E', families: ['alg'], count: 15 },
    protected: false,
    timed: 'none',
  },
  course('S1', 'OG5-DS', 'OG ch.5 — partie DS', 45, ['DS']),
  range('S1', 'og', 'DS', 272, 286, 'none'),
  range('S1', 'og', 'RC', 456, 470, 'none'),
  // S2 — 30 nov.–6 déc.
  course('S2', 'OG3', 'OG ch.3 — Math Review', 120, ['PS', 'DS']),
  course('S2', 'OG7', 'OG ch.7 — Verbal Review', 90, ['RC', 'CR']),
  range('S2', 'og', 'PS', 1, 100, 'none', 'odd', 'Impairs restants (hors questions déjà prévues ou faites).'),
  range('S2', 'og', 'CR', 635, 664, 'none'),
  range('S2', 'og', 'DS', 287, 321, 'none'),
  // S3 — 7–13 déc.
  range('S3', 'og', 'CR', 665, 679, 'none'),
  range('S3', 'og', 'RC', 471, 500, 'none'),
  // Cours avant la série (décision du 30/11 : ordre cours → série).
  course('S3', 'OG5-TPA', 'OG ch.5 — partie TPA', 45, ['TPA']),
  range('S3', 'og', 'TPA', 408, 422, 'none'),
  {
    id: 'S3-QR-OG-EVEN-WEAK',
    week: 'S3',
    kind: 'filter',
    label: 'QR OG pairs sur notions faibles (≤ 10)',
    type: 'PS',
    filter: { books: ['og'], type: 'PS', diff: 'E', parity: 'even', dynamic: 'weak-families', count: 10, from: 1, to: 100 },
    protected: false,
    timed: 'none',
    cutTier: 2,
    note: 'Notions faibles : choisies par le moteur de recommandation (V2.3) d’après tes résultats ; sans données suffisantes (5 tentatives par notion), la séance attend.',
  },
  {
    id: 'S3-VERIFIER-REPORT',
    week: 'S3',
    kind: 'milestone',
    label: 'Vérifier sur mba.com les frais et délais de report du test',
    date: '2026-12-13',
    deadline: '2026-12-13',
    remind: 'before-deadline',
    protected: true,
    timed: 'none',
    note: 'À faire avant de réserver le 9 janv.',
  },
  {
    id: 'S3-RESERVER-9-JANV',
    week: 'S3',
    kind: 'milestone',
    label: 'Réserver le test du 9 janv. (au plus tard)',
    date: '2026-12-13',
    deadline: '2026-12-13',
    remind: 'before-deadline',
    protected: true,
    timed: 'none',
    note: 'Seulement si le mock 1 rend le scénario A probable (≥ 625).',
  },
  mock('S3', 1, '2026-12-12'),
  {
    id: 'S3-ANALYSE-MOCK1',
    week: 'S3',
    kind: 'analysis',
    label: 'Analyse du mock 1',
    minutes: 120,
    date: '2026-12-13',
    protected: true,
    timed: 'none',
  },
  // S4 — 14–20 déc.
  range('S4', 'og', 'PS', 101, 140, 'blocks'),
  range('S4', 'og', 'CR', 680, 709, 'blocks'),
  range('S4', 'og', 'RC', 501, 530, 'blocks'),
  {
    id: 'S4-WEAKEST-SECTION',
    week: 'S4',
    kind: 'filter',
    label: '2 séances sur la section la plus faible du mock 1',
    filter: { books: ['og'], dynamic: 'weakest-section', count: 30 },
    protected: false,
    timed: 'blocks',
    note: 'Section déterminée par le mock 1 (saisie en V1.5).',
  },
  // S5 — 21–27 déc.
  range('S5', 'og', 'PS', 141, 176, 'blocks'),
  range('S5', 'og', 'CR', 710, 737, 'blocks'),
  range('S5', 'og', 'TPA', 423, 443, 'blocks'),
  // S6 — 28 déc.–3 janv.
  range('S6', 'og', 'DS', 322, 364, 'blocks'),
  range('S6', 'og', 'RC', 531, 559, 'blocks'),
  mock('S6', 2, '2027-01-02'),
  {
    id: 'S6-DECISION',
    week: 'S6',
    kind: 'analysis',
    label: 'Analyse du mock 2 et décision de scénario',
    minutes: 120,
    date: '2027-01-03',
    protected: true,
    timed: 'none',
  },
  // S7-A — 4–9 janv.
  mock('S7-A', 3, '2027-01-05'),
  {
    id: 'S7-A-HARD-WEAKEST-TYPE',
    week: 'S7-A',
    kind: 'filter',
    label: '20 Hard OG du type le plus faible',
    filter: { books: ['og'], diff: 'H', dynamic: 'weakest-type', count: 20 },
    date: '2027-01-07',
    protected: false,
    timed: 'strict',
  },
  {
    id: 'S7-A-RELECTURE-CARNET',
    week: 'S7-A',
    kind: 'review',
    label: 'Relecture du carnet d’erreurs',
    minutes: 90,
    date: '2027-01-08',
    protected: true,
    timed: 'none',
  },
  { id: 'S7-A-TEST', week: 'S7-A', kind: 'test', label: 'Test GMAT', date: '2027-01-09', protected: true, timed: 'strict' },
  // S7-B — 4–10 janv.
  range('S7-B', 'vr', 'CR', 188, 235, 'blocks'),
  range('S7-B', 'vr', 'RC', 48, 109, 'blocks'),
  range('S7-B', 'qr', 'PS', 83, 151, 'blocks', 'odd'),
  // S8-B — 11–17 janv.
  range('S8-B', 'og', 'DS', 365, 407, 'strict'),
  range('S8-B', 'og', 'TPA', 444, 455, 'strict'),
  range('S8-B', 'og', 'CR', 738, 770, 'strict'),
  mock('S8-B', 3, '2027-01-16'),
  // S9-B — 18–24 janv.
  range('S9-B', 'og', 'PS', 177, 271, 'strict'),
  mock('S9-B', 4, '2027-01-23'),
  // S10-B — 25–31 janv.
  range('S10-B', 'og', 'CR', 771, 801, 'strict'),
  range('S10-B', 'og', 'RC', 560, 619, 'strict'),
  mock('S10-B', 5, '2027-01-30'),
  // S11-B — 1–5 févr.
  {
    id: 'S11-B-HARD-REVIEWS',
    week: 'S11-B',
    kind: 'filter',
    label: 'Hard Reviews de la section la plus faible (≤ 35)',
    filter: { books: ['qr', 'vr'], diff: 'H', dynamic: 'weakest-section-hard-reviews', count: 35 },
    protected: false,
    timed: 'strict',
    note: 'QRv 152–207, VRv 236–290 ou VRv 110–143 selon la section la plus faible.',
  },
  { id: 'S11-B-TEST', week: 'S11-B', kind: 'test', label: 'Test GMAT', date: '2027-02-06', protected: true, timed: 'strict' },
];

/** Semaines qui reçoivent la séance générée du vendredi (décision du 2/12 : S4 à S10).
 *  Pas S7-A (décision du 3/12) : le vendredi 8 janv. est la veille du test, relecture du carnet seulement. */
const GEN_FRIDAY_WEEKS = ['S4', 'S5', 'S6', 'S7-B', 'S8-B', 'S9-B', 'S10-B'];
/** Jours sans GMAT connus à la construction du plan (24–25 déc.) : la séance glisse au jour suivant. */
const NO_GMAT: LocalDate[] = ['2026-12-24', '2026-12-25'];

/** Types générés du vendredi (V2.1a : TA et GI ; V2.1b : + 1 ensemble MSR, soit 1 ensemble + 7 TA/GI). */
export const GEN_DI_TYPES: QType[] = ['TA', 'GI', 'MSR'];

/**
 * Chaque vendredi de S4 à S10 : 10 questions générées (1 ensemble MSR de 3 + 7 TA/GI en alternance),
 * comptées comme Data Insights, donc jamais coupées. Un vendredi sans GMAT (25 déc.) glisse au jour
 * suivant de la même semaine. Identifiants inchangés depuis V2.1a (un vendredi déjà fait le reste).
 */
function fridayGenerated(): PlanItem[] {
  return GEN_FRIDAY_WEEKS.map((id) => {
    const w = WEEKS.find((x) => x.id === id)!;
    let d = w.start;
    while (isoWeekday(d) !== 5 && compareLocal(d, w.end) < 0) d = addDays(d, 1);
    while (NO_GMAT.includes(d) && compareLocal(d, w.end) < 0) d = addDays(d, 1);
    return {
      id: `${id}-GEN-DI`,
      week: id,
      kind: 'generated' as const,
      label: '10 questions Data Insights générées (TA / GI / MSR)',
      section: 'DI' as const,
      gen: { types: GEN_DI_TYPES, count: 10 },
      minutes: 45,
      date: d,
      protected: true,
      timed: w.timed === 'none' ? ('blocks' as const) : w.timed,
      note: 'Questions générées par le code (1 ensemble Multi-Source Reasoning + 7 Table Analysis / Graphics Interpretation) : absentes des livres.',
    };
  });
}

export const ITEMS: PlanItem[] = [...BASE_ITEMS, ...fridayGenerated()];

// ---------------------------------------------------------------------------
// Plan du 13 févr. (décision du 27/12) : S1–S6 inchangées, une semaine de rattrapage (S7), puis le contenu de
// S7-B à S11-B décalé de 7 jours ; 30 questions Data Insights générées par semaine.
// ---------------------------------------------------------------------------

export const F13_TEST_DATE: LocalDate = '2027-02-13';
/** Premier jour où le nouveau plan est proposé. */
export const F13_FROM: LocalDate = '2026-12-27';

export const F13_WEEKS: WeekDef[] = [
  { id: 'S7', scenario: 'F13', start: '2027-01-04', end: '2027-01-10', hours: 11.5, timed: 'blocks', content: 'Rattrapage, mock 2' },
  { id: 'S8', scenario: 'F13', start: '2027-01-11', end: '2027-01-17', hours: 11.5, timed: 'blocks', content: 'Reviews Medium' },
  { id: 'S9', scenario: 'F13', start: '2027-01-18', end: '2027-01-24', hours: 11.5, timed: 'strict', content: 'Hard, chrono strict, mock 3' },
  { id: 'S10', scenario: 'F13', start: '2027-01-25', end: '2027-01-31', hours: 11.5, timed: 'strict', content: 'QR Hard, mock 4' },
  { id: 'S11', scenario: 'F13', start: '2027-02-01', end: '2027-02-07', hours: 11.5, timed: 'strict', content: 'Verbal Hard, mock 5' },
  { id: 'S12', scenario: 'F13', start: '2027-02-08', end: '2027-02-12', hours: 6, timed: 'strict', content: 'Hard Reviews, révisions, test' },
];

/** Éléments de l'ancien plan sans objet pour le 13 févr. (tests des 9 janv. et 6 févr., mock 2 du 2 janv.). */
const F13_DROPPED = new Set(['S1-RESERVER-6-FEVR', 'S3-VERIFIER-REPORT', 'S3-RESERVER-9-JANV', 'S6-MOCK2', 'S6-DECISION']);

const genDI = (week: string, slug: string, date: LocalDate, minutes: number, timed: Timed): PlanItem => ({
  id: `${week}-GEN-DI${slug}`,
  week,
  kind: 'generated',
  label: '10 questions Data Insights générées (TA / GI / MSR)',
  section: 'DI',
  gen: { types: GEN_DI_TYPES, count: 10 },
  minutes,
  date,
  protected: true,
  timed,
  note: 'Questions générées par le code (1 ensemble Multi-Source Reasoning + 7 Table Analysis / Graphics Interpretation) : absentes des livres.',
});

/**
 * 30 questions générées par semaine : le vendredi (45 min, comme avant), plus le lundi et le mercredi (30 min).
 * Ces deux jours sur site n'ont aucune séance du plan : le reste du plan garde tout son temps.
 * Pas de vendredi en S12 : c'est la veille du test.
 */
function f13Generated(): PlanItem[] {
  const s6 = WEEKS.find((w) => w.id === 'S6')!;
  return [s6, ...F13_WEEKS].flatMap((w) => [
    genDI(w.id, '-LUN', w.start, 30, w.timed),
    genDI(w.id, '-MER', addDays(w.start, 2), 30, w.timed),
    // Le vendredi de S6 est déjà dans les éléments communs.
    ...(w.id === 'S6' || w.id === 'S12' ? [] : [genDI(w.id, '', addDays(w.start, 4), 45, w.timed)]),
  ]);
}

const F13_ITEMS: PlanItem[] = [
  {
    id: 'S6-RESERVER-13-FEVR',
    week: 'S6',
    kind: 'milestone',
    label: 'Réserver (ou déplacer) le test au 13 févr.',
    date: '2026-12-28',
    remind: 'until-done',
    protected: true,
    timed: 'none',
    note: 'Vérifie sur mba.com les places disponibles et, si un test est déjà réservé, les frais de report.',
  },
  mock('S7', 2, '2027-01-09'),
  {
    id: 'S7-ANALYSE-MOCK2',
    week: 'S7',
    kind: 'analysis',
    label: 'Analyse du mock 2',
    minutes: 120,
    date: '2027-01-10',
    protected: true,
    timed: 'none',
  },
  range('S8', 'vr', 'CR', 188, 235, 'blocks'),
  range('S8', 'vr', 'RC', 48, 109, 'blocks'),
  range('S8', 'qr', 'PS', 83, 151, 'blocks', 'odd'),
  range('S9', 'og', 'DS', 365, 407, 'strict'),
  range('S9', 'og', 'TPA', 444, 455, 'strict'),
  range('S9', 'og', 'CR', 738, 770, 'strict'),
  mock('S9', 3, '2027-01-23'),
  range('S10', 'og', 'PS', 177, 271, 'strict'),
  mock('S10', 4, '2027-01-30'),
  range('S11', 'og', 'CR', 771, 801, 'strict'),
  range('S11', 'og', 'RC', 560, 619, 'strict'),
  mock('S11', 5, '2027-02-06'),
  {
    id: 'S12-HARD-REVIEWS',
    week: 'S12',
    kind: 'filter',
    label: 'Hard Reviews de la section la plus faible (≤ 35)',
    filter: { books: ['qr', 'vr'], diff: 'H', dynamic: 'weakest-section-hard-reviews', count: 35 },
    protected: false,
    timed: 'strict',
    note: 'QRv 152–207, VRv 236–290 ou VRv 110–143 selon la section la plus faible.',
  },
  { id: 'S12-TEST', week: 'S12', kind: 'test', label: 'Test GMAT', date: F13_TEST_DATE, protected: true, timed: 'strict' },
  ...f13Generated(),
];

/** Semaines d'un scénario. Tant que rien n'est décidé, on affiche B (le plus long) par défaut. */
export function weeksFor(scenario: Scenario): WeekDef[] {
  const common = WEEKS.filter((w) => w.scenario === 'common');
  const b = WEEKS.filter((w) => w.scenario === 'B');
  const a = WEEKS.filter((w) => w.scenario === 'A');
  switch (scenario) {
    case 'A':
      return [...common, ...a];
    case 'A-retest':
      // Après un test le 9 janv. : S8-B à S11-B pour un retest le 6 févr.
      return [...common, ...a, ...b.filter((w) => w.id !== 'S7-B')];
    case 'F13':
      return [...common.map((w) => (w.id === 'S6' ? { ...w, hours: 11.5, content: 'Medium, chrono par blocs de 10' } : w)), ...F13_WEEKS];
    case 'B':
    case 'undecided':
      return [...common, ...b];
  }
}

export function itemsFor(scenario: Scenario): PlanItem[] {
  const ids = new Set(weeksFor(scenario).map((w) => w.id));
  const items = ITEMS.filter((i) => ids.has(i.week));
  return scenario === 'F13' ? [...items.filter((i) => !F13_DROPPED.has(i.id)), ...F13_ITEMS] : items;
}

export const SCENARIO_LABEL: Record<Scenario, string> = {
  undecided: 'non décidé — plan B affiché par défaut',
  A: 'A — test le 9 janv.',
  B: 'B — test le 6 févr.',
  'A-retest': 'A puis retest le 6 févr.',
  F13: 'test le 13 févr.',
};
