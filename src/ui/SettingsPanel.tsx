import { useEffect, useState } from 'preact/hooks';
import { db, getSettings, saveSettings } from '../db/db';
import { TYPES, type QType } from '../domain/books';
import { formatFr, isLocalDate } from '../domain/dates';
import { SECTIONS } from '../domain/mocks';
import { defaultSettings, PLAN_MODE_LABEL, type Settings } from '../domain/settings';
import { ModeChoice } from './Welcome';
import { onDataChanged } from './platform';
import { DRILL_LABEL, DRILL_MODULES } from '../gen/drill';
import { refreshBadge, requestBadgePermission, setBadge, type BadgeResult } from './badge';

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

const BADGE_MESSAGE: Record<BadgeResult, string> = {
  ok: 'Badge activé : il affiche le nombre de cartes « Mes règles » dues. S’il n’apparaît pas, vérifie Réglages de l’iPad › Notifications › GMAT Coach › Badges.',
  unsupported: 'Badge non pris en charge sur cet appareil (il l’est sur iPad, appli ajoutée à l’écran d’accueil).',
  denied: 'Autorisation refusée : le badge ne s’affichera pas. Tu peux la donner plus tard dans les Réglages de l’iPad › Notifications.',
  'not-allowed': 'L’iPad a refusé d’afficher le badge (autorisation manquante) : vérifie Réglages › Notifications › GMAT Coach.',
  error: 'Le badge n’a pas pu être affiché sur cet appareil.',
};

/** Badge sur l'icône (V2.2b) : désactivé par défaut ; l'activation demande l'autorisation des notifications. */
function BadgeSetting({ s, onSave }: { s: Settings; onSave: (next: Settings, what: string) => Promise<void> }) {
  const [status, setStatus] = useState<BadgeResult | null>(null);
  return (
    <div data-testid="badge-setting">
      <h3>Badge sur l’icône (iPad)</h3>
      <p class="muted small">L’iPad va demander l’autorisation des notifications ; l’appli n’en enverra aucune avant la V3.</p>
      {s.badge ? (
        <button
          class="btn"
          data-testid="badge-off"
          onClick={async () => {
            await onSave({ ...s, badge: false }, 'badge désactivé');
            await setBadge(0);
            setStatus(null);
          }}
        >
          Désactiver le badge
        </button>
      ) : (
        <button
          class="btn"
          data-testid="badge-on"
          onClick={async () => {
            const p = await requestBadgePermission();
            if (p !== 'ok') return setStatus(p);
            await onSave({ ...s, badge: true }, 'badge activé');
            setStatus(await refreshBadge());
          }}
        >
          Activer le badge
        </button>
      )}
      {status && (
        <p class="small" role="status" data-testid="badge-status">
          {BADGE_MESSAGE[status]}
        </p>
      )}
    </div>
  );
}

/**
 * Réglages : toutes les données de référence de CLAUDE.md sont modifiables ici (hypothèses réglables).
 * Chaque champ est validé et enregistré à la sortie du champ ; une valeur invalide est refusée avec la raison.
 */
