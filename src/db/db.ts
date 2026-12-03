// Base IndexedDB locale (contrainte n° 2 : les données restent sur l'appareil).
// Schéma versionné : chaque version ajoute ses stores dans `upgrade`, sans toucher aux données.
// v1 (V1.1) : questions (pack privé), meta, settings. Les autres stores arrivent avec leurs étapes.

import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb';
import type { PackCounts, PackQuestion, Pack } from '../domain/pack.ts';
import { withDefaults, type Settings } from '../domain/settings.ts';
import { defaultPlanState, type CatalogQ, type PlanState } from '../domain/schedule.ts';
import type { Attempt, SessionRecord } from '../domain/session.ts';
import { syncLog, type LogEntry, type QuestionInfo } from '../domain/log.ts';
import type { Decision, Mock } from '../domain/mocks.ts';
import { tombstoneOf, type BackupData, type Erasable, type Tombstone } from '../domain/backup.ts';
import { uuid } from '../domain/session.ts';
import { SPLIT_DUPLICATES, TYPES, rangeOf } from '../domain/books.ts';
import type { DrillRecord } from '../domain/drills.ts';
import type { Flag } from '../domain/flags.ts';
import type { Card } from '../domain/learning.ts';
import { emptyMinuteState, type MinuteRecord, type MinuteState } from '../domain/minute.ts';
import type { LocalDate } from '../domain/dates.ts';

export const DB_NAME = 'gmat-coach';
/** v1 (V1.1) : questions, meta, settings. v2 (V1.2) : plan. v3 (V1.3) : attempts, sessions.
 *  v4 (V1.4) : logEntries. v5 (V1.5) : mocks, decisions. v6 (V1.6) : tombstones.
 *  v7 (V2.1a) : VRv 239 / OG 741 séparées dans le pack déjà importé (aucun nouveau store).
 *  v8 (V2.1e) : drills (réponses de l'entraîneur), flags (questions douteuses).
 *  v9 (V2.2a) : cards (« Mes règles », répétition espacée).
 *  v10 (V2.2b) : minutes (temps du mode Minute) ; l'état de reprise est dans meta (clé « minute »). */
export const DB_VERSION = 10;

export interface DeviceInfo {
  key: 'device';
  id: string;
}

export interface PackInfo {
  key: 'pack';
  formatVersion: number;
  createdAt: string;
  source: { name: string; sha256: string };
  counts: PackCounts;
  errata: string[];
  importedAt: string;
}

export interface StoredQuestion extends PackQuestion {
  /** Toutes les références (« og:741 », « vr:239 ») pour l'index de recherche. */
  refIds: string[];
  source: 'official';
}

export interface CoachDB extends DBSchema {
  questions: {
    key: string;
    value: StoredQuestion;
    indexes: { 'by-ref': string; 'by-type': string };
  };
  meta: {
    key: string;
    value: PackInfo | DeviceInfo | MinuteState;
  };
  settings: {
    key: string;
    value: Settings;
  };
  plan: {
    key: string;
    value: PlanState;
  };
  attempts: {
    key: string;
    value: Attempt;
    indexes: { 'by-question': string; 'by-session': string; 'by-date': string };
  };
  sessions: {
    key: string;
    value: SessionRecord;
    indexes: { 'by-state': string; 'by-date': string };
  };
  logEntries: {
    key: string;
    value: LogEntry;
    indexes: { 'by-question': string; 'by-attempt': string; 'by-date': string };
  };
  mocks: {
    key: string;
    value: Mock;
  };
  decisions: {
    key: string;
    value: Decision;
    indexes: { 'by-mock': string; 'by-status': string };
  };
  tombstones: {
    key: string;
    value: Tombstone;
  };
  drills: {
    key: string;
    value: DrillRecord;
    indexes: { 'by-date': string; 'by-module': string };
  };
  flags: {
    key: string;
    value: Flag;
  };
  cards: {
    key: string;
    value: Card;
  };
  minutes: {
    key: string;
    value: MinuteRecord;
  };
}

