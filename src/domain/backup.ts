// Sauvegarde et transfert entre appareils (V1.6, décisions du 30/11).
//  - Le pack privé n'est JAMAIS dans la sauvegarde : il s'importe une fois par appareil.
//  - Fusion : union pour les tentatives (ajout seul) ; ailleurs, la modification la plus récente l'emporte.
//  - Traces d'effacement : ce qui est effacé sur un appareil ne revient pas à l'import d'une
//    sauvegarde de l'autre (sauf si l'élément a été modifié APRÈS l'effacement).

import type { DrillRecord } from './drills.ts';
import type { Flag } from './flags.ts';
import type { Card } from './learning.ts';
import type { MinuteRecord } from './minute.ts';
import type { LogEntry } from './log.ts';
import type { Decision, Mock } from './mocks.ts';
import { defaultPlanState, type PlanState } from './schedule.ts';
import type { Attempt, SessionRecord } from './session.ts';
import { withDefaults, type Settings } from './settings.ts';

export const BACKUP_FORMAT = 'gmat-coach-backup';
export const BACKUP_VERSION = 1;

export type Erasable = 'mocks' | 'decisions' | 'sessions' | 'logEntries' | 'flags' | 'cards';

export interface Tombstone {
  /** « mocks:<id> » */
  id: string;
  store: Erasable;
  key: string;
  deletedAt: string;
}

export interface BackupData {
  attempts: Attempt[];
  sessions: SessionRecord[];
  logEntries: LogEntry[];
  mocks: Mock[];
  decisions: Decision[];
  plan: PlanState | null;
  settings: Settings | null;
  tombstones: Tombstone[];
  /** Réponses de l'entraîneur (V2.1e) : ajout seul, union. */
  drills: DrillRecord[];
  /** Questions douteuses (V2.1e) : la plus récente l'emporte, « Retirer » laisse une trace. */
  flags: Flag[];
  /** « Mes règles » (V2.2a) : état de répétition espacée de chaque carte ; la plus récente l'emporte. */
  cards: Card[];
  /** Mode Minute (V2.2b) : temps grappillé, ajout seul, union. */
  minutes: MinuteRecord[];
}

export interface Backup {
  format: typeof BACKUP_FORMAT;
  backupVersion: number;
  /** Version du schéma de la base qui a produit la sauvegarde. */
  schemaVersion: number;
  exportedAt: string;
  deviceId: string;
  counts: Record<string, number>;
  data: BackupData;
}

export const tombstoneOf = (store: Erasable, key: string, deletedAt: string): Tombstone => ({
  id: `${store}:${key}`,
  store,
  key,
  deletedAt,
});

export function emptyData(): BackupData {
  return { attempts: [], sessions: [], logEntries: [], mocks: [], decisions: [], plan: null, settings: null, tombstones: [], drills: [], flags: [], cards: [], minutes: [] };
}

export function buildBackup(data: BackupData, schemaVersion: number, deviceId: string, now: Date = new Date()): Backup {
  return {
    format: BACKUP_FORMAT,
    backupVersion: BACKUP_VERSION,
    schemaVersion,
    exportedAt: now.toISOString(),
    deviceId,
    counts: {
      tentatives: data.attempts.length,
      séances: data.sessions.length,
      carnet: data.logEntries.length,
      mocks: data.mocks.length,
      décisions: data.decisions.length,
      effacements: data.tombstones.length,
      entraîneur: data.drills.length,
      douteuses: data.flags.length,
      cartes: data.cards.length,
      minutes: data.minutes.length,
    },
    data,
  };
}

/**
 * Lit un fichier de sauvegarde et le met au format actuel (sauvegarde d'une version antérieure :
 * stores absents complétés, état du plan et réglages complétés par les valeurs par défaut).
 */
export function readBackup(raw: unknown, currentSchema: number): { ok: true; backup: Backup } | { ok: false; error: string } {
  const b = raw as Partial<Backup> | null;
  if (!b || typeof b !== 'object' || b.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'Ce fichier n’est pas une sauvegarde GMAT Coach.' };
  }
  if (typeof b.schemaVersion !== 'number' || b.schemaVersion > currentSchema) {
    return { ok: false, error: `Sauvegarde produite par une version plus récente de l’appli (schéma ${String(b.schemaVersion)}) : mets d’abord l’appli à jour sur cet appareil.` };
  }
  if ((b.backupVersion ?? 0) > BACKUP_VERSION) return { ok: false, error: 'Format de sauvegarde plus récent que cette version de l’appli.' };
  const d = (b.data ?? {}) as Partial<BackupData>;
  const arr = <T,>(x: T[] | undefined, name: string): T[] => {
    if (x === undefined) return []; // store absent dans une version antérieure
    if (!Array.isArray(x)) throw new Error(name);
    return x;
  };
  try {
    const data: BackupData = {
      attempts: arr(d.attempts, 'attempts'),
      sessions: arr(d.sessions, 'sessions'),
      logEntries: arr(d.logEntries, 'logEntries'),
      mocks: arr(d.mocks, 'mocks'),
      decisions: arr(d.decisions, 'decisions'),
      plan: d.plan ? { ...defaultPlanState(), ...d.plan } : null,
      settings: d.settings ? withDefaults(d.settings) : null,
      tombstones: arr(d.tombstones, 'tombstones'),
      drills: arr(d.drills, 'drills'),
      flags: arr(d.flags, 'flags'),
      cards: arr(d.cards, 'cards'),
      minutes: arr(d.minutes, 'minutes'),
    };
    for (const [name, list] of Object.entries(data)) {
      if (Array.isArray(list) && list.some((x) => !x || typeof x !== 'object' || typeof (x as { id?: unknown }).id !== 'string')) {
        return { ok: false, error: `Sauvegarde abîmée : un élément de « ${name} » n’a pas d’identifiant.` };
      }
    }
    return { ok: true, backup: { ...(b as Backup), data } };
  } catch (e) {
    return { ok: false, error: `Sauvegarde abîmée : « ${(e as Error).message} » n’est pas une liste.` };
  }
}

