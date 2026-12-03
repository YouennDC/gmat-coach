// Badge sur l'icône (V2.2b, décision du 3/12) : option désactivée par défaut.
// Sur iPadOS (16.4+, appli sur l'écran d'accueil), le badge n'apparaît qu'après l'autorisation des
// notifications (WebKit, « Badging for Home Screen Web Apps »). Deux comportements possibles à l'appel :
// accepté sans effet visible (WebKit) ou refusé par NotAllowedError (spécification W3C) — les deux sont gérés.
// L'appli n'envoie aucune notification avant la V3.

import { db, getCards, getLogEntries, getSettings } from '../db/db';
import { today as todayLocal } from '../domain/dates';
import { ruleCards } from '../domain/learning';

type BadgeNavigator = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
const nav = () => navigator as BadgeNavigator;

export const badgeSupported = (): boolean => typeof nav().setAppBadge === 'function';

export type BadgeResult = 'ok' | 'unsupported' | 'denied' | 'not-allowed' | 'error';

/** Demande l'autorisation (geste de l'utilisateur requis) ; « ok » ne garantit pas l'affichage (réglages iPad). */
export async function requestBadgePermission(): Promise<BadgeResult> {
  if (!badgeSupported()) return 'unsupported';
  if (typeof Notification === 'undefined') return 'ok'; // pas d'autorisation à demander ici
  try {
    const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    return p === 'granted' ? 'ok' : 'denied';
  } catch {
    return 'error';
  }
}

/** Affiche le nombre (0 efface). Distingue le refus explicite (NotAllowedError) des autres échecs. */
export async function setBadge(n: number): Promise<BadgeResult> {
  if (!badgeSupported()) return 'unsupported';
  try {
    if (n > 0) await nav().setAppBadge!(n);
    else if (nav().clearAppBadge) await nav().clearAppBadge!();
    else await nav().setAppBadge!(0);
    return 'ok';
  } catch (e) {
    return (e as { name?: string })?.name === 'NotAllowedError' ? 'not-allowed' : 'error';
  }
}

/** Met le badge à jour selon le réglage : nombre de cartes « Mes règles » dues, ou effacé. */
export async function refreshBadge(): Promise<BadgeResult> {
  if (!badgeSupported()) return 'unsupported';
  const d = await db();
  const s = await getSettings(d);
  if (!s.badge) return setBadge(0);
  const [entries, cards] = await Promise.all([getLogEntries(d), getCards(d)]);
  return setBadge(ruleCards(entries, cards, todayLocal(new Date(), s.timeZone)).due.length);
}
