// Capacités de la plateforme : installation, stockage persistant, partage de fichier.
// Tout est détecté à l'exécution, sans supposer qu'une API existe (Safari iPadOS en particulier).

/** Appli lancée depuis l'écran d'accueil (Android : display-mode ; iPadOS : navigator.standalone). */
export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true;
}

/** iPad / iPhone (iPadOS se présente comme un Mac avec écran tactile). */
export function isAppleMobile(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export const isAndroid = (): boolean => /Android/.test(navigator.userAgent);

// Chrome (Android) propose l'installation via l'événement beforeinstallprompt : on le garde pour un bouton.
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
export function captureInstallPrompt(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    listeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((f) => f());
  });
}
export const canPromptInstall = (): boolean => deferred !== null;
export function onInstallChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  return outcome === 'accepted';
}

export interface StorageStatus {
  supported: boolean;
  persisted: boolean | null;
  usageMb: number | null;
  quotaMb: number | null;
}

/** Demande que le navigateur ne vide pas les données sous pression d'espace (navigator.storage.persist). */
export async function requestPersist(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

export async function storageStatus(): Promise<StorageStatus> {
  const s = navigator.storage;
  if (!s) return { supported: false, persisted: null, usageMb: null, quotaMb: null };
  const [persisted, est] = await Promise.all([
    s.persisted?.().catch(() => null) ?? Promise.resolve(null),
    s.estimate?.().catch(() => null) ?? Promise.resolve(null),
  ]);
  const mb = (x?: number) => (typeof x === 'number' ? Math.round((x / 1024 / 1024) * 10) / 10 : null);
  return { supported: !!s.persist, persisted, usageMb: mb(est?.usage), quotaMb: mb(est?.quota) };
}

/**
 * Partage un fichier (feuille de partage Android, « Enregistrer dans Fichiers » sur iPad) ;
 * sinon (pas de Web Share, ou adresse non sécurisée) téléchargement classique.
 */
export async function shareOrDownload(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && navigator.share) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}

/** Signal « les données ont changé » (import de sauvegarde, CSV, progression) : les panneaux affichés se rechargent. */
export const DATA_CHANGED = 'gmat:data-changed';
export const notifyDataChanged = (): void => void window.dispatchEvent(new Event(DATA_CHANGED));
export function onDataChanged(f: () => void): () => void {
  window.addEventListener(DATA_CHANGED, f);
  return () => window.removeEventListener(DATA_CHANGED, f);
}
