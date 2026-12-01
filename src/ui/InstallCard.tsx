import { useEffect, useState } from 'preact/hooks';
import { canPromptInstall, isAndroid, isAppleMobile, isStandalone, onInstallChange, promptInstall } from './platform';

const DISMISS_KEY = 'gmat-coach:install-dismissed';

/**
 * Écran d'installation : instructions propres à l'iPad (Safari) et à Android (Chrome).
 * Affiché tant que l'appli n'est pas lancée depuis l'écran d'accueil ; « Plus tard » le masque sur
 * cet appareil (préférence locale), il reste disponible dans Plus.
 */
export function InstallCard({ always = false }: { always?: boolean }) {
  const [, force] = useState(0);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => onInstallChange(() => force((x) => x + 1)), []);
  if (isStandalone()) return null;
  if (!always && dismissed) return null;

  const apple = isAppleMobile();
  const android = isAndroid();
  return (
    <section class="card resume" aria-labelledby="install-title" data-testid="install-card">
      <h2 id="install-title">Installer GMAT Coach</h2>
      {apple || !android ? (
        <div>
          <p class="small">
            <strong>iPad (Safari)</strong> : bouton Partager (le carré avec une flèche vers le haut) → « Sur l’écran d’accueil » → Ajouter.
            Ouvre ensuite l’appli depuis son icône.
          </p>
          <p class="small warn-text">
            Sur l’iPad, l’appli installée a son propre stockage, séparé de Safari : importe le pack privé et ta dernière sauvegarde depuis
            l’appli installée.
          </p>
        </div>
      ) : null}
      {android || !apple ? (
        <p class="small">
          <strong>Android (Chrome)</strong> : menu ⋮ → « Installer l’application » (ou « Ajouter à l’écran d’accueil »).
        </p>
      ) : null}
      <p class="muted small">Une fois installée, l’appli fonctionne hors ligne et le navigateur garde mieux ses données.</p>
      <div class="actions">
        {canPromptInstall() && (
          <button class="btn primary" onClick={() => void promptInstall()}>
            Installer maintenant
          </button>
        )}
        {!always && (
          <button
            class="btn"
            onClick={() => {
              try {
                localStorage.setItem(DISMISS_KEY, '1');
              } catch {
                /* préférence non mémorisée : sans conséquence */
              }
              setDismissed(true);
            }}
          >
            Plus tard
          </button>
        )}
      </div>
    </section>
  );
}