export function SettingsPanel() {
  const [s, setS] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const load = async () => setS(await getSettings(await db()));
  useEffect(() => {
    void load();
    return onDataChanged(() => void load());
  }, []);
  if (!s) return null;

  const save = async (next: Settings, what: string) => {
    await saveSettings(await db(), next);
    setS(next);
    setError(null);
    setSaved(what);
  };

  /** Champ numérique : bornes, entier ou non, conversion (ex. pourcentage), règle supplémentaire. */
  const num = (
    label: string,
    value: number,
    apply: (v: number) => Settings,
    opts: { min: number; max: number; int?: boolean; scale?: number; check?: (v: number) => string | null; unit?: string; testid?: string },
  ) => {
    const scale = opts.scale ?? 1;
    return (
      <label class="field">
        <span>
          {label}
          {opts.unit ? ` (${opts.unit})` : ''}
        </span>
        <input
          type="text"
          inputMode="decimal"
          value={String(Math.round(value * scale * 100) / 100).replace('.', ',')}
          data-testid={opts.testid}
          onChange={(e) => {
            const raw = (e.target as HTMLInputElement).value.replace(',', '.').trim();
            const v = Number(raw);
            const why =
              raw === '' || !Number.isFinite(v)
                ? 'un nombre est attendu'
                : opts.int && !Number.isInteger(v)
                  ? 'un nombre entier est attendu'
                  : v < opts.min || v > opts.max
                    ? `entre ${opts.min} et ${opts.max}`
                    : opts.check?.(v) ?? null;
            if (why) {
              setError(`${label} : ${why}. Valeur non enregistrée.`);
              (e.target as HTMLInputElement).value = String(Math.round(value * scale * 100) / 100).replace('.', ',');
              return;
            }
            void save(apply(v / scale), label);
          }}
        />
      </label>
    );
  };
  const ends5 = (v: number) => (v % 10 === 5 ? null : 'un score GMAT finit par 5');
  const t = s.thresholds;

  return (
    <details class="card" data-testid="settings">
      <summary>
        <h2 class="inline">Réglages</h2>
      </summary>
      <p class="muted small">Valeurs de départ = données de CLAUDE.md. Ce sont des hypothèses réglables ; chaque champ s’enregistre à la sortie.</p>
      {error && (
        <p class="report ko small" role="alert" data-testid="settings-error">
          {error}
        </p>
      )}
      {saved && !error && (
        <p class="muted small" role="status">
          Enregistré : {saved}.
        </p>
      )}

      <h3>Mode</h3>
      <p class="muted small">
        {s.planMode === null ? 'Pas encore choisi : plan personnel par défaut. ' : ''}« Sans plan » masque les séances et jalons du plan dans
        Aujourd’hui ; tes données (tentatives, carnet, cartes) ne changent pas.
      </p>
      <ModeChoice current={s.planMode} onChosen={(m) => setSaved(`mode « ${PLAN_MODE_LABEL[m]} »`)} />

      <h3>Cibles par question</h3>
      <div class="grid-4">
        {(Object.keys(TYPES) as QType[]).map((k) =>
          num(TYPES[k].label, s.targetSec[k], (v) => ({ ...s, targetSec: { ...s.targetSec, [k]: v } }), { min: 30, max: 600, int: true, unit: 's', testid: `target-${k}` }),
        )}
        {num('Lecture RC (1re question)', s.rcReadBonusSec, (v) => ({ ...s, rcReadBonusSec: v }), { min: 0, max: 600, int: true, unit: 's' })}
        {num('Lecture MSR (1re question d’un ensemble)', s.msrReadBonusSec, (v) => ({ ...s, msrReadBonusSec: v }), { min: 0, max: 600, int: true, unit: 's' })}
        {num('Ligne au carnet au-delà de', s.slowLogSec, (v) => ({ ...s, slowLogSec: v }), { min: 30, max: 900, int: true, unit: 's' })}
      </div>

      <h3>Emploi du temps</h3>
      <div class="week-grid">
        {([1, 2, 3, 4, 5, 6, 7] as const).map((d) => (
          <div key={d} class="day-row">
            <span class="day-name">{DAYS[d - 1]}</span>
            {num(
              'Minutes GMAT',
              s.week[d].minutes,
              (v) => ({ ...s, week: { ...s.week, [d]: { ...s.week[d], minutes: v } } }),
              { min: 0, max: 600, int: true, testid: `day-${d}` },
            )}
            <label class="check small">
              <input
                type="checkbox"
                checked={s.week[d].reviewsOnly}
                onChange={(e) => void save({ ...s, week: { ...s.week, [d]: { ...s.week[d], reviewsOnly: (e.target as HTMLInputElement).checked } } }, `${DAYS[d - 1]} : révisions seulement`)}
              />
              Révisions J+3/J+10 seulement
            </label>
          </div>
        ))}
      </div>

      <h3>Jours sans GMAT</h3>
      <ul class="small">
        {s.blackout.map((d) => (
          <li key={d}>
            {formatFr(d)}{' '}
            <button class="btn link" onClick={() => void save({ ...s, blackout: s.blackout.filter((x) => x !== d) }, `jour retiré (${d})`)}>
              retirer
            </button>
          </li>
        ))}
      </ul>
      <label class="field">
        <span>Ajouter un jour</span>
        <input
          type="date"
          onChange={(e) => {
            const v = (e.target as HTMLInputElement).value;
            if (isLocalDate(v) && !s.blackout.includes(v)) void save({ ...s, blackout: [...s.blackout, v].sort() }, `jour ajouté (${v})`);
            (e.target as HTMLInputElement).value = '';
          }}
        />
      </label>

      <h3>Seuils de décision</h3>
      <div class="grid-4">
        {num('Mock 1 : A probable dès', t.mock1.scenarioA, (v) => ({ ...s, thresholds: { ...t, mock1: { ...t.mock1, scenarioA: v } } }), {
          min: 215, max: 805, int: true, check: (v) => ends5(v) ?? (v <= t.mock1.keepFeb ? `au-dessus de ${t.mock1.keepFeb}` : null), testid: 'th-m1-a',
        })}
        {num('Mock 1 : garder le 6 févr. dès', t.mock1.keepFeb, (v) => ({ ...s, thresholds: { ...t, mock1: { ...t.mock1, keepFeb: v } } }), {
          min: 215, max: 805, int: true, check: (v) => ends5(v) ?? (v >= t.mock1.scenarioA ? `sous ${t.mock1.scenarioA}` : null),
        })}
        {num('Mock 2 : test le 9 janv. dès', t.mock2.test, (v) => ({ ...s, thresholds: { ...t, mock2: { ...t.mock2, test: v } } }), {
          min: 215, max: 805, int: true, check: (v) => ends5(v) ?? (v <= t.mock2.safety ? `au-dessus de ${t.mock2.safety}` : null),
        })}
        {num('Mock 2 : « A sécurité » dès', t.mock2.safety, (v) => ({ ...s, thresholds: { ...t, mock2: { ...t.mock2, safety: v } } }), {
          min: 215, max: 805, int: true, check: (v) => ends5(v) ?? (v >= t.mock2.test ? `sous ${t.mock2.test}` : null),
        })}
        {num('Progression minimale mock 1 → 2', t.minProgress, (v) => ({ ...s, thresholds: { ...t, minProgress: v } }), { min: 0, max: 200, int: true, unit: 'points' })}
        {num('Section « très en dessous »', t.weakSectionGap, (v) => ({ ...s, thresholds: { ...t, weakSectionGap: v } }), { min: 1, max: 30, int: true, unit: 'points' })}
        {num('Écart déclenchant la part du temps', t.sectionGapForShift, (v) => ({ ...s, thresholds: { ...t, sectionGapForShift: v } }), { min: 0, max: 30, int: true, unit: 'points' })}
        {num('Transfert de part du temps', t.shareShift, (v) => ({ ...s, thresholds: { ...t, shareShift: v } }), { min: 0, max: 50, scale: 100, unit: 'points de %' })}
      </div>

      <h3>Moteur de recommandation (hypothèses)</h3>
      <p class="muted small">
        Faiblesse = taux d’erreur pondéré par l’ancienneté (demi-vie), sur la notion d’index dès le minimum de tentatives, sinon la famille. Renfort
        sur ton temps libre, jamais sur le plan.
      </p>
      <div class="grid-4">
        {(() => {
          const r = s.reco;
          const set = (patch: Partial<typeof r>) => ({ ...s, reco: { ...r, ...patch } });
          return (
            <>
              {num('Demi-vie', r.halfLifeDays, (v) => set({ halfLifeDays: v }), { min: 1, max: 90, int: true, unit: 'jours', testid: 'reco-halflife' })}
              {num('« Juste au hasard » compte', r.guessWeight, (v) => set({ guessWeight: v }), { min: 0, max: 1, unit: 'erreur' })}
              {num('« Juste mais lent » compte', r.slowWeight, (v) => set({ slowWeight: v }), { min: 0, max: 1, unit: 'erreur' })}
              {num('Pénalité au-delà de', r.slowFactor, (v) => set({ slowFactor: v }), { min: 1, max: 5, unit: '× la cible' })}
              {num('Pénalité de lenteur', r.slowPenalty, (v) => set({ slowPenalty: v }), { min: 0, max: 1, unit: 'erreur' })}
              {num('Tentatives minimum', r.minAttempts, (v) => set({ minAttempts: v }), { min: 1, max: 50, int: true })}
              {num('Faible à partir de', r.threshold, (v) => set({ threshold: v }), { min: 1, max: 100, scale: 100, unit: '%', testid: 'reco-threshold' })}
              {num('Ou au-dessus de ma moyenne de', r.aboveAverage, (v) => set({ aboveAverage: v }), { min: 1, max: 100, scale: 100, unit: 'points' })}
              {num('Renfort : part max. de la séance', r.renfortShare, (v) => set({ renfortShare: v }), { min: 1, max: 100, scale: 100, unit: '%' })}
              {num('Renfort minimum', r.minRenfortMinutes, (v) => set({ minRenfortMinutes: v }), { min: 1, max: 60, int: true, unit: 'min' })}
            </>
          );
        })()}
      </div>

      <h3>Règle 70/50</h3>
      <div class="grid-4">
        {num('Niveau suivant dès', s.rules.levelUp, (v) => ({ ...s, rules: { ...s.rules, levelUp: v } }), {
          min: 1, max: 100, scale: 100, unit: '%', check: (v) => (v / 100 <= s.rules.backToCourse ? 'au-dessus du seuil de retour au cours' : null),
        })}
        {num('Retour au cours sous', s.rules.backToCourse, (v) => ({ ...s, rules: { ...s.rules, backToCourse: v } }), {
          min: 0, max: 99, scale: 100, unit: '%', check: (v) => (v / 100 >= s.rules.levelUp ? 'sous le seuil de niveau suivant' : null),
        })}
        {num('Séances consécutives pour monter', s.rules.levelUpSessions, (v) => ({ ...s, rules: { ...s.rules, levelUpSessions: v } }), { min: 1, max: 5, int: true })}
        {num('Questions minimum par séance', s.rules.minQuestionsForRule, (v) => ({ ...s, rules: { ...s.rules, minQuestionsForRule: v } }), { min: 1, max: 30, int: true })}
      </div>

      <h3>Niveaux des générateurs et de l’entraîneur</h3>
      <p class="muted small">
        Niveau courant de 1 à 5 : à reporter ici depuis l’entraîneur d’origine. Les générateurs suivent ensuite la règle 70/50 ; l’entraîneur, sa
        propre règle (3 bonnes réponses dans le temps → +1, une erreur → −1).
      </p>
      <div class="grid-4">
        {(['TA', 'GI', 'MSR', 'DS', 'TPA'] as QType[]).map((k) =>
          num(`${TYPES[k].label} (générateur)`, s.genLevels[k] ?? 1, (v) => ({ ...s, genLevels: { ...s.genLevels, [k]: v } }), { min: 1, max: 5, int: true, testid: `gen-level-${k}` }),
        )}
        {DRILL_MODULES.map((m) =>
          num(DRILL_LABEL[m], s.drill.levels[m] ?? 1, (v) => ({ ...s, drill: { ...s.drill, levels: { ...s.drill.levels, [m]: v }, streaks: { ...s.drill.streaks, [m]: 0 } } }), {
            min: 1,
            max: 5,
            int: true,
            testid: `drill-level-${m}`,
          }),
        )}
      </div>

      <BadgeSetting s={s} onSave={save} />

      <h3>Mes règles (répétition espacée)</h3>
      <p class="muted small">Intervalle de chaque boîte, en jours : « Je savais » fait passer à la boîte suivante, « À revoir » renvoie à la boîte 1.</p>
      <div class="grid-4">
        {s.cardIntervals.map((v, k) =>
          num(`Boîte ${k + 1}`, v, (x) => ({ ...s, cardIntervals: s.cardIntervals.map((y, j) => (j === k ? x : y)) }), {
            min: 1,
            max: 365,
            int: true,
            unit: 'j',
            testid: `card-interval-${k + 1}`,
            check: (x) => (k > 0 && x < s.cardIntervals[k - 1]! ? 'pas plus court que la boîte précédente' : k < s.cardIntervals.length - 1 && x > s.cardIntervals[k + 1]! ? 'pas plus long que la boîte suivante' : null),
          }),
        )}
      </div>

      <h3>Divers</h3>
      <div class="grid-4">
        {num('Rappel d’export après', s.exportReminderDays, (v) => ({ ...s, exportReminderDays: v }), { min: 1, max: 60, int: true, unit: 'jours' })}
      </div>
      <p class="muted small">
        Part du temps actuelle : {SECTIONS.map((x) => `${x.label} ${Math.round(s.timeShare[x.section] * 100)} %`).join(' · ')} (ajustée par les
        décisions de mock).
      </p>
      <button
        class="btn"
        onClick={() => {
          if (!window.confirm('Revenir à toutes les valeurs par défaut ? (Le mode, la part du temps, « École prioritaire (deadline 15 janv.) » et la date du dernier export sont conservés.)')) return;
          const d = defaultSettings();
          void save({ ...d, planMode: s.planMode, timeShare: s.timeShare, schoolPriority: s.schoolPriority, lastExportAt: s.lastExportAt }, 'valeurs par défaut');
        }}
      >
        Revenir aux valeurs par défaut
      </button>
    </details>
  );
}
