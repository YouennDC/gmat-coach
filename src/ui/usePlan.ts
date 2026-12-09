import { useCallback, useEffect, useState } from 'preact/hooks';
import { db, doneMap, getAttempts, getCatalog, getLogEntries, getPlanState, getSettings, savePlanState, syncLogDb } from '../db/db';
import { dueReviews, reviewDaysFrom, type DueReview } from '../domain/log';
import { getDecisions, getFlags, getMocks, questionInfo } from '../db/db';
import { excludedIds } from '../domain/flags';
import { weakFamiliesOf, weakness, weakestType, type NotionInfo, type Weakness } from '../domain/weakness';
import type { Attempt } from '../domain/session';
import { latestMock, strongestWeakest, type Decision } from '../domain/mocks';
import { today as todayLocal } from '../domain/dates';
import { buildPlan, type PlanContext, type PlanResult, type PlanState } from '../domain/schedule';
import { resolvePlanMode, type PlanMode } from '../domain/settings';

export interface PlanData {
  ctx: PlanContext;
  plan: PlanResult;
  /** Révisions J+3 / J+10 dues (retards compris), de la plus ancienne à la plus récente. */
  due: DueReview[];
  /** Décisions de mock en attente de validation. */
  pendingDecisions: Decision[];
  /** Moteur de recommandation (V2.3) : faiblesses, et ce qu'il faut pour composer un renfort. */
  reco: { weakness: Weakness; infoOf: (ref: string) => NotionInfo | undefined; attempts: Attempt[]; excluded: Set<string> };
  /** Mode libre (9/12) : mode effectif, et `ask` si le choix reste à faire (premier lancement). */
  planMode: { mode: PlanMode; ask: boolean };
}

/** Charge réglages, catalogue et état du plan, puis calcule le plan du jour. */
export function usePlan() {
  const [data, setData] = useState<PlanData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await db();
      await syncLogDb(d, await getSettings(d));
      const [settings, catalog, state, attempts, entries, mocks, decisions, flags, info, drillCount, storedPlan] = await Promise.all([
        getSettings(d),
        getCatalog(d),
        getPlanState(d),
        getAttempts(d),
        getLogEntries(d),
        getMocks(d),
        getDecisions(d),
        getFlags(d),
        questionInfo(d),
        d.count('drills'),
        d.get('plan', 'plan'),
      ]);
      // Mode libre (9/12) : un appareil qui a déjà des données garde le plan personnel sans rien demander.
      const hasData = attempts.length > 0 || entries.length > 0 || mocks.length > 0 || drillCount > 0 || storedPlan !== undefined;
      const planMode = resolvePlanMode(settings.planMode, hasData);
      const last = latestMock(mocks);
      const sw = last ? strongestWeakest(last) : null;
      // Moteur de recommandation (V2.3) : familles faibles (S3, coupe n° 1) et type le plus faible (S7-A).
      const today = todayLocal(new Date(), settings.timeZone);
      const excluded = excludedIds(flags);
      const w = weakness(attempts, excluded, info, today, settings.reco);
      const ctx: PlanContext = {
        weakFamilies: weakFamiliesOf(w),
        weakestType: weakestType(attempts, excluded, today, settings.reco)?.type ?? null,
        today,
        settings,
        catalog,
        state,
        done: doneMap(attempts),
        reviewDays: reviewDaysFrom(entries, todayLocal(new Date(), settings.timeZone)),
        strongestSection: sw?.strongest ?? null,
        weakestSection: sw?.weakest ?? null,
      };
      setData({
        ctx,
        plan: buildPlan(ctx),
        due: dueReviews(entries, ctx.today, settings),
        pendingDecisions: decisions.filter((x) => x.status === 'pending'),
        reco: { weakness: w, infoOf: info, attempts, excluded },
        planMode,
      });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  // Jamais de chargement infini : au-delà de SLOW_MS sans réponse, on le dit (avec « Réessayer »).
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (data || error) return setSlow(false);
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [data, error]);

  useEffect(() => {
    void load();
    // Recalcule quand l'app revient au premier plan (changement de jour, autre onglet).
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  const update = useCallback(
    async (next: PlanState) => {
      await savePlanState(await db(), next);
      await load();
    },
    [load],
  );

  return { data, error, slow, update, reload: load };
}

/** Délai au-delà duquel le chargement d'Aujourd'hui est signalé comme anormal. */
const SLOW_MS = 8000;