export type Db = IDBPDatabase<CoachDB>;

export function openCoachDb(name: string = DB_NAME, version: number = DB_VERSION): Promise<Db> {
  return openDB<CoachDB>(name, version, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) {
        const q = db.createObjectStore('questions', { keyPath: 'id' });
        q.createIndex('by-ref', 'refIds', { unique: true, multiEntry: true });
        q.createIndex('by-type', 'type');
        db.createObjectStore('meta', { keyPath: 'key' });
        db.createObjectStore('settings', { keyPath: 'id' });
      }
      if (oldVersion < 2 && version >= 2) {
        db.createObjectStore('plan', { keyPath: 'id' });
      }
      if (oldVersion < 3 && version >= 3) {
        const a = db.createObjectStore('attempts', { keyPath: 'id' });
        a.createIndex('by-question', 'questionId');
        a.createIndex('by-session', 'sessionId');
        a.createIndex('by-date', 'localDate');
        const s = db.createObjectStore('sessions', { keyPath: 'id' });
        s.createIndex('by-state', 'state');
        s.createIndex('by-date', 'localDate');
      }
      if (oldVersion < 4 && version >= 4) {
        const l = db.createObjectStore('logEntries', { keyPath: 'id' });
        l.createIndex('by-question', 'questionId');
        l.createIndex('by-attempt', 'attemptId', { unique: true });
        l.createIndex('by-date', 'date');
      }
      if (oldVersion < 5 && version >= 5) {
        db.createObjectStore('mocks', { keyPath: 'id' });
        const d = db.createObjectStore('decisions', { keyPath: 'id' });
        d.createIndex('by-mock', 'mockId');
        d.createIndex('by-status', 'status');
      }
      if (oldVersion < 6 && version >= 6) {
        db.createObjectStore('tombstones', { keyPath: 'id' });
      }
      if (oldVersion < 7 && version >= 7 && oldVersion >= 1) {
        // VRv 239 / OG 741 : deux entrées distinctes (décision du 3/12). Le pack déjà importé est
        // corrigé sur place : pas besoin de le réimporter. Uniquement des opérations IndexedDB ici.
        void migrateSplitDuplicates(transaction);
      }
      if (oldVersion < 8 && version >= 8) {
        const d = db.createObjectStore('drills', { keyPath: 'id' });
        d.createIndex('by-date', 'localDate');
        d.createIndex('by-module', 'module');
        db.createObjectStore('flags', { keyPath: 'id' });
      }
      if (oldVersion < 9 && version >= 9) {
        db.createObjectStore('cards', { keyPath: 'id' });
      }
      if (oldVersion < 10 && version >= 10) {
        db.createObjectStore('minutes', { keyPath: 'id' });
      }
      // if (oldVersion < 11) { … } : prochaines migrations ici.
    },
  });
}

/**
 * Sépare une référence d'une entrée fusionnée à tort : l'entrée d'origine garde ses autres références,
 * la référence retirée devient sa propre question (type et difficulté de sa plage dans son livre).
 */
export function splitStored(q: StoredQuestion, ref: string): [StoredQuestion, StoredQuestion] | null {
  const r = q.refs.find((x) => x.ref === ref);
  if (!r || q.refs.length < 2) return null;
  const rest = q.refs.filter((x) => x.ref !== ref);
  const range = rangeOf(r.book, r.n);
  const type = range?.type ?? q.type;
  return [
    { ...q, refs: rest, refIds: rest.map((x) => x.ref) },
    { ...q, id: ref, refs: [r], refIds: [ref], type, diff: range?.diff ?? q.diff, section: TYPES[type].section, selfGraded: r.key === null },
  ];
}

type UpgradeTx = IDBPTransaction<CoachDB, ArrayLike<StoreNames<CoachDB>>, 'versionchange'>;

