// Mode Apprentissage des erreurs (V2.2a). Module pur (sans DOM), testé dans tests/learning.test.ts.
// Décisions du 3/12 :
//  - « Mes erreurs types » : couples famille × cause (la famille d'abord, la notion d'index en détail),
//    sur 14 jours et depuis le début, avec la tendance (14 derniers jours vs 14 précédents) ;
//  - les erreurs de l'entraîneur forment un bloc séparé « Calcul mental », classé par taux d'erreur
//    par module (au moins 10 réponses), pour ne pas écraser le top 5 des questions ;
//  - « Mes règles » : répétition espacée en 5 boîtes (1, 3, 7, 14, 30 jours, réglables) ;
//  - questions douteuses exclues partout.

import { TYPES, type QType, type Section } from './books.ts';
import { addDays, compareLocal, type LocalDate } from './dates.ts';
import type { DrillRecord } from './drills.ts';
import type { Attempt } from './session.ts';
import { TRAPS, type Cause, type LogEntry, type Trap } from './log.ts';
import { DRILL_LABEL, DRILL_MODULES, type DrillModule } from '../gen/drill.ts';

// ---------------------------------------------------------------------------
// Familles
// ---------------------------------------------------------------------------

/** Libellés des familles courtes de l'index (les familles Verbal et TPA sont déjà en toutes lettres). */
const FAMILY_LABEL: Record<string, string> = {
  alg: 'Algèbre',
  app: 'Problèmes appliqués',
  nb: 'Propriétés des nombres',
  pct: 'Pourcentages',
  stat: 'Statistiques et probabilités',
  graph: 'Graphiques',
  logic: 'Logique',
};

export function familyLabel(family: string, type?: QType): string {
  if (!family && type) return TYPES[type].label;
  if (family in TYPES) return `${TYPES[family as QType].label} (généré)`;
  return FAMILY_LABEL[family] ?? family;
}

/** Familles calculables → modules de l'entraîneur pour « Refaire » (variantes générées). */
export const VARIANT_MODULES: Record<string, DrillModule[]> = {
  alg: ['alg', 'exp'],
  app: ['rate'],
  nb: ['num', 'calc'],
  pct: ['pct', 'frac'],
  stat: ['stat', 'comb'],
};

// ---------------------------------------------------------------------------
// Mes erreurs types
// ---------------------------------------------------------------------------

export type Trend = 'up' | 'down' | 'flat' | 'new';
export const TREND_LABEL: Record<Trend, string> = { up: '↗ en hausse', down: '↘ en baisse', flat: '→ stable', new: '• nouvelle' };

export interface ErrorType {
  family: string;
  cause: Cause;
  label: string;
  /** 14 derniers jours (aujourd'hui compris). */
  recent: number;
  /** 14 jours précédents. */
  previous: number;
  total: number;
  trend: Trend;
  /** Notions d'index (détail), triées. */
  notions: Array<{ notion: string; count: number }>;
}

export function trendOf(recent: number, previous: number): Trend {
  if (previous === 0) return recent > 0 ? 'new' : 'flat';
  return recent > previous ? 'up' : recent < previous ? 'down' : 'flat';
}

/** Lignes prises en compte : hors douteuses, hors lignes de l'entraîneur (bloc « Calcul mental » à part). */
export const countable = (e: LogEntry) => !e.doubtful && e.book !== 'Entraîneur';

export interface ErrorTypes {
  recent: ErrorType[];
  allTime: ErrorType[];
  /** Lignes sans cause saisie (à compléter), sur 14 jours et depuis le début. */
  noCause: { recent: number; total: number };
  traps: Array<{ trap: Trap; label: string; recent: number; total: number }>;
}

