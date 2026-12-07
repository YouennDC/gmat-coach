// Entraîneur (V2.1e) : moteur de séance et statistiques. Module pur (sans DOM), testé.
// Règles reprises de entraineur-gmat.html (décision du 3/12, question 1) :
//  - niveau +1 après 3 bonnes réponses d'affilée dans le temps cible ; −1 après une erreur ;
//    une bonne réponse lente ne change ni le niveau ni la série ;
//  - le module de chaque question est tiré avec un poids 1 + 2 × (1 − réussite) (les modules faibles reviennent plus) ;
//  - une erreur revient 4 à 8 questions plus tard (« reprise ») ;
//  - modes : Infini, Sprint 3 min (record), Série de 20.
// Les erreurs ne vont pas au carnet automatiquement (question 2) : bouton « Au carnet ».

import { DRILL_MODULES, type DrillModule } from '../gen/drill.ts';
import { addDays, type LocalDate } from './dates.ts';

/**
 * « minute » : réponse donnée dans le mode Minute (V2.2b), même règle de niveau.
 * « review » : erreur du carnet rejouée depuis sa graine en révision J+3 / J+10 (7/12) ; le niveau ne bouge pas.
 */
export type DrillMode = 'infinite' | 'sprint' | 'series' | 'minute' | 'review';
export const DRILL_MODE_LABEL: Record<DrillMode, string> = {
  infinite: 'Infini',
  sprint: 'Sprint 3 min',
  series: 'Série de 20',
  minute: 'Mode Minute',
  review: 'Révision J+3 / J+10',
};
export const SPRINT_MS = 180_000;
export const SERIES_LENGTH = 20;

/** Une réponse à l'entraîneur (ajout seul, fusion par union entre appareils). */
export interface DrillRecord {
  id: string;
  /** Identifiant de la question (« gen:drill:<module>:<version>:<niveau>:<graine> »). */
  ref: string;
  module: DrillModule;
  sub: string;
  level: number;
  at: string;
  localDate: LocalDate;
  /** Réponse tapée (texte brut) ; « (passé) » si passée. */
  given: string;
  correct: boolean;
  seconds: number;
  target: number;
  mode: DrillMode;
  runId: string;
  retry: boolean;
  /** Niveau du module avant / après cette réponse (pour annuler l'effet d'une question douteuse). */
  levelBefore: number;
  levelAfter: number;
}

export interface DrillProgress {
  levels: Record<DrillModule, number>;
  streaks: Record<DrillModule, number>;
}

export function defaultProgress(): DrillProgress {
  return {
    levels: Object.fromEntries(DRILL_MODULES.map((m) => [m, 1])) as Record<DrillModule, number>,
    streaks: Object.fromEntries(DRILL_MODULES.map((m) => [m, 0])) as Record<DrillModule, number>,
  };
}

/** Règle de niveau de l'original, après une réponse. */
export function applyAnswer(p: DrillProgress, module: DrillModule, correct: boolean, seconds: number, target: number): DrillProgress {
  const levels = { ...p.levels };
  const streaks = { ...p.streaks };
  const lv = levels[module] ?? 1;
  if (correct && seconds <= target) {
    streaks[module] = (streaks[module] ?? 0) + 1;
    if (streaks[module]! >= 3 && lv < 5) {
      levels[module] = lv + 1;
      streaks[module] = 0;
    }
  } else if (!correct) {
    streaks[module] = 0;
    if (lv > 1) levels[module] = lv - 1;
  }
  return { levels, streaks };
}

/** Réussite d'un module (0,5 sans données, comme l'original). */
export function accuracyOf(records: DrillRecord[], module: DrillModule): number {
  const r = records.filter((x) => x.module === module);
  return r.length ? r.filter((x) => x.correct).length / r.length : 0.5;
}

/** Tirage pondéré du module : 1 + 2 × (1 − réussite). `u` ∈ [0, 1). */
export function chooseModule(selected: DrillModule[], accuracy: (m: DrillModule) => number, u: number): DrillModule {
  const w = selected.map((m) => 1 + (1 - accuracy(m)) * 2);
  let x = u * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < selected.length; i++) {
    x -= w[i]!;
    if (x <= 0) return selected[i]!;
  }
  return selected[selected.length - 1]!;
}

/** Reprises en attente dans une séance : la question ratée revient 4 à 8 questions plus tard. */
export interface Retry {
  ref: string;
  module: DrillModule;
  due: number;
}

export function scheduleRetry(queue: Retry[], ref: string, module: DrillModule, count: number, u: number): Retry[] {
  return [...queue, { ref, module, due: count + 4 + Math.floor(u * 5) }];
}

/** Prochaine reprise due (dans un module coché), sinon null. */
export function dueRetry(queue: Retry[], count: number, selected: DrillModule[]): { retry: Retry; rest: Retry[] } | null {
  const i = queue.findIndex((r) => r.due <= count && selected.includes(r.module));
  if (i < 0) return null;
  return { retry: queue[i]!, rest: queue.filter((_, k) => k !== i) };
}

/** Fin de séance : Série de 20 atteinte, ou Sprint écoulé. */
export function runOver(mode: DrillMode, answered: number, startedMs: number, nowMs: number): boolean {
  if (mode === 'series') return answered >= SERIES_LENGTH;
  if (mode === 'sprint') return nowMs - startedMs >= SPRINT_MS;
  return false;
}

// ---------------------------------------------------------------------------
// Statistiques (hors questions douteuses)
// ---------------------------------------------------------------------------

export interface ModuleStats {
  module: DrillModule;
  n: number;
  right: number;
  avgSec: number;
}

export function moduleStats(records: DrillRecord[], excluded: Set<string>): ModuleStats[] {
  const kept = records.filter((r) => !excluded.has(r.id));
  return DRILL_MODULES.map((m) => {
    const r = kept.filter((x) => x.module === m);
    return { module: m, n: r.length, right: r.filter((x) => x.correct).length, avgSec: r.length ? r.reduce((s, x) => s + x.seconds, 0) / r.length : 0 };
  });
}

export function dayStats(records: DrillRecord[], excluded: Set<string>, today: LocalDate, days = 14): Array<{ date: LocalDate; n: number; right: number; avgSec: number }> {
  const kept = records.filter((r) => !excluded.has(r.id));
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, -i);
    const r = kept.filter((x) => x.localDate === date);
    return { date, n: r.length, right: r.filter((x) => x.correct).length, avgSec: r.length ? r.reduce((s, x) => s + x.seconds, 0) / r.length : 0 };
  });
}

/** Erreurs de calcul, de la plus récente à la plus ancienne (hors douteuses). */
export function drillErrors(records: DrillRecord[], excluded: Set<string>): DrillRecord[] {
  return records.filter((r) => !r.correct && !excluded.has(r.id)).sort((a, b) => b.at.localeCompare(a.at));
}