async function migrateSplitDuplicates(tx: UpgradeTx): Promise<void> {
  const qs = tx.objectStore('questions');
  let split = 0;
  let keyed = 0;
  for (const [a, b] of SPLIT_DUPLICATES) {
    const q = await qs.get(a);
    const parts = q && splitStored(q, b);
    if (!parts) continue;
    // D'abord l'entrée d'origine (libère la référence dans l'index unique), puis la nouvelle.
    await qs.put(parts[0]);
    await qs.put(parts[1]);
    split++;
    if (parts[1].refs[0]!.key !== null) keyed++;
    // Tentatives et lignes de carnet jouées sur la référence retirée : elles suivent leur question.
    for (const store of ['attempts', 'logEntries'] as const) {
      let cur = await tx.objectStore(store).index('by-question').openCursor(a);
      while (cur) {
        if (cur.value.ref === b) await cur.update({ ...cur.value, questionId: b });
        cur = await cur.continue();
      }
    }
  }
  if (!split) return;
  const meta = tx.objectStore('meta');
  const info = (await meta.get('pack')) as PackInfo | undefined;
  if (info) {
    const c = info.counts;
    await meta.put({ ...info, counts: { ...c, distinct: c.distinct + split, keyed: c.keyed + keyed, duplicatesMerged: c.duplicatesMerged - split } });
  }
}

/**
 * Remplace les questions officielles par celles du pack, en une seule transaction :
 * soit tout est importé, soit rien. Les identifiants sont stables (« og:741 »), donc un
 * nouvel import ne crée pas de doublon et ne casse pas les tentatives qui y font référence.
 */
export async function importPack(db: Db, pack: Pack, now: Date = new Date()): Promise<PackInfo> {
  const info: PackInfo = {
    key: 'pack',
    formatVersion: pack.formatVersion,
    createdAt: pack.createdAt,
    source: pack.source,
    counts: pack.counts,
    errata: pack.errata,
    importedAt: now.toISOString(),
  };
  const tx = db.transaction(['questions', 'meta'], 'readwrite');
  const store = tx.objectStore('questions');
  await store.clear();
  for (const q of pack.questions) {
    await store.put({ ...q, refIds: q.refs.map((r) => r.ref), source: 'official' });
  }
  await tx.objectStore('meta').put(info);
  await tx.done;
  return info;
}

export async function getPackInfo(db: Db): Promise<PackInfo | undefined> {
  return (await db.get('meta', 'pack')) as PackInfo | undefined;
}

/** Identifiant de l'appareil (pour les sauvegardes), créé au premier besoin. */
export async function deviceId(db: Db): Promise<string> {
  const d = (await db.get('meta', 'device')) as DeviceInfo | undefined;
  if (d) return d.id;
  const id = uuid();
  await db.put('meta', { key: 'device', id });
  return id;
}

export function countQuestions(db: Db): Promise<number> {
  return db.count('questions');
}

export function getQuestionByRef(db: Db, ref: string): Promise<StoredQuestion | undefined> {
  return db.getFromIndex('questions', 'by-ref', ref);
}

export async function getSettings(db: Db): Promise<Settings> {
  return withDefaults(await db.get('settings', 'settings'));
}

export async function saveSettings(db: Db, s: Settings, now: Date = new Date()): Promise<void> {
  await db.put('settings', { ...s, updatedAt: now.toISOString() });
}

/** Catalogue allégé pour le moteur du plan (null si aucun pack importé). */
export async function getCatalog(db: Db): Promise<CatalogQ[] | null> {
  const all = await db.getAll('questions');
  if (!all.length) return null;
  const order: Record<string, number> = { og: 0, qr: 1, vr: 2 };
  all.sort((a, b) => order[a.refs[0]!.book]! - order[b.refs[0]!.book]! || a.refs[0]!.n - b.refs[0]!.n);
  return all.map((q) => ({
    id: q.id,
    type: q.type,
    diff: q.diff,
    section: q.section,
    refs: q.refs.map((r) => ({ ref: r.ref, book: r.book, n: r.n, family: r.family, passage: r.passage })),
  }));
}

