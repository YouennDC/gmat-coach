// Carnet d'erreurs : création automatique, révisions J+3 / J+10, relance du cycle.
// Module pur : testé dans tests/log.test.ts. Règles validées le 30/11 :
//  - une ligne pour chaque tentative fausse, devinée ou au-delà de 180 s ;
//  - J+3 = date de la tentative + 3 j ; J+10 = max(tentative + 10 j, J+3 fait + 7 j) ;
//  - une révision refaite qui donne encore une ligne (faux, deviné, > 180 s) relance le cycle
//    depuis ce jour (nouvelle ligne) ; juste → l'étape est cochée ;
//  - les retards ne sont jamais supprimés, triés du plus ancien au plus récent.

import { BOOKS, TYPES, refLabel, type BookId, type QType, type Section } from './books.ts';
import { addDays, compareLocal, daysBetween, type LocalDate } from './dates.ts';
import { parseRef } from './schedule.ts';
import { needsLogEntry, type Attempt } from './session.ts';
import type { Settings } from './settings.ts';

export type Result = 'Faux' | 'Juste au hasard' | 'Juste mais lent';
export type Cause = 'Concept' | 'Lecture' | 'Piège' | 'Temps';
export const CAUSES: Cause[] = ['Concept', 'Lecture', 'Piège', 'Temps'];

export const TRAPS = {
  'neg-zero-nonint': 'Variable négative, nulle ou non entière',
  'pct-of-vs-change': '« Pourcentage de » vs « variation en % »',
  'ds-reuse-1': 'DS : réutiliser (1) en testant (2)',
  'tpa-same-answer': 'TPA : les deux colonnes peuvent avoir la même réponse',
  'gi-axes': 'GI : axes, échelle, unités',
  'cr-conclusion': 'CR : conclusion mal identifiée',
  'rc-extreme': 'RC : réponse extrême ou hors texte',
  other: 'Autre',
} as const;
export type Trap = keyof typeof TRAPS;

export interface LogEntry {
  /** « log-<id de la tentative> » : stable, donc pas de doublon au re-calcul ni à la fusion. */
  id: string;
  attemptId: string;
  questionId: string;
  ref: string;
  /** Questions générées (V2) : même carnet, comptées à part. */
  source: 'official' | 'generated';
  date: LocalDate;
  book: string;
  n: number;
  section: Section;
  type: QType;
  notion: string;
  family: string;
  result: Result;
  cause: Cause | null;
  trap: Trap | null;
  trapOther: string;
  minutes: number;
  broke: string;
  rule: string;
  j3DoneAt: LocalDate | null;
  j10DoneAt: LocalDate | null;
  /** Comment l'étape a été cochée : à la main ou par une révision refaite juste. */
  j3By?: 'manual' | 'redo';
  j10By?: 'manual' | 'redo';
  /** Révision refaite et encore ratée : cycle relancé par une nouvelle ligne. */
  supersededBy?: string;
  supersededOn?: LocalDate;
  /** Question générée marquée « douteuse » (V2.1e) : ligne gardée, hors « À revoir ». */
  doubtful?: boolean;
  updatedAt: string;
}

export interface QuestionInfo {
  notion: string;
  family: string;
}

export function resultOf(a: Pick<Attempt, 'correct' | 'guessed'>): Result {
  if (!a.correct) return 'Faux';
  if (a.guessed) return 'Juste au hasard';
  return 'Juste mais lent';
}

export const entryId = (attemptId: string) => `log-${attemptId}`;

export function entryFromAttempt(a: Attempt, info: QuestionInfo | undefined, now: Date, source: LogEntry['source'] = 'official'): LogEntry {
  const generated = a.source === 'generated' || a.ref.startsWith('gen:');
  const { book, n } = generated ? { book: 'gen', n: 0 } : parseRef(a.ref);
  const result = resultOf(a);
  return {
    id: entryId(a.id),
    attemptId: a.id,
    questionId: a.questionId,
    ref: a.ref,
    // Question générée : même carnet, marquée, comptée à part (décision du 30/11).
    source: generated ? 'generated' : source,
    date: a.localDate,
    book: generated ? 'Générateur' : BOOKS[book as BookId]?.label ?? book,
    n,
    section: TYPES[a.type].section,
    type: a.type,
    notion: generated ? `${TYPES[a.type].label} généré, niveau ${a.level ?? '?'}` : info?.notion ?? '',
    family: generated ? a.type : info?.family ?? '',
    result,
    // Pré-rempli : une réponse juste mais lente vient probablement du temps (modifiable).
    cause: result === 'Juste mais lent' ? 'Temps' : null,
    trap: null,
    trapOther: '',
    minutes: Math.round(a.seconds / 6) / 10,
    broke: '',
    rule: '',
    j3DoneAt: null,
    j10DoneAt: null,
    updatedAt: now.toISOString(),
  };
}

