import { useRegisterSW } from 'virtual:pwa-register/preact';

/**
 * Bandeau « Nouvelle version — recharger ».
 * Le nouveau service worker attend (registerType: 'prompt') : rien ne change tant que
 * l'utilisateur n'a pas cliqué. Les données (IndexedDB) ne sont pas touchées par la mise à jour.
 */
export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Vérifie une mise à jour quand l'app revient au premier plan (utile en mode installé).
      if (!registration) return;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          registration.update().catch(() => {});
        }
      });
    },
  });

  if (!needRefresh) return null;

  return (
    <div class="banner" role="status">
      <span>Nouvelle version disponible.</span>
      <div class="banner-actions">
        <button class="btn primary" onClick={() => updateServiceWorker(true)}>
          Recharger
        </button>
        <button class="btn" onClick={() => setNeedRefresh(false)}>
          Plus tard
        </button>
      </div>
    </div>
  );
}