export async function getPlanState(db: Db): Promise<PlanState> {
  // Complète un état enregistré par une version précédente (champs ajoutés depuis).
  return { ...defaultPlanState(), ...(await db.get('plan', 'plan')) };
}

export async function savePlanState(db: Db, s: PlanState): Promise<void> {
  await db.put('plan', s);
}

// ---------------------------------------------------------------------------
// Tentatives et séances
// ---------------------------------------------------------------------------

/** Ajout seul : une tentative existante n'est jamais réécrite. */
export async function addAttempt(db: Db, a: Attempt): Promise<void> {
  await db.add('attempts', a);
}

export function getAttempts(db: Db): Promise<Attempt[]> {
  return db.getAll('attempts');
}

export function getSessionAttempts(db: Db, sessionId: string): Promise<Attempt[]> {
  return db.getAllFromIndex('attempts', 'by-session', sessionId);
}

/** Questions faites (id canonique) → date locale de la 1re tentative. */
export function doneMap(attempts: Attempt[]): Map<string, LocalDate> {
  const m = new Map<string, LocalDate>();
  // Questions générées : statistiques à part, jamais « faites » au sens du plan.
  for (const a of attempts) {
    if (a.source === 'generated' || a.questionId.startsWith('gen:')) continue;
    const d = m.get(a.questionId);
    if (!d || a.localDate < d) m.set(a.questionId, a.localDate);
  }
  return m;
}

/** Questions dont la dernière tentative est fausse ou devinée. */
export function failedSet(attempts: Attempt[]): Set<string> {
  const last = new Map<string, Attempt>();
  for (const a of attempts) {
    const p = last.get(a.questionId);
    if (!p || a.at > p.at) last.set(a.questionId, a);
  }
  return new Set([...last.values()].filter((a) => !a.correct || a.guessed).map((a) => a.questionId));
}

export async function saveSession(db: Db, s: SessionRecord): Promise<void> {
  await db.put('sessions', s);
}

export function getSession(db: Db, id: string): Promise<SessionRecord | undefined> {
  return db.get('sessions', id);
}

export async function getInProgressSession(db: Db): Promise<SessionRecord | undefined> {
  const list = await db.getAllFromIndex('sessions', 'by-state', 'in-progress');
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** Séance en cours ou en pause (une seule à la fois). */
export async function getActiveSession(db: Db): Promise<SessionRecord | undefined> {
  const [a, b] = await Promise.all([
    db.getAllFromIndex('sessions', 'by-state', 'in-progress'),
    db.getAllFromIndex('sessions', 'by-state', 'paused'),
  ]);
  return [...a, ...b].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt))[0];
}

export async function getDoneSessions(db: Db): Promise<SessionRecord[]> {
  const list = await db.getAllFromIndex('sessions', 'by-state', 'done');
  return list.sort((a, b) => (a.endedAt ?? '').localeCompare(b.endedAt ?? ''));
}

// ---------------------------------------------------------------------------
// Carnet d'erreurs
// ---------------------------------------------------------------------------

export function getLogEntries(db: Db): Promise<LogEntry[]> {
  return db.getAll('logEntries');
}

export async function putLogEntry(db: Db, e: LogEntry, now: Date = new Date()): Promise<void> {
  await db.put('logEntries', { ...e, updatedAt: now.toISOString() });
}

/** Notion et famille de chaque référence (pour pré-remplir le carnet). */
export async function questionInfo(db: Db): Promise<(ref: string) => QuestionInfo | undefined> {
  const m = new Map<string, QuestionInfo>();
  for (const q of await db.getAll('questions')) for (const r of q.refs) m.set(r.ref, { notion: r.notion, family: r.family });
  return (ref) => m.get(ref);
}

