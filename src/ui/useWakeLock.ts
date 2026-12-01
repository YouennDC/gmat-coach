import { useEffect, useState } from 'preact/hooks';

type Status = 'active' | 'unsupported' | 'denied' | 'released';

/**
 * Garde l'écran allumé pendant une séance (Screen Wake Lock API).
 * Le verrou est perdu quand la page passe en arrière-plan : on le redemande au retour.
 * Prise en charge à vérifier sur l'iPad en mode « écran d'accueil ».
 */
export function useWakeLock(enabled: boolean): Status {
  const [status, setStatus] = useState<Status>('released');

  useEffect(() => {
    if (!enabled) return;
    const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<WakeLockSentinel> } }).wakeLock;
    if (!wl) {
      setStatus('unsupported');
      return;
    }
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        sentinel = await wl.request('screen');
        if (cancelled) {
          void sentinel.release();
          return;
        }
        setStatus('active');
        sentinel.addEventListener('release', () => !cancelled && setStatus('released'));
      } catch {
        setStatus('denied');
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && (!sentinel || sentinel.released)) void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => {});
    };
  }, [enabled]);

  return status;
}
