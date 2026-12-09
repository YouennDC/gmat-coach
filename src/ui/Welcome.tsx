import { useState } from 'preact/hooks';
import { db, getSettings, saveSettings } from '../db/db';
import { PLAN_MODE_LABEL, type PlanMode } from '../domain/settings';
import { isStandalone, notifyDataChanged } from './platform';

/** Ce que chaque mode propose (accueil et Réglages). */
const MODE_TEXT: Record<PlanMode, string> = {
  personal: 'Le plan de révision S1 à S11 : séances datées, jalons (examens blancs, tests), scénarios et décisions, renfort et révisions.',
  free: 'Sans plan ni jalons : révisions J+3 / J+10 dues, renfort sur ta notion la plus faible, mode Minute et générateurs.',
};

/** Enregistre le mode choisi, puis prévient les écrans ouverts (Aujourd'hui, Plan, Réglages). */
export async function savePlanMode(mode: PlanMode): Promise<void> {
  const d = await db();
  await saveSettings(d, { ...(await getSettings(d)), planMode: mode });
  notifyDataChanged();
}

/** Choix du mode : boutons à presser, l'actuel marqué. */
export function ModeChoice({ current, onChosen }: { current: PlanMode | null; onChosen?: (m: PlanMode) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div class="mode-choice" role="group" aria-label="Mode" data-testid="mode-choice">
      {(['personal', 'free'] as const).map((m) => (
        <button
          key={m}
          class={`mode-option ${current === m ? 'on' : ''}`}
          aria-pressed={current === m}
          disabled={busy}
          data-testid={`mode-${m}`}
          onClick={async () => {
            setBusy(true);
            try {
              await savePlanMode(m);
              onChosen?.(m);
            } finally {
              setBusy(false);
            }
          }}
        >
          <strong>{PLAN_MODE_LABEL[m]}</strong>
          <span class="small muted">{MODE_TEXT[m]}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Écran d'accueil du premier lancement (mode libre, 9/12) : installer, importer le pack, choisir le mode.
 * Affiché tant que le mode n'est pas choisi sur un appareil sans données ; jamais sur un appareil déjà utilisé.
 */
export function WelcomeCard({ packCount, onChosen }: { packCount: number | null; onChosen: () => void }) {
  const installed = isStandalone();
  return (
    <section class="card welcome" aria-labelledby="welcome-title" data-testid="welcome">
      <h2 id="welcome-title">Bienvenue dans GMAT Coach</h2>
      <ol class="welcome-steps">
        <li data-testid="welcome-install" data-done={installed}>
          <strong>Installer l’appli</strong>
          <span class="small muted">
            {installed ? '✓ Appli installée.' : 'Instructions dans la carte « Installer GMAT Coach » ci-dessous (ou dans l’onglet Plus).'}
          </span>
        </li>
        <li data-testid="welcome-pack" data-done={packCount !== null}>
          <strong>Importer le pack privé</strong>
          <span class="small muted">
            {packCount !== null ? (
              `✓ ${packCount.toLocaleString('fr-FR')} questions importées.`
            ) : (
              <>
                Facultatif sans plan : sans pack, l’entraîneur et les questions générées fonctionnent. <a href="#/plus">Importer (onglet Plus)</a>.
                Tu as déjà une sauvegarde ? Restaure-la au même endroit.
              </>
            )}
          </span>
        </li>
        <li>
          <strong>Choisir le mode</strong>
          <span class="small muted">Modifiable à tout moment dans Plus › Réglages.</span>
          <ModeChoice current={null} onChosen={onChosen} />
        </li>
      </ol>
    </section>
  );
}