/** Crée les lignes manquantes et applique les révisions refaites. Renvoie le nombre de lignes modifiées. */
export async function syncLogDb(db: Db, settings: Settings, now: Date = new Date()): Promise<number> {
  const [entries, attempts, info] = await Promise.all([getLogEntries(db), getAttempts(db), questionInfo(db)]);
  const changed = syncLog(entries, attempts, info, settings, now);
  if (changed.length) {
    const tx = db.transaction('logEntries', 'readwrite');
    for (const e of changed) await tx.store.put(e);
    await tx.done;
  }
  return changed.length;
}

// ---------------------------------------------------------------------------
// Examens blancs et décisions
// ---------------------------------------------------------------------------

export function getMocks(db: Db): Promise<Mock[]> {
  return db.getAll('mocks');
}

export function getDecisions(db: Db): Promise<Decision[]> {
  return db.getAll('decisions');
}

export async function saveMockAndDecision(db: Db, m: Mock, d: Decision): Promise<void> {
  const tx = db.transaction(['mocks', 'decisions'], 'readwrite');
  await tx.objectStore('mocks').put(m);
  await tx.objectStore('decisions').put(d);
  await tx.done;
}

export async function saveDecision(db: Db, d: Decision): Promise<void> {
  await db.put('decisions', d);
}

/** Efface un mock et ses décisions (après confirmation) en laissant des traces d'effacement. */
export async function deleteMock(db: Db, mockId: string, now: Date = new Date()): Promise<void> {
  const tx = db.transaction(['mocks', 'decisions', 'tombstones'], 'readwrite');
  const at = now.toISOString();
  await tx.objectStore('mocks').delete(mockId);
  await tx.objectStore('tombstones').put(tombstoneOf('mocks', mockId, at));
  const decs = await tx.objectStore('decisions').index('by-mock').getAll(mockId);
  for (const d of decs) {
    await tx.objectStore('decisions').delete(d.id);
    await tx.objectStore('tombstones').put(tombstoneOf('decisions', d.id, at));
  }
  await tx.done;
}

/** Efface un enregistrement en laissant une trace d'effacement (pour la fusion entre appareils). */
export async function eraseRecord(db: Db, store: Erasable, key: string, now: Date = new Date()): Promise<void> {
  const tx = db.transaction([store, 'tombstones'], 'readwrite');
  await tx.objectStore(store).delete(key);
  await tx.objectStore('tombstones').put(tombstoneOf(store, key, now.toISOString()));
  await tx.done;
}

// ---------------------------------------------------------------------------
// Sauvegarde : lecture complète et écriture d'une fusion
// ---------------------------------------------------------------------------

export async function readAllData(db: Db): Promise<BackupData> {
  const [attempts, sessions, logEntries, mocks, decisions, plan, settings, tombstones, drills, flags, cards, minutes] = await Promise.all([
    db.getAll('attempts'),
    db.getAll('sessions'),
    db.getAll('logEntries'),
    db.getAll('mocks'),
    db.getAll('decisions'),
    db.get('plan', 'plan'),
    db.get('settings', 'settings'),
    db.getAll('tombstones'),
    db.getAll('drills'),
    db.getAll('flags'),
    db.getAll('cards'),
    db.getAll('minutes'),
  ]);
  return { attempts, sessions, logEntries, mocks, decisions, plan: plan ?? null, settings: settings ?? null, tombstones, drills, flags, cards, minutes };
}