export function errorTypes(entries: LogEntry[], today: LocalDate, top = 5): ErrorTypes {
  const from = addDays(today, -13);
  const prevFrom = addDays(today, -27);
  const inRecent = (d: LocalDate) => compareLocal(d, from) >= 0 && compareLocal(d, today) <= 0;
  const inPrev = (d: LocalDate) => compareLocal(d, prevFrom) >= 0 && compareLocal(d, from) < 0;
  const kept = entries.filter(countable);
  const map = new Map<string, ErrorType & { notionMap: Map<string, number> }>();
  let noCauseRecent = 0;
  let noCauseTotal = 0;
  for (const e of kept) {
    if (!e.cause) {
      noCauseTotal++;
      if (inRecent(e.date)) noCauseRecent++;
      continue;
    }
    const family = e.family || e.type;
    const key = `${family}|${e.cause}`;
    let t = map.get(key);
    if (!t) {
      t = { family, cause: e.cause, label: `${familyLabel(family, e.type)} × ${e.cause}`, recent: 0, previous: 0, total: 0, trend: 'flat', notions: [], notionMap: new Map() };
      map.set(key, t);
    }
    t.total++;
    if (inRecent(e.date)) t.recent++;
    if (inPrev(e.date)) t.previous++;
    if (e.notion) t.notionMap.set(e.notion, (t.notionMap.get(e.notion) ?? 0) + 1);
  }
  const all = [...map.values()].map(({ notionMap, ...t }) => ({
    ...t,
    trend: trendOf(t.recent, t.previous),
    notions: [...notionMap.entries()].map(([notion, count]) => ({ notion, count })).sort((a, b) => b.count - a.count || a.notion.localeCompare(b.notion)),
  }));
  const recent = all.filter((t) => t.recent > 0).sort((a, b) => b.recent - a.recent || b.total - a.total || a.label.localeCompare(b.label)).slice(0, top);
  const allTime = [...all].sort((a, b) => b.total - a.total || b.recent - a.recent || a.label.localeCompare(b.label)).slice(0, top);
  const trapMap = new Map<Trap, { recent: number; total: number }>();
  for (const e of kept) {
    if (!e.trap) continue;
    const t = trapMap.get(e.trap) ?? { recent: 0, total: 0 };
    t.total++;
    if (inRecent(e.date)) t.recent++;
    trapMap.set(e.trap, t);
  }
  const traps = [...trapMap.entries()]
    .map(([trap, c]) => ({ trap, label: TRAPS[trap], ...c }))
    .sort((a, b) => b.recent - a.recent || b.total - a.total);
  return { recent, allTime, noCause: { recent: noCauseRecent, total: noCauseTotal }, traps };
}

// ---------------------------------------------------------------------------
// Bloc « Calcul mental » (entraîneur)
// ---------------------------------------------------------------------------

export const MIN_DRILL_ANSWERS = 10;

export interface CalcRow {
  module: DrillModule;
  label: string;
  recentN: number;
  /** Taux d'erreur sur 14 jours (null : moins de 10 réponses). */
  recentRate: number | null;
  previousRate: number | null;
  total: number;
  totalRate: number | null;
  trend: Trend | null;
}

export function calcBlock(drills: DrillRecord[], excluded: Set<string>, today: LocalDate): CalcRow[] {
  const from = addDays(today, -13);
  const prevFrom = addDays(today, -27);
  const kept = drills.filter((r) => !excluded.has(r.id));
  const rate = (list: DrillRecord[]) => (list.length >= MIN_DRILL_ANSWERS ? list.filter((r) => !r.correct).length / list.length : null);
  const rows = DRILL_MODULES.map((m): CalcRow => {
    const mine = kept.filter((r) => r.module === m);
    const rec = mine.filter((r) => compareLocal(r.localDate, from) >= 0 && compareLocal(r.localDate, today) <= 0);
    const prev = mine.filter((r) => compareLocal(r.localDate, prevFrom) >= 0 && compareLocal(r.localDate, from) < 0);
    const recentRate = rate(rec);
    const previousRate = rate(prev);
    return {
      module: m,
      label: DRILL_LABEL[m],
      recentN: rec.length,
      recentRate,
      previousRate,
      total: mine.length,
      totalRate: rate(mine),
      trend: recentRate === null || previousRate === null ? null : recentRate > previousRate ? 'up' : recentRate < previousRate ? 'down' : 'flat',
    };
  });
  // Classés par taux d'erreur (14 jours, sinon depuis le début) ; données insuffisantes à la fin.
  const key = (r: CalcRow) => r.recentRate ?? r.totalRate;
  return rows.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka === null && kb === null) return b.total - a.total;
    if (ka === null) return 1;
    if (kb === null) return -1;
    return kb - ka || b.total - a.total;
  });
}