/**
 * Erreur de l'entraîneur envoyée au carnet à la main (« Au carnet », décision du 3/12) : même forme que
 * les lignes importées du CSV de l'entraîneur (référence vide : révision cochée à la main, pas rejouée).
 */
export function entryFromDrill(
  d: { id: string; ref: string; localDate: LocalDate; seconds: number; given: string },
  info: { moduleLabel: string; sub: string; question: string; expected: string },
  now: Date,
): LogEntry {
  return {
    id: `log-${d.id}`,
    attemptId: d.id,
    questionId: d.ref,
    ref: '',
    source: 'generated',
    date: d.localDate,
    book: 'Entraîneur',
    n: 0,
    section: 'Quant',
    type: 'PS',
    notion: `${info.moduleLabel} — ${info.sub}`,
    family: 'calcul mental',
    result: 'Faux',
    cause: null,
    trap: null,
    trapOther: '',
    minutes: Math.round(d.seconds / 6) / 10,
    broke: `${info.question} → répondu ${d.given}, attendu ${info.expected}`,
    rule: '',
    j3DoneAt: null,
    j10DoneAt: null,
    updatedAt: now.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Révisions refaites : quelle question rejouer
// ---------------------------------------------------------------------------

/**
 * Question à rejouer pour réviser une ligne : la référence (livre ou question générée), ou, pour une erreur
 * de l'entraîneur envoyée « Au carnet », sa graine (`questionId` = « gen:drill:… »). null : rien à rejouer
 * (ligne de l'entraîneur importée du CSV, sans graine) → révision cochée à la main.
 */
export function reviewRef(e: Pick<LogEntry, 'ref' | 'questionId'>): string | null {
  if (e.ref) return e.ref;
  if (e.questionId.startsWith('gen:drill:')) return e.questionId;
  return null;
}

/** Séance de révisions : questions à rejouer dans l'ordre de « À revoir » (sans doublon) et lignes à cocher à la main. */
export function reviewPlan(due: Array<Pick<DueReview, 'entry'>>): { refs: string[]; manual: number } {
  const refs: string[] = [];
  let manual = 0;
  for (const d of due) {
    const r = reviewRef(d.entry);
    if (!r) manual++;
    else if (!refs.includes(r)) refs.push(r);
  }
  return { refs, manual };
}

/**
 * Réponse de révision à une question de l'entraîneur (rejouée depuis sa graine) : mêmes règles que pour une
 * question officielle. Juste (et due) → l'étape en attente est cochée ; fausse → nouvelle ligne au carnet et
 * cycle relancé depuis ce jour. Renvoie les lignes modifiées ou créées.
 */
export function applyDrillReview(
  entries: LogEntry[],
  record: { id: string; ref: string; localDate: LocalDate; seconds: number; given: string; correct: boolean },
  info: { moduleLabel: string; sub: string; question: string; expected: string },
  now: Date,
): LogEntry[] {
  const out: LogEntry[] = [];
  const fresh = record.correct ? null : entryFromDrill(record, info, now);
  for (const e of entries) {
    if (e.questionId !== record.ref || e.id === entryId(record.id)) continue;
    const p = pending(e);
    if (!p) continue;
    if (fresh) {
      out.push({ ...e, supersededBy: fresh.id, supersededOn: record.localDate, updatedAt: now.toISOString() });
      continue;
    }
    if (compareLocal(record.localDate, p.due) < 0) continue; // refaite trop tôt : ne compte pas
    out.push(
      p.step === 'J+3'
        ? { ...e, j3DoneAt: record.localDate, j3By: 'redo', updatedAt: now.toISOString() }
        : { ...e, j10DoneAt: record.localDate, j10By: 'redo', updatedAt: now.toISOString() },
    );
  }
  // Nouvelle ligne seulement si un cycle a été relancé (les erreurs de l'entraîneur ne vont pas d'elles-mêmes au carnet).
  if (fresh && out.length) out.push(fresh);
  return out;
}

// ---------------------------------------------------------------------------
// Échéances
// ---------------------------------------------------------------------------

export type Step = 'J+3' | 'J+10';

export const j3Due = (e: Pick<LogEntry, 'date'>): LocalDate => addDays(e.date, 3);

export function j10Due(e: Pick<LogEntry, 'date' | 'j3DoneAt'>): LocalDate | null {
  if (!e.j3DoneAt) return null;
  const a = addDays(e.date, 10);
  const b = addDays(e.j3DoneAt, 7);
  return compareLocal(a, b) >= 0 ? a : b;
}

/** Étape en attente et sa date, ou null si le cycle est terminé ou relancé ailleurs. */
export function pending(e: LogEntry): { step: Step; due: LocalDate } | null {
  if (e.supersededBy || e.doubtful) return null;
  if (!e.j3DoneAt) return { step: 'J+3', due: j3Due(e) };
  if (!e.j10DoneAt) return { step: 'J+10', due: j10Due(e)! };
  return null;
}

export interface DueReview {
  entry: LogEntry;
  step: Step;
  due: LocalDate;
  /** Jours de retard (0 = dû aujourd'hui). */
  late: number;
  minutes: number;
}

/** Temps d'une révision : refaire la question + revue (2 × la cible), 3 min au moins. */
export function reviewMinutes(type: QType, settings: Settings): number {
  return Math.max(3, Math.round((2 * settings.targetSec[type]) / 60));
}

/** Révisions dues à `today` (retards compris), de la plus ancienne à la plus récente. */
export function dueReviews(entries: LogEntry[], today: LocalDate, settings: Settings): DueReview[] {
  const out: DueReview[] = [];
  for (const e of entries) {
    const p = pending(e);
    if (!p || compareLocal(p.due, today) > 0) continue;
    out.push({ entry: e, step: p.step, due: p.due, late: daysBetween(p.due, today), minutes: reviewMinutes(e.type, settings) });
  }
  // Du plus ancien au plus récent ; à échéance égale, dans l'ordre du livre (ordre stable).
  return out.sort(
    (a, b) =>
      compareLocal(a.due, b.due) ||
      a.entry.date.localeCompare(b.entry.date) ||
      refOrder(a.entry.ref) - refOrder(b.entry.ref) ||
      a.entry.id.localeCompare(b.entry.id),
  );
}

const BOOK_RANK: Record<string, number> = { og: 0, qr: 1, vr: 2 };
function refOrder(ref: string): number {
  const { book, n } = parseRef(ref);
  return (BOOK_RANK[book] ?? 9) * 10_000 + n;
}

/**
 * Jours où des révisions sont dues : aujourd'hui s'il y en a (retards compris), puis chaque
 * échéance à venir. Sert à réserver 15 min les jours de télétravail.
 */
export function reviewDaysFrom(entries: LogEntry[], today: LocalDate): Set<LocalDate> {
  const days = new Set<LocalDate>();
  for (const e of entries) {
    const p = pending(e);
    if (!p) continue;
    days.add(compareLocal(p.due, today) <= 0 ? today : p.due);
  }
  return days;
}

/** Révisions à venir (pas encore dues). */
export function upcomingReviews(entries: LogEntry[], today: LocalDate): Array<{ entry: LogEntry; step: Step; due: LocalDate }> {
  return entries
    .map((e) => ({ entry: e, p: pending(e) }))
    .filter((x) => x.p && compareLocal(x.p.due, today) > 0)
    .map((x) => ({ entry: x.entry, step: x.p!.step, due: x.p!.due }))
    .sort((a, b) => compareLocal(a.due, b.due));
}

/** Ce qui tient dans le temps du jour (dans l'ordre, du plus ancien au plus récent) et ce qui est reporté. */
export function fitReviews(due: DueReview[], budgetMin: number): { fit: DueReview[]; carried: DueReview[]; fitMinutes: number } {
  const fit: DueReview[] = [];
  const carried: DueReview[] = [];
  let used = 0;
  for (const d of due) {
    if (carried.length === 0 && used + d.minutes <= budgetMin) {
      fit.push(d);
      used += d.minutes;
    } else {
      carried.push(d);
    }
  }
  return { fit, carried, fitMinutes: used };
}

// ---------------------------------------------------------------------------
// Synchronisation avec les tentatives (idempotente)
// ---------------------------------------------------------------------------

/**
 * Crée les lignes manquantes et applique les révisions refaites, dans l'ordre chronologique.
 * Ne renvoie que ce qui change. Ne supprime jamais rien, ne décoche jamais une étape.
 */
export function syncLog(
  entries: LogEntry[],
  attempts: Attempt[],
  info: (ref: string) => QuestionInfo | undefined,
  settings: Settings,
  now: Date = new Date(),
): LogEntry[] {
  const byId = new Map(entries.map((e) => [e.id, { ...e }]));
  const changed = new Set<string>();
  // Tentatives importées de l'atelier : avancement du plan seulement, jamais de carnet (décision du 30/11).
  const sorted = attempts
    .filter((a) => a.source !== 'atelier')
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const attemptAt = new Map(sorted.map((a) => [a.id, a.at]));

  // 1. Une ligne par tentative fausse, devinée ou > 180 s.
  for (const a of sorted) {
    if (!needsLogEntry(a, settings)) continue;
    const id = entryId(a.id);
    if (byId.has(id)) continue;
    byId.set(id, entryFromAttempt(a, info(a.ref), now));
    changed.add(id);
  }

  // 2. Révisions refaites : chaque tentative postérieure sur la même question.
  const byQuestion = new Map<string, Attempt[]>();
  for (const a of sorted) byQuestion.set(a.questionId, [...(byQuestion.get(a.questionId) ?? []), a]);
  for (const e of byId.values()) {
    const t0 = attemptAt.get(e.attemptId) ?? `${e.date}T00:00:00`;
    for (const l of byQuestion.get(e.questionId) ?? []) {
      if (l.at <= t0 || l.id === e.attemptId) continue;
      const p = pending(e);
      if (!p) break;
      if (needsLogEntry(l, settings)) {
        // Encore ratée : nouvelle ligne (créée à l'étape 1), cycle relancé depuis ce jour.
        e.supersededBy = entryId(l.id);
        e.supersededOn = l.localDate;
        e.updatedAt = now.toISOString();
        changed.add(e.id);
        break;
      }
      if (compareLocal(l.localDate, p.due) < 0) continue; // refaite trop tôt : ne compte pas
      if (p.step === 'J+3') {
        e.j3DoneAt = l.localDate;
        e.j3By = 'redo';
      } else {
        e.j10DoneAt = l.localDate;
        e.j10By = 'redo';
      }
      e.updatedAt = now.toISOString();
      changed.add(e.id);
    }
  }
  return [...changed].map((id) => byId.get(id)!);
}

/** Cocher à la main l'étape en attente (révision faite sur papier). */
export function tickStep(e: LogEntry, today: LocalDate, now: Date = new Date()): LogEntry {
  const p = pending(e);
  if (!p) return e;
  return p.step === 'J+3'
    ? { ...e, j3DoneAt: today, j3By: 'manual', updatedAt: now.toISOString() }
    : { ...e, j10DoneAt: today, j10By: 'manual', updatedAt: now.toISOString() };
}

/** Libellé d'une ligne : la référence, ou « Entraîneur · notion » pour une ligne sans référence. */
export const entryLabel = (e: Pick<LogEntry, 'ref' | 'book' | 'notion'>): string => (e.ref ? refLabel(e.ref) : `${e.book} · ${e.notion}`);

/** « Correction / règle » attendue pour les causes Concept et Piège. */
export const missingRule = (e: Pick<LogEntry, 'cause' | 'rule'>): boolean =>
  (e.cause === 'Concept' || e.cause === 'Piège') && !e.rule.trim();

export function stepLabel(e: LogEntry): string {
  if (e.doubtful) return 'question douteuse (hors révisions)';
  if (e.supersededBy) return `relancée le ${e.supersededOn}`;
  const p = pending(e);
  if (!p) return 'cycle terminé';
  return `${p.step} le ${p.due}`;
}