/** Horodatage de dernière modification d'un enregistrement. */
export function stampOf(x: object): string {
  const r = x as { updatedAt?: string; decidedAt?: string; createdAt?: string; at?: string };
  return r.updatedAt ?? r.decidedAt ?? r.createdAt ?? r.at ?? '';
}

export interface MergeReport {
  added: Record<string, number>;
  updated: Record<string, number>;
  erased: Record<string, number>;
  /** Éléments de la sauvegarde ignorés car effacés ici après leur dernière modification. */
  keptErased: number;
}

/** Fusionne une sauvegarde dans les données locales. Pur : renvoie le résultat et un rapport. */
export function mergeData(local: BackupData, incoming: BackupData): { data: BackupData; report: MergeReport } {
  const report: MergeReport = { added: {}, updated: {}, erased: {}, keptErased: 0 };
  const inc = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);

  // Traces d'effacement : union, la plus récente l'emporte.
  const tomb = new Map<string, Tombstone>();
  for (const t of [...local.tombstones, ...incoming.tombstones]) {
    const p = tomb.get(t.id);
    if (!p || t.deletedAt > p.deletedAt) tomb.set(t.id, t);
  }
  const erasedAfter = (store: Erasable, key: string, stamp: string) => {
    const t = tomb.get(`${store}:${key}`);
    return !!t && stamp <= t.deletedAt;
  };

  // Tentatives : ajout seul, union par identifiant.
  const attempts = new Map(local.attempts.map((a) => [a.id, a]));
  for (const a of incoming.attempts) {
    if (!attempts.has(a.id)) {
      attempts.set(a.id, a);
      inc(report.added, 'tentatives');
    }
  }

  // Réponses de l'entraîneur : ajout seul, union par identifiant.
  const drills = new Map(local.drills.map((x) => [x.id, x]));
  for (const x of incoming.drills) {
    if (!drills.has(x.id)) {
      drills.set(x.id, x);
      inc(report.added, 'entraîneur');
    }
  }

  const mergeStore = <T extends { id: string }>(store: Erasable, label: string, mine: T[], theirs: T[]): T[] => {
    const m = new Map(mine.map((x) => [x.id, x]));
    for (const x of theirs) {
      const cur = m.get(x.id);
      if (erasedAfter(store, x.id, stampOf(x))) {
        report.keptErased++;
        continue;
      }
      if (!cur) {
        m.set(x.id, x);
        inc(report.added, label);
      } else if (stampOf(x) > stampOf(cur)) {
        m.set(x.id, x);
        inc(report.updated, label);
      }
    }
    // Effacé sur l'autre appareil (après la dernière modification locale) : effacé ici aussi.
    for (const [id, x] of m) {
      if (erasedAfter(store, id, stampOf(x))) {
        m.delete(id);
        if (mine.some((y) => y.id === id)) inc(report.erased, label);
      }
    }
    return [...m.values()];
  };

  const newer = <T extends object>(a: T | null, b: T | null, label: string): T | null => {
    if (!b) return a;
    if (!a || stampOf(b) > stampOf(a)) {
      inc(a ? report.updated : report.added, label);
      return b;
    }
    return a;
  };

  return {
    data: {
      attempts: [...attempts.values()],
      sessions: mergeStore('sessions', 'séances', local.sessions, incoming.sessions),
      logEntries: mergeStore('logEntries', 'carnet', local.logEntries, incoming.logEntries),
      mocks: mergeStore('mocks', 'mocks', local.mocks, incoming.mocks),
      decisions: mergeStore('decisions', 'décisions', local.decisions, incoming.decisions),
      plan: newer(local.plan, incoming.plan, 'plan'),
      settings: newer(local.settings, incoming.settings, 'réglages'),
      tombstones: [...tomb.values()],
      drills: [...drills.values()],
      flags: mergeStore('flags', 'douteuses', local.flags, incoming.flags),
      cards: mergeStore('cards', 'cartes', local.cards, incoming.cards),
      minutes: [...new Map([...local.minutes, ...incoming.minutes].map((x) => [x.id, x])).values()],
    },
    report,
  };
}

/** Compteurs comparables entre deux appareils (critère de fin de V1). */
export function countersOf(d: BackupData): Record<string, number> {
  return {
    tentatives: d.attempts.length,
    questionsFaites: new Set(d.attempts.map((a) => a.questionId)).size,
    séances: d.sessions.filter((s) => s.state === 'done').length,
    carnet: d.logEntries.length,
    mocks: d.mocks.length,
    décisionsValidées: d.decisions.filter((x) => x.status === 'validated').length,
    entraîneur: d.drills.length,
    douteuses: d.flags.length,
  };
}
