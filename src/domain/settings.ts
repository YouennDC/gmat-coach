// Réglages par défaut : les données de référence de CLAUDE.md. Tout est modifiable dans Réglages
// (écran prévu en V1.6) ; ici, seulement les valeurs et leur fusion avec un enregistrement partiel.

import type { QType, Section } from './books.ts';
import type { LocalDate } from './dates.ts';
import { DRILL_MODULES, type DrillModule } from '../gen/drill.ts';
import { defaultProgress, type DrillMode } from './drills.ts';
import type { RecoSettings } from './weakness.ts';

export type DayKind = 'remote' | 'onsite' | 'weekend';

/** Mode libre (9/12) : « Plan personnel » (plan S1–S11, jalons, scénarios) ou « Sans plan ». */
export type PlanMode = 'personal' | 'free';

export const PLAN_MODE_LABEL: Record<PlanMode, string> = { personal: 'Plan personnel', free: 'Sans plan' };

/**
 * Mode effectif. Choix enregistré, sinon plan personnel ; `ask` = le choix reste à faire à l'accueil
 * (aucun choix et aucune donnée : premier lancement). Un appareil qui a déjà des données garde le plan
 * personnel sans rien demander (aucun changement pour l'utilisateur actuel). Rien n'est enregistré ici.
 */
export function resolvePlanMode(stored: PlanMode | null | undefined, hasData: boolean): { mode: PlanMode; ask: boolean } {
  if (stored === 'personal' || stored === 'free') return { mode: stored, ask: false };
  return { mode: 'personal', ask: !hasData };
}

export interface DaySchedule {
  kind: DayKind;
  /** Minutes GMAT disponibles (maximum). */
  minutes: number;
  /** Minutes minimales prévues (séances de télétravail : 1 h 30 à 2 h). */
  minMinutes: number;
  /** Ce jour est réservé aux révisions J+3 / J+10. */
  reviewsOnly: boolean;
  /** Créneaux indicatifs. */
  slots: string[];
}

export interface Settings {
  id: 'settings';
  schemaVersion: 1;
  timeZone: 'Europe/Paris';
  format: {
    sections: Record<Section, { questions: number; minutes: number; targetSec: number; calculator: boolean }>;
    totalMin: number;
    totalMax: number;
    sectionMin: number;
    sectionMax: number;
    maxAnswerChanges: number;
  };
  /** Cible par question, en secondes, par type. */
  targetSec: Record<QType, number>;
  /** Secondes ajoutées à la 1re question d'un passage RC (lecture). */
  rcReadBonusSec: number;
  /** Secondes ajoutées à la 1re question d'un ensemble MSR (lecture des onglets ; décision du 3/12). */
  msrReadBonusSec: number;
  /** Une question juste au-delà de ce temps va aussi au carnet (même sous sa cible). */
  slowLogSec: number;
  /** Emploi du temps : clé 1 = lundi … 7 = dimanche (ISO). */
  week: Record<1 | 2 | 3 | 4 | 5 | 6 | 7, DaySchedule>;
  /** Jours sans GMAT. */
  blackout: LocalDate[];
  thresholds: {
    mock1: { scenarioA: number; keepFeb: number };
    mock2: { test: number; safety: number };
    /** Garde-fou : écart (points) autour d'une frontière qui renvoie à l'arbitre. */
    nearMargin: number;
    /** Alerte « problème de méthode » si la progression mock 1 → mock 2 est inférieure. */
    minProgress: number;
    /** Écart de score de section déclenchant le transfert de part du temps. */
    sectionGapForShift: number;
    /** Transfert de part du temps, en points de pourcentage. */
    shareShift: number;
    /** « Section très en dessous » : écart à la moyenne des deux autres (hypothèse). */
    weakSectionGap: number;
  };
  rules: {
    levelUp: number;
    backToCourse: number;
    levelUpSessions: number;
    minQuestionsForRule: number;
  };
  /** Part du temps hebdomadaire par section (somme = 1). */
  timeShare: Record<Section, number>;
  exportReminderDays: number;
  /** « École prioritaire (deadline 15 janv.) » : demandé à la validation du mock 2, modifiable dans Plus. null = pas encore répondu. */
  schoolPriority: boolean | null;
  /** Niveau courant (1 à 5) de chaque générateur, ajusté automatiquement par la règle 70/50. */
  genLevels: Partial<Record<QType, number>>;
  /** Derniers ajustements automatiques (pour « Annuler »). */
  genLevelLog: Array<{ at: string; type: QType; from: number; to: number; sessionId: string; undone?: boolean }>;
  /** Entraîneur (V2.1e) : niveau et série de chaque module, modules cochés, mode, record de sprint. */
  drill: {
    levels: Record<DrillModule, number>;
    streaks: Record<DrillModule, number>;
    selected: DrillModule[];
    mode: DrillMode;
    bestSprint: number;
  };
  /** « Mes règles » (V2.2a) : intervalle en jours de chaque boîte (5 boîtes de Leitner). */
  cardIntervals: number[];
  /** Badge sur l'icône (V2.2b, iPad) : nombre de cartes « Mes règles » dues. Désactivé par défaut. */
  badge: boolean;
  /** Moteur de recommandation (V2.3) : hypothèses réglables. */
  reco: RecoSettings;
  /** Mode libre (9/12) : null = pas encore choisi (voir resolvePlanMode). */
  planMode: PlanMode | null;
  lastExportAt: string | null;
  updatedAt: string;
}

