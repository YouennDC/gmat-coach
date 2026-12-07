// Mode Minute (V2.2b) : micro-séances sur téléphone. Module pur (sans DOM), testé.
// Décisions du 3/12 :
//  - ordre de choix, réévalué après chaque élément : une carte « Mes règles » due ; sinon calcul mental
//    sur le module le plus faible (au moins 5 réponses récentes, sinon rotation), jusqu'à 3 de suite ;
//    puis 1 question générée (TA ou GI en alternance) ; puis on recommence ;
//  - reprise instantanée, sortie à tout moment sans perte ni écran de fin ;
//  - compteur « minutes grappillées » séparé des heures du plan ; rien ne change au plan ni à la 70/50
//    (les questions générées du mode Minute ne font pas partie d'une séance : pas de règle 70/50).

import { addDays, compareLocal, isoWeekday, type LocalDate } from './dates.ts';
import type { DrillRecord } from './drills.ts';
import type { DrillModule } from '../gen/drill.ts';
import { reviewRef } from './log.ts';

/**
 * card : carte « Mes règles » ; fiche : carte « Fiches » (5a) ; review : révision J+3 / J+10 due d'une erreur de
 * l'entraîneur ou d'une question générée (décision du 7/12 : jamais les questions officielles, qui demandent le PDF).
 */
export type MinuteKind = 'card' | 'fiche' | 'review' | 'drill' | 'gen';
/** Entrées directes (raccourcis d'icône) : #/minute/calc, #/minute/regles, #/minute/ta. */
export type MinuteFocus = 'calc' | 'regles' | 'ta' | null;

export const MINUTE_TARGET_SEC = 120;
export const DRILLS_IN_A_ROW = 3;
export const MIN_RECENT_ANSWERS = 5;

/** Temps passé sur un élément du mode Minute (ajout seul, fusion par union). */
export interface MinuteRecord {
  id: string;
  at: string;
  localDate: LocalDate;
  kind: MinuteKind;
  seconds: number;
  ref: string;
}

/** État de reprise, propre à l'appareil (élément en cours, enchaînement). */
export interface MinuteState {
  key: 'minute';
  current: { kind: MinuteKind; ref: string; elapsed: number } | null;
  drillsInARow: number;
  nextGen: 'TA' | 'GI';
  rotation: number;
}

export const emptyMinuteState = (): MinuteState => ({ key: 'minute', current: null, drillsInARow: 0, nextGen: 'TA', rotation: 0 });

/**
 * Prochain type d'élément (décision du 7/12) : cartes « Mes règles » dues → cartes « Fiches » dues →
 * révisions dues jouables (entraîneur, générées) → calcul mental (3 de suite) → 1 question générée.
 */
export function nextKind(s: MinuteState, dueCards: number, focus: MinuteFocus, dueFiches = 0, dueReviews = 0): MinuteKind {
  if (focus === 'calc') return 'drill';
  if (focus === 'ta') return 'gen';
  if (dueCards > 0) return 'card';
  if (dueFiches > 0) return 'fiche';
  if (focus === 'regles') return 'drill'; // plus de carte due : on passe au calcul
  if (dueReviews > 0) return 'review';
  return s.drillsInARow < DRILLS_IN_A_ROW ? 'drill' : 'gen';
}

/** Enchaînement après un élément terminé. */
export function afterItem(s: MinuteState, kind: MinuteKind): MinuteState {
  if (kind === 'drill') return { ...s, current: null, drillsInARow: s.drillsInARow + 1 };
  if (kind === 'gen') return { ...s, current: null, drillsInARow: 0, nextGen: s.nextGen === 'TA' ? 'GI' : 'TA' };
  return { ...s, current: null };
}

/** Révisions dues jouables dans le mode Minute : erreurs de l'entraîneur et questions générées (pas les officielles). */
export function minuteReviews<T extends { entry: { ref: string; questionId: string } }>(due: T[]): Array<T & { ref: string }> {
  const out: Array<T & { ref: string }> = [];
  const seen = new Set<string>();
  for (const d of due) {
    const ref = reviewRef(d.entry);
    if (!ref?.startsWith('gen:') || seen.has(ref)) continue;
    seen.add(ref);
    out.push({ ...d, ref });
  }
  return out;
}

/**
 * Module le plus faible : taux d'erreur sur les 14 derniers jours, parmi les modules cochés qui ont au moins
 * 5 réponses récentes ; sinon rotation dans les modules cochés.
 */
export function weakestModule(
  drills: DrillRecord[],
  excluded: Set<string>,
  today: LocalDate,
  selected: DrillModule[],
  rotation: number,
): { module: DrillModule; why: 'weak' | 'rotation'; rate: number | null } {
  const from = addDays(today, -13);
  let best: { module: DrillModule; rate: number; n: number } | null = null;
  for (const m of selected) {
    const r = drills.filter((x) => x.module === m && !excluded.has(x.id) && compareLocal(x.localDate, from) >= 0 && compareLocal(x.localDate, today) <= 0);
    if (r.length < MIN_RECENT_ANSWERS) continue;
    const rate = r.filter((x) => !x.correct).length / r.length;
    if (!best || rate > best.rate || (rate === best.rate && r.length < best.n)) best = { module: m, rate, n: r.length };
  }
  if (best) return { module: best.module, why: 'weak', rate: best.rate };
  return { module: selected[rotation % selected.length]!, why: 'rotation', rate: null };
}

/** Minutes grappillées aujourd'hui et cette semaine (lundi → dimanche), en secondes. */
export function minuteTotals(records: MinuteRecord[], today: LocalDate): { today: number; week: number } {
  const monday = addDays(today, 1 - isoWeekday(today));
  let t = 0;
  let w = 0;
  for (const r of records) {
    if (r.localDate === today) t += r.seconds;
    if (compareLocal(r.localDate, monday) >= 0 && compareLocal(r.localDate, today) <= 0) w += r.seconds;
  }
  return { today: t, week: w };
}

/** « 3 min 20 » */
export function minutesLabel(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m} min${s ? ` ${String(s).padStart(2, '0')}` : ''}` : `${s} s`;
}
