import { db, getActiveSession, getSettings, saveSession } from '../db/db';
import { today } from '../domain/dates';
import { uuid, type SessionRecord } from '../domain/session';
import { isBlocked } from '../domain/schedule';
import { composeGenerated, type GenType } from '../gen/index';

export type CorrectionMode = SessionRecord['mode'];

const MODE_KEY = 'gmat-coach:correction-mode';

/** Mode de correction mémorisé sur l'appareil (simple préférence, pas une donnée). */
export function preferredMode(): CorrectionMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'immediate' ? 'immediate' : 'end';
  } catch {
    return 'end';
  }
}

export function rememberMode(m: CorrectionMode): void {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    /* stockage indisponible : sans conséquence */
  }
}

/**
 * Crée une séance et ouvre l'onglet Séance. Si une séance est déjà en cours, demande s'il faut
 * l'abandonner (ses réponses déjà données restent enregistrées).
 */
export async function startSession(opts: {
  refs: string[];
  label: string;
  planSessionId?: string;
  mode?: CorrectionMode;
  review?: boolean;
}): Promise<boolean> {
  // Garde-fou central : une question bloquée n'entre dans aucune séance (plan, composée, révision).
  // Lignes de l'entraîneur (référence vide ou « gen:drill: ») : révision cochée à la main, jamais rejouée ici.
  opts = { ...opts, refs: opts.refs.filter((r) => r && !r.startsWith('gen:drill:') && !isBlocked(r)) };
  if (!opts.refs.length) return false;
  const d = await db();
  const current = await getActiveSession(d);
  if (current) {
    const ok = window.confirm(
      `Une séance est ${current.state === 'paused' ? 'en pause' : 'en cours'} (« ${current.label} », question ${current.current + 1}/${current.refs.length}).\n` +
        'L’abandonner pour démarrer celle-ci ? Les réponses déjà données restent enregistrées.',
    );
    if (!ok) return false;
    await saveSession(d, { ...current, state: 'abandoned', updatedAt: new Date().toISOString() });
  }
  const now = new Date();
  const rec: SessionRecord = {
    id: uuid(),
    planSessionId: opts.planSessionId,
    review: opts.review,
    label: opts.label,
    refs: opts.refs,
    mode: opts.mode ?? preferredMode(),
    startedAt: now.toISOString(),
    localDate: today(now),
    state: 'in-progress',
    current: 0,
    currentSeconds: 0,
    answers: {},
    updatedAt: now.toISOString(),
  };
  await saveSession(d, rec);
  location.hash = '#/seance';
  return true;
}

/**
 * Séance de questions générées : chaque question est générée maintenant (graine aléatoire) et la séance
 * ne garde que les identifiants, qui suffisent à la rejouer à l'identique. Les types alternent.
 */
export async function startGeneratedSession(opts: {
  types: GenType[];
  count: number;
  /** Niveau imposé ; sinon niveau courant de chaque générateur (règle 70/50 automatique). */
  level?: number;
  label?: string;
  planSessionId?: string;
  mode?: CorrectionMode;
}): Promise<boolean> {
  const settings = await getSettings(await db());
  const refs = composeGenerated(opts.types, opts.count, (t) => opts.level ?? settings.genLevels[t] ?? 1);
  return startSession({
    refs,
    label: opts.label ?? `${refs.length} questions générées (${opts.types.join(' / ')})`,
    planSessionId: opts.planSessionId,
    mode: opts.mode,
  });
}

/** Reprend la séance en pause et ouvre l'onglet Séance. */
export async function resumeSession(rec: SessionRecord): Promise<void> {
  await saveSession(await db(), { ...rec, state: 'in-progress', updatedAt: new Date().toISOString() });
  location.hash = '#/seance';
}

/** Abandonne la séance en pause (les réponses déjà données restent enregistrées). */
export async function abandonSession(rec: SessionRecord): Promise<void> {
  await saveSession(await db(), { ...rec, state: 'abandoned', updatedAt: new Date().toISOString() });
}