const remote = (): DaySchedule => ({
  kind: 'remote',
  minutes: 120,
  minMinutes: 90,
  reviewsOnly: false,
  slots: ['07:00-08:45', '17:30-19:15'],
});
const onsite = (): DaySchedule => ({ kind: 'onsite', minutes: 45, minMinutes: 0, reviewsOnly: true, slots: [] });

export function defaultSettings(now: Date = new Date()): Settings {
  return {
    id: 'settings',
    schemaVersion: 1,
    timeZone: 'Europe/Paris',
    format: {
      sections: {
        Quant: { questions: 21, minutes: 45, targetSec: 128, calculator: false },
        Verbal: { questions: 23, minutes: 45, targetSec: 117, calculator: false },
        DI: { questions: 20, minutes: 45, targetSec: 135, calculator: true },
      },
      totalMin: 205,
      totalMax: 805,
      sectionMin: 60,
      sectionMax: 90,
      maxAnswerChanges: 3,
    },
    targetSec: { PS: 128, DS: 135, TPA: 135, RC: 117, CR: 117, TA: 135, GI: 135, MSR: 135 },
    rcReadBonusSec: 90,
    msrReadBonusSec: 60,
    slowLogSec: 180,
    week: {
      1: onsite(),
      2: remote(),
      3: onsite(),
      4: remote(),
      5: remote(),
      6: { kind: 'weekend', minutes: 210, minMinutes: 0, reviewsOnly: false, slots: [] },
      7: { kind: 'weekend', minutes: 120, minMinutes: 0, reviewsOnly: false, slots: [] },
    },
    blackout: ['2026-12-24', '2026-12-25'],
    thresholds: {
      mock1: { scenarioA: 625, keepFeb: 585 },
      mock2: { test: 645, safety: 615 },
      nearMargin: 5,
      minProgress: 15,
      sectionGapForShift: 3,
      shareShift: 0.1,
      weakSectionGap: 5,
    },
    rules: { levelUp: 0.7, backToCourse: 0.5, levelUpSessions: 2, minQuestionsForRule: 5 },
    timeShare: { Quant: 1 / 3, Verbal: 1 / 3, DI: 1 / 3 },
    exportReminderDays: 3,
    schoolPriority: null,
    genLevels: { TA: 1, GI: 1, MSR: 1, DS: 1, TPA: 1 },
    genLevelLog: [],
    drill: { ...defaultProgress(), selected: [...DRILL_MODULES], mode: 'infinite', bestSprint: 0 },
    cardIntervals: [1, 3, 7, 14, 30],
    badge: false,
    // Mêmes valeurs que DEFAULT_RECO (domain/weakness.ts), vérifiées par un test.
    reco: {
      halfLifeDays: 14,
      guessWeight: 0.75,
      slowWeight: 0.5,
      slowFactor: 1.4,
      slowPenalty: 0.25,
      minAttempts: 5,
      threshold: 0.4,
      aboveAverage: 0.1,
      renfortShare: 0.3,
      minRenfortMinutes: 5,
    },
    planMode: null,
    lastExportAt: null,
    updatedAt: now.toISOString(),
  };
}

/** Complète un enregistrement partiel (ancienne version, champ ajouté) avec les valeurs par défaut. */
export function withDefaults(stored: Partial<Settings> | undefined, now: Date = new Date()): Settings {
  const base = defaultSettings(now);
  if (!stored) return base;
  return deepMerge(base, stored) as Settings;
}

function deepMerge(base: unknown, over: unknown): unknown {
  if (Array.isArray(base) || Array.isArray(over)) return over ?? base;
  if (base && typeof base === 'object' && over && typeof over === 'object') {
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
      if (v !== undefined) out[k] = deepMerge(out[k], v);
    }
    return out;
  }
  return over === undefined ? base : over;
}