// ---------------------------------------------------------------------------
// Mes règles : cartes en répétition espacée (boîtes de Leitner)
// ---------------------------------------------------------------------------

export interface Card {
  /** « card-<id de la ligne> » */
  id: string;
  entryId: string;
  /** Boîte 1 à 5. */
  box: number;
  due: LocalDate;
  reviews: number;
  lapses: number;
  lastAt: string | null;
  updatedAt: string;
  /** Paquet « Fiches » : jour de la 1re révision (limite de nouvelles fiches par jour). */
  introducedOn?: LocalDate;
}

export const cardId =(entryId: string) => `card-${entryId}`;

/** Une ligne donne une carte si la règle est écrite (et la question n'est pas douteuse). */
export const hasRule = (e: LogEntry) => !e.doubtful && e.rule.trim().length > 0;

/** Carte d'une ligne (nouvelle : boîte 1, due aujourd'hui). */
export function cardOf(e: LogEntry, cards: Map<string, Card>, today: LocalDate): Card {
  return cards.get(cardId(e.id)) ?? { id: cardId(e.id), entryId: e.id, box: 1, due: today, reviews: 0, lapses: 0, lastAt: null, updatedAt: '' };
}

/** « Je savais » : boîte suivante ; « À revoir » : boîte 1. Échéance = aujourd'hui + intervalle de la boîte. */
export function reviewCard(c: Card, knew: boolean, today: LocalDate, intervals: number[], now: Date = new Date()): Card {
  const box = knew ? Math.min(intervals.length, c.box + 1) : 1;
  return {
    ...c,
    box,
    due: addDays(today, intervals[box - 1] ?? 1),
    reviews: c.reviews + 1,
    lapses: c.lapses + (knew ? 0 : 1),
    lastAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export interface RuleCard {
  card: Card;
  entry: LogEntry;
}

/** Toutes les cartes (une par ligne avec règle), les dues d'abord (de la plus ancienne échéance). */
export function ruleCards(entries: LogEntry[], cards: Card[], today: LocalDate): { due: RuleCard[]; later: RuleCard[] } {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const all = entries.filter(hasRule).map((e) => ({ entry: e, card: cardOf(e, byId, today) }));
  const due = all
    .filter((x) => compareLocal(x.card.due, today) <= 0)
    .sort((a, b) => compareLocal(a.card.due, b.card.due) || a.card.box - b.card.box || b.entry.date.localeCompare(a.entry.date));
  const later = all.filter((x) => compareLocal(x.card.due, today) > 0).sort((a, b) => compareLocal(a.card.due, b.card.due));
  return { due, later };
}

/**
 * « Tes 3 règles » avant une séance : règles du type travaillé ; d'abord les cartes dues, puis la famille
 * la plus faible (erreurs des 14 derniers jours), puis les plus récentes.
 */
export function pickRules(entries: LogEntry[], cards: Card[], types: QType[], today: LocalDate, n = 3): RuleCard[] {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const weak = new Map<string, number>();
  for (const t of errorTypes(entries, today, 999).recent) weak.set(t.family, (weak.get(t.family) ?? 0) + t.recent);
  return entries
    .filter((e) => hasRule(e) && types.includes(e.type))
    .map((e) => ({ entry: e, card: cardOf(e, byId, today) }))
    .sort((a, b) => {
      const da = compareLocal(a.card.due, today) <= 0 ? 0 : 1;
      const dbb = compareLocal(b.card.due, today) <= 0 ? 0 : 1;
      return (
        da - dbb ||
        (weak.get(b.entry.family || b.entry.type) ?? 0) - (weak.get(a.entry.family || a.entry.type) ?? 0) ||
        b.entry.date.localeCompare(a.entry.date) ||
        a.entry.id.localeCompare(b.entry.id)
      );
    })
    .slice(0, n);
}

// ---------------------------------------------------------------------------
// Revue de la semaine (le dimanche)
// ---------------------------------------------------------------------------

export interface WeeklyReview {
  from: LocalDate;
  to: LocalDate;
  total: number;
  sections: Section[];
  causes: Array<Cause | 'Sans cause'>;
  /** Nombre d'erreurs par section × cause. */
  matrix: Record<string, Record<string, number>>;
  byType: Array<{ type: QType; label: string; count: number }>;
  byBook: Array<{ book: string; count: number }>;
  calc: Array<{ module: DrillModule; label: string; n: number; errors: number }>;
  top: ErrorType[];
}

export function weeklyReview(entries: LogEntry[], drills: DrillRecord[], excluded: Set<string>, today: LocalDate): WeeklyReview {
  const from = addDays(today, -6);
  const inWeek = (d: LocalDate) => compareLocal(d, from) >= 0 && compareLocal(d, today) <= 0;
  const week = entries.filter((e) => countable(e) && inWeek(e.date));
  const sections: Section[] = ['Quant', 'Verbal', 'DI'];
  const causes: Array<Cause | 'Sans cause'> = ['Concept', 'Lecture', 'Piège', 'Temps', 'Sans cause'];
  const matrix: Record<string, Record<string, number>> = {};
  for (const s of sections) matrix[s] = Object.fromEntries(causes.map((c) => [c, 0]));
  const types = new Map<QType, number>();
  const books = new Map<string, number>();
  for (const e of week) {
    matrix[e.section]![e.cause ?? 'Sans cause']!++;
    types.set(e.type, (types.get(e.type) ?? 0) + 1);
    books.set(e.book, (books.get(e.book) ?? 0) + 1);
  }
  const wd = drills.filter((r) => !excluded.has(r.id) && inWeek(r.localDate));
  const calc = DRILL_MODULES.map((m) => {
    const r = wd.filter((x) => x.module === m);
    return { module: m, label: DRILL_LABEL[m], n: r.length, errors: r.filter((x) => !x.correct).length };
  })
    .filter((x) => x.n > 0)
    .sort((a, b) => b.errors / b.n - a.errors / a.n);
  return {
    from,
    to: today,
    total: week.length,
    sections,
    causes,
    matrix,
    byType: [...types.entries()].map(([type, count]) => ({ type, label: TYPES[type].label, count })).sort((a, b) => b.count - a.count),
    byBook: [...books.entries()].map(([book, count]) => ({ book, count })).sort((a, b) => b.count - a.count),
    calc,
    top: errorTypes(entries.filter((e) => inWeek(e.date)), today, 3).recent,
  };
}

/** Résumé texte à coller dans Claude (aucun énoncé : seulement mes erreurs et mes règles). */
export function weeklyText(w: WeeklyReview, rules: LogEntry[]): string {
  const lines: string[] = [`Revue GMAT de la semaine du ${w.from} au ${w.to} — ${w.total} erreur${w.total > 1 ? 's' : ''} au carnet.`, ''];
  lines.push('Section × cause :');
  for (const s of w.sections) lines.push(`- ${s} : ${w.causes.map((c) => `${c} ${w.matrix[s]![c]}`).join(', ')}`);
  lines.push('', `Par type : ${w.byType.map((t) => `${t.label} ${t.count}`).join(', ') || '—'}`);
  lines.push(`Par livre : ${w.byBook.map((b) => `${b.book} ${b.count}`).join(', ') || '—'}`);
  lines.push(`Erreurs types de la semaine : ${w.top.map((t) => `${t.label} (${t.recent})`).join(' ; ') || '—'}`);
  if (w.calc.length) lines.push(`Calcul mental (entraîneur) : ${w.calc.map((c) => `${c.label} ${c.errors}/${c.n} erreurs`).join(', ')}`);
  const recentRules = rules.filter((e) => compareLocal(e.date, w.from) >= 0 && hasRule(e)).slice(0, 10);
  if (recentRules.length) {
    lines.push('', 'Règles écrites cette semaine :');
    for (const e of recentRules) lines.push(`- ${familyLabel(e.family, e.type)} : ${e.broke ? `${e.broke} → ` : ''}${e.rule}`);
  }
  lines.push('', 'Aide-moi à repérer ce qui se répète et à prioriser la semaine prochaine.');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Diagnostic IA d'une erreur
// ---------------------------------------------------------------------------

export function diagnosticText(e: LogEntry, info: { label: string; myAnswer: string; expected: string; question?: string }): string {
  const statement = info.question
    ? ['Énoncé (question générée par le code, sans contenu officiel) :', info.question]
    : ['Énoncé (je le colle moi-même) :', ''];
  return [
    `Diagnostic d'une erreur GMAT (${info.label}).`,
    `Section : ${e.section} · Type : ${TYPES[e.type].label} · Notion : ${e.notion || familyLabel(e.family, e.type)}`,
    `Résultat : ${e.result}${e.cause ? ` · Cause : ${e.cause}` : ''}${e.trap ? ` · Piège : ${TRAPS[e.trap]}${e.trapOther ? ` (${e.trapOther})` : ''}` : ''}`,
    `Ma réponse : ${info.myAnswer || '—'} · Bonne réponse : ${info.expected || '—'} · Temps : ${e.minutes} min`,
    `Mon raisonnement / ce qui a cassé : ${e.broke || '—'}`,
    `Ma règle pour la suite : ${e.rule || '—'}`,
    '',
    ...statement,
    '',
    'Explique-moi où mon raisonnement a dérapé, la règle à retenir, et un piège voisin à surveiller.',
  ].join('\n');
}

export const isSunday = (weekday: number) => weekday === 7;

// ---------------------------------------------------------------------------
// « Refaire » : questions officielles ratées
// ---------------------------------------------------------------------------

/** Taille de la séance proposée en premier quand la liste est longue. */
export const REDO_BATCH = 10;

/**
 * Questions officielles dont la dernière tentative est fausse ou devinée (hors générées et douteuses), de la
 * plus ancienne à la plus récente. Les erreurs du jour sont à part : les refaire tout de suite teste la
 * mémoire, pas la méthode. Même jour : ordre du livre, pour garder ensemble les questions d'un passage RC.
 */
export function redoList(attempts: Attempt[], excluded: Set<string>, today: LocalDate): { older: Attempt[]; todays: Attempt[] } {
  const last = new Map<string, Attempt>();
  for (const a of attempts) {
    if (a.source === 'generated' || a.questionId.startsWith('gen:') || excluded.has(a.id)) continue;
    const p = last.get(a.questionId);
    if (!p || a.at > p.at) last.set(a.questionId, a);
  }
  const failed = [...last.values()]
    .filter((a) => !a.correct || a.guessed)
    .sort((a, b) => compareLocal(a.localDate, b.localDate) || a.ref.localeCompare(b.ref, 'fr', { numeric: true }));
  return { older: failed.filter((a) => compareLocal(a.localDate, today) < 0), todays: failed.filter((a) => compareLocal(a.localDate, today) >= 0) };
}
