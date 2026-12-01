// Imports depuis les anciens outils (décision du 30/11) :
//  - progression de l'atelier (JSON) → tentatives et avancement du plan, AUCUNE ligne de carnet ;
//  - CSV du carnet (Google Sheet, référence unique du carnet passé) → lignes du carnet,
//    dédoublonnées par livre + n° + date. Le même lecteur accepte les CSV exportés par l'atelier et
//    l'entraîneur (« ; », colonnes A à K) : ces lignes sont dédoublonnées de la même façon.
// Chaque import renvoie un rapport : lignes lues, importées, rejetées (avec la raison), ignorées.

import { BOOKS, TYPES, rangeOf, refId, type BookId, type QType } from './books.ts';
import { addDays, isLocalDate, type LocalDate } from './dates.ts';
import { CAUSES, type Cause, type LogEntry, type Result } from './log.ts';
import { canonical } from './schedule.ts';
import { statusOf, type Attempt } from './session.ts';
import type { Settings } from './settings.ts';

export interface ImportReport {
  read: number;
  imported: number;
  /** Déjà présentes (double import, doublon livre + n° + date). */
  duplicates: number;
  /** Lignes vides ignorées. */
  empty: number;
  rejected: Array<{ line: number; reason: string }>;
}

const emptyReport = (): ImportReport => ({ read: 0, imported: 0, duplicates: 0, empty: 0, rejected: [] });

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** Lecteur CSV : BOM, guillemets, séparateur « , » ou « ; » détecté sur l'en-tête. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** « 28/11/2026 », « 2026-11-28 » ou « 28/11/26 » → « 2026-11-28 ». */
export function parseDate(s: string): LocalDate | null {
  const t = s.trim();
  if (isLocalDate(t)) return t;
  const m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})$/.exec(t);
  if (!m) return null;
  const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
  const d = `${y}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return isLocalDate(d) ? d : null;
}

function bookOf(s: string): BookId | 'trainer' | null {
  const t = s.trim().toLowerCase();
  if (!t) return null;
  if (t.startsWith('og') || t.includes('official guide')) return 'og';
  if (t.startsWith('qrv') || t.includes('quant review')) return 'qr';
  if (t.startsWith('vrv') || t.includes('verbal review')) return 'vr';
  if (t.startsWith('entra')) return 'trainer';
  return null;
}

const RESULTS: Result[] = ['Faux', 'Juste au hasard', 'Juste mais lent'];
const isTrue = (s: string) => /^(true|vrai|oui|x|1)$/i.test(s.trim());

function stableHash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** Clé de dédoublonnage du carnet : livre + n° + date (entraîneur : livre + notion + détail + date). */
export function logKey(e: Pick<LogEntry, 'ref' | 'date' | 'book' | 'notion' | 'broke'>): string {
  return e.ref ? `${canonical(e.ref)}|${e.date}` : `${e.book}|${e.notion}|${e.broke}|${e.date}`;
}

/**
 * CSV du carnet → lignes du carnet. `existing` : carnet actuel (pour le dédoublonnage).
 * J+3 / J+10 cochés dans le Sheet : la date exacte n'est pas connue, on retient la date d'échéance.
 */
export function importLogCsv(
  text: string,
  existing: LogEntry[],
  info: (ref: string) => { notion: string; family: string } | undefined,
  now: Date = new Date(),
): { entries: LogEntry[]; report: ImportReport } {
  const report = emptyReport();
  const rows = parseCsv(text);
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  if (!header[0]?.startsWith('date') || !header.some((h) => h.startsWith('livre'))) {
    report.rejected.push({ line: 1, reason: 'En-tête attendu : Date, Livre, N°, Section, Type, Notion, Résultat, Cause, Temps (min)…' });
    return { entries: [], report };
  }
  const col = (name: string) => header.findIndex((h) => h.startsWith(name));
  const C = {
    date: col('date'),
    book: col('livre'),
    n: col('n'),
    type: col('type'),
    notion: col('notion'),
    result: col('résultat') >= 0 ? col('résultat') : col('resultat'),
    cause: col('cause'),
    minutes: col('temps'),
    broke: col('ce qui'),
    rule: col('correction'),
    j3: col('j+3'),
    j10: col('j+10'),
  };
  const seen = new Set(existing.map(logKey));
  const entries: LogEntry[] = [];
  rows.slice(1).forEach((r, k) => {
    const line = k + 2;
    const get = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const meaningful = [C.date, C.book, C.n, C.type, C.notion, C.result, C.broke, C.rule].some((i) => get(i) !== '');
    if (!meaningful) {
      report.empty++;
      return;
    }
    report.read++;
    const reject = (reason: string) => report.rejected.push({ line, reason });
    const date = parseDate(get(C.date));
    if (!date) return reject(`date illisible « ${get(C.date)} »`);
    const book = bookOf(get(C.book));
    if (!book) return reject(`livre inconnu « ${get(C.book)} »`);
    const result = RESULTS.find((x) => x.toLowerCase() === get(C.result).toLowerCase());
    if (!result) return reject(`résultat inconnu « ${get(C.result)} » (Faux, Juste au hasard, Juste mais lent)`);
    const causeRaw = get(C.cause);
    const cause = (CAUSES.find((c) => c.toLowerCase() === causeRaw.toLowerCase()) ?? null) as Cause | null;
    if (causeRaw && !cause) return reject(`cause inconnue « ${causeRaw} »`);
    const minutes = Number(get(C.minutes).replace(',', '.')) || 0;

    let ref = '';
    let n = 0;
    let type: QType = 'PS';
    if (book !== 'trainer') {
      n = Number(get(C.n));
      if (!Number.isInteger(n) || !rangeOf(book, n)) return reject(`n° ${get(C.n)} hors du livre ${BOOKS[book].short}`);
      ref = refId(book, n);
      type = rangeOf(book, n)!.type;
    }
    const base = {
      ref,
      date,
      book: book === 'trainer' ? 'Entraîneur' : BOOKS[book].label,
      notion: book === 'trainer' ? get(C.notion) : info(ref)?.notion ?? get(C.notion),
      broke: get(C.broke),
    };
    const key = logKey(base);
    if (seen.has(key)) {
      report.duplicates++;
      return;
    }
    seen.add(key);
    const j3 = isTrue(get(C.j3));
    const j10 = j3 && isTrue(get(C.j10));
    const j3Due = addDaysLocal(date, 3);
    entries.push({
      ...base,
      id: `sheet-${stableHash(key)}`,
      attemptId: `sheet-${stableHash(key)}`,
      questionId: ref ? canonical(ref) : `trainer-${stableHash(key)}`,
      source: book === 'trainer' ? 'generated' : 'official',
      n,
      section: TYPES[type].section,
      type,
      family: ref ? info(ref)?.family ?? '' : 'calcul mental',
      result,
      cause,
      trap: null,
      trapOther: '',
      minutes,
      rule: get(C.rule),
      j3DoneAt: j3 ? j3Due : null,
      j10DoneAt: j10 ? addDaysLocal(date, 10) : null,
      j3By: j3 ? 'manual' : undefined,
      j10By: j10 ? 'manual' : undefined,
      updatedAt: now.toISOString(),
    });
    report.imported++;
  });
  return { entries, report };
}

const addDaysLocal = addDays;

// ---------------------------------------------------------------------------
// Progression de l'atelier
// ---------------------------------------------------------------------------

/**
 * `{"done":{"og:620":{"r":"faux","t":95,"a":"B","d":"2026-11-28"}, …}}` → tentatives (source « atelier »).
 * Une entrée miroir d'un doublon (« dup ») n'est pas comptée deux fois. Aucune ligne de carnet.
 */
export function importAtelierProgress(
  json: unknown,
  existingIds: Set<string>,
  settings: Settings,
): { attempts: Attempt[]; report: ImportReport } {
  const report = emptyReport();
  const done = (json as { done?: Record<string, unknown> } | null)?.done;
  if (!done || typeof done !== 'object') {
    report.rejected.push({ line: 0, reason: 'Fichier de progression de l’atelier attendu (champ « done »).' });
    return { attempts: [], report };
  }
  const attempts: Attempt[] = [];
  for (const [ref, raw] of Object.entries(done)) {
    report.read++;
    const v = raw as { r?: string; t?: number; a?: string; d?: string; dup?: string };
    const reject = (reason: string) => report.rejected.push({ line: report.read, reason: `${ref} : ${reason}` });
    if (v?.dup) {
      report.duplicates++; // miroir d'un doublon : la tentative est portée par l'autre référence
      continue;
    }
    const [book, num] = ref.split(':') as [BookId, string];
    const range = rangeOf(book, Number(num));
    if (!range) {
      reject('référence inconnue');
      continue;
    }
    if (!isLocalDate(v?.d)) {
      reject('date absente ou invalide');
      continue;
    }
    const r = v.r;
    if (r !== 'ok' && r !== 'faux' && r !== 'hasard' && r !== 'lent') {
      reject(`statut inconnu « ${String(r)} »`);
      continue;
    }
    const id = `atelier-${ref}`;
    if (existingIds.has(id)) {
      report.duplicates++;
      continue;
    }
    const answer = typeof v.a === 'string' && /^[A-E]$/.test(v.a) ? (v.a as Attempt['answer']) : null;
    const seconds = Number.isFinite(v.t) ? Number(v.t) : 0;
    const correct = r !== 'faux';
    const guessed = r === 'hasard';
    const targetSec = settings.targetSec[range.type];
    attempts.push({
      id,
      questionId: canonical(ref),
      ref,
      sessionId: 'atelier-import',
      at: `${v.d}T12:00:00.000Z`,
      localDate: v.d!,
      answer,
      correct,
      guessed,
      seconds,
      targetSec,
      status: r === 'lent' ? 'lent' : statusOf(correct, guessed, seconds, targetSec),
      type: range.type,
      diff: range.diff,
      source: 'atelier',
    });
    report.imported++;
  }
  return { attempts, report };
}