/** Remplace les données personnelles par le résultat d'une fusion, en une seule transaction (le pack n'est pas touché). */
export async function writeAllData(db: Db, data: BackupData): Promise<void> {
  const stores = ['attempts', 'sessions', 'logEntries', 'mocks', 'decisions', 'plan', 'settings', 'tombstones', 'drills', 'flags', 'cards', 'minutes'] as const;
  const tx = db.transaction([...stores], 'readwrite');
  for (const s of ['sessions', 'logEntries', 'mocks', 'decisions', 'tombstones', 'flags', 'cards'] as const) await tx.objectStore(s).clear();
  for (const x of data.cards) await tx.objectStore('cards').put(x);
  // Tentatives et réponses de l'entraîneur : ajout seul, on n'efface jamais.
  const existing = new Set(await tx.objectStore('attempts').getAllKeys());
  for (const a of data.attempts) if (!existing.has(a.id)) await tx.objectStore('attempts').put(a);
  const existingDrills = new Set(await tx.objectStore('drills').getAllKeys());
  for (const x of data.drills) if (!existingDrills.has(x.id)) await tx.objectStore('drills').put(x);
  for (const x of data.flags) await tx.objectStore('flags').put(x);
  const existingMinutes = new Set(await tx.objectStore('minutes').getAllKeys());
  for (const x of data.minutes) if (!existingMinutes.has(x.id)) await tx.objectStore('minutes').put(x);
  for (const x of data.sessions) await tx.objectStore('sessions').put(x);
  for (const x of data.logEntries) await tx.objectStore('logEntries').put(x);
  for (const x of data.mocks) await tx.objectStore('mocks').put(x);
  for (const x of data.decisions) await tx.objectStore('decisions').put(x);
  for (const x of data.tombstones) await tx.objectStore('tombstones').put(x);
  if (data.plan) await tx.objectStore('plan').put(data.plan);
  if (data.settings) await tx.objectStore('settings').put(data.settings);
  await tx.done;
}

// ---------------------------------------------------------------------------
// Entraîneur et questions douteuses (V2.1e)
// ---------------------------------------------------------------------------

/** Ajout seul : une réponse de l'entraîneur n'est jamais réécrite. */
export async function addDrill(db: Db, r: DrillRecord): Promise<void> {
  await db.add('drills', r);
}

export function getDrills(db: Db): Promise<DrillRecord[]> {
  return db.getAll('drills');
}

export function getFlags(db: Db): Promise<Flag[]> {
  return db.getAll('flags');
}

/** Marquer (à nouveau) une question annule la trace d'effacement d'un « Retirer » précédent. */
export async function putFlag(db: Db, f: Flag): Promise<void> {
  const tx = db.transaction(['flags', 'tombstones'], 'readwrite');
  await tx.objectStore('flags').put(f);
  await tx.objectStore('tombstones').delete(`flags:${f.id}`);
  await tx.done;
}

export function getMinutes(db: Db): Promise<MinuteRecord[]> {
  return db.getAll('minutes');
}

export async function addMinute(db: Db, r: MinuteRecord): Promise<void> {
  await db.add('minutes', r);
}

/** État de reprise du mode Minute (propre à l'appareil, hors sauvegarde). */
export async function getMinuteState(db: Db): Promise<MinuteState> {
  return { ...emptyMinuteState(), ...((await db.get('meta', 'minute')) as MinuteState | undefined) };
}

export async function saveMinuteState(db: Db, s: MinuteState): Promise<void> {
  await db.put('meta', s);
}

export function getCards(db: Db): Promise<Card[]> {
  return db.getAll('cards');
}

export async function putCard(db: Db, c: Card): Promise<void> {
  await db.put('cards', c);
}

/** Ligne de carnet d'une tentative : marque ou démarque « douteuse ». */
export async function setLogDoubtful(db: Db, attemptId: string, doubtful: boolean, now: Date = new Date()): Promise<void> {
  const e = await db.getFromIndex('logEntries', 'by-attempt', attemptId);
  if (!e || !!e.doubtful === doubtful) return;
  await db.put('logEntries', { ...e, doubtful, updatedAt: now.toISOString() });
}

let shared: Promise<Db> | null = null;
/** Connexion unique pour l'appli. */
export function db(): Promise<Db> {
  shared ??= openCoachDb();
  return shared;
}
