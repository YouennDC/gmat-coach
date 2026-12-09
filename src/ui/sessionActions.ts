import { db, getActiveSession, getSettings, saveSession } from '../db/db';
import { today } from '../domain/dates';
import { uuid, type SessionRecord } from '../domain/session';
import { isBlocked } from '../domain/schedule';
import { composeGenerated, regenerate, type GenType } from '../gen/index';
import { regenerateDrill } from '../gen/drill';
import { reviewPlan, type DueReview } from '../domain/log';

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
  /** Message si rien ne peut être lancé (sinon un message générique) : un bouton n'est jamais sans effet. */
  emptyReason?: string;
}): Promise<boolean> {
  // Garde-fou central : une question bloquée n'entre dans aucune séance (plan, composée, révision).
  const asked = opts.refs.filter(Boolean);
  const unblocked = asked.filter((r) => !isBlocked(r));
  // Questions générées ou de l'entraîneur : rejouées depuis leur identifiant ; une version périmée est écartée.
  const refs = unblocked.filter(replayable);
  const stale = unblocked.length - refs.length;
  opts = { ...opts, refs };
  if (!refs.length) {
    notify(
      stale
        ? `Rien à lancer : ${stale > 1 ? `les ${stale} questions viennent` : 'la question vient'} d’une version antérieure du générateur et ne se rejoue plus à l’identique. Coche la révision à la main.`
        : asked.length
          ? `Rien à lancer : ${asked.length > 1 ? `les ${asked.length} questions sont bloquées` : 'la question est bloquée'} en attente d’une décision sur le corrigé.`
          : (opts.emptyReason ?? 'Rien à lancer : aucune question ne correspond.'),
    );
    return false;
  }
  if (stale) notify(`${stale} question${stale > 1 ? 's' : ''} d’une version antérieure du générateur écartée${stale > 1 ? 's' : ''} (à cocher à la main).`);
  const d = await db();
  const current = await getActiveSession(d);
  if (current) {
    const ok = window.confirm(
      `Une séance est ${current.state === 'paused' ? 'en pause' : 'en cours'} (« ${current.label} », question ${current.current + 1}/${current.refs.length}).\n` +
        'L’abandonner pour démarrer celle-ci ? Les réponses déjà données restent enregistrées.',
    );
    if (!ok) {
      // Jamais un bouton sans effet visible : on dit où est la séance gardée.
      notify(`Séance « ${current.label} » gardée ${current.state === 'paused' ? 'en pause' : 'en cours'} : reprends-la ou abandonne-la dans l’onglet Séance.`);
      return false;
    }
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

/**
 * Lanceur unique des révisions J+3 / J+10 (Erreurs › À revoir, Aujourd'hui) : officielles, générées et
 * entraîneur dans une seule séance, dans l'ordre de « À revoir ». Les lignes sans question rejouable
 * (entraîneur importé du CSV) se cochent à la main : on le dit.
 */
export async function startReviews(due: Array<Pick<DueReview, 'entry'>>): Promise<boolean> {
  const { refs, manual } = reviewPlan(due);
  const handOnly = `${manual} révision${manual > 1 ? 's' : ''} sans question rejouable (ligne de l’entraîneur importée du carnet Sheet) : coche-la${manual > 1 ? 's' : ''} à la main avec « Marquer … fait ».`;
  if (!refs.length) {
    notify(manual ? `Rien à rejouer. ${handOnly}` : 'Aucune révision due.');
    return false;
  }
  const ok = await startSession({ refs, label: 'Révisions J+3 / J+10', review: true });
  if (ok && manual) notify(handOnly);
  return ok;
}

/** Question générée ou de l'entraîneur : se rejoue-t-elle depuis son identifiant ? (Livres : toujours.) */
function replayable(ref: string): boolean {
  if (!ref.startsWith('gen:')) return true;
  try {
    if (ref.startsWith('gen:drill:')) regenerateDrill(ref);
    else regenerate(ref);
    return true;
  } catch {
    return false;
  }
}

/** Message bref affiché en haut de l'écran (bandeau de l'App) : pourquoi rien ne s'est lancé, etc. */
export function notify(message: string): void {
  window.dispatchEvent(new CustomEvent<string>(NOTICE_EVENT, { detail: message }));
}
export const NOTICE_EVENT = 'gmat-coach:notice';

/** Reprend la séance en pause et ouvre l'onglet Séance. */
export async function resumeSession(rec: SessionRecord): Promise<void> {
  await saveSession(await db(), { ...rec, state: 'in-progress', updatedAt: new Date().toISOString() });
  location.hash = '#/seance';
}

/** Abandonne la séance en pause (les réponses déjà données restent enregistrées). */
export async function abandonSession(rec: SessionRecord): Promise<void> {
  await saveSession(await db(), { ...rec, state: 'abandoned', updatedAt: new Date().toISOString() });
}
