import { useCallback, useEffect, useState } from 'preact/hooks';
import { db, doneMap, getAttempts, getCatalog, getLogEntries, getPlanState, getSettings, savePlanState, syncLogDb } from '../db/db';
import { dueReviews, reviewDaysFrom, type DueReview } from '../domain/log';
import { getDecisions, getMocks } from '../db/db';
import { latestMock, strongestWeakest, type Decision } from '../domain/mocks';
import { today as todayLocal } from '../domain/dates';
import { buildPlan, type PlanContext, type PlanResult, type PlanState } from '../domain/schedule';

export interface PlanData {
  ctx: PlanContext;
  plan: PlanResult;
  /** Révisions J+3 / J+10 dues (retards compris), de la plus ancienne à la plus récente. */
  due: DueReview[];
  /** Décisions de mock en attente de validation. */
  pendingDecisions: Decision[];
}

/** Charge réglages, catalogue et état du plan, puis calcule le plan du jour. */
export function usePlan() {
  const [data, setData] = useState<PlanData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await db();
      await syncLogDb(d, await getSettings(d));
      const [settings, catalog, state, attempts, entries, mocks, decisions] = await Promise.all([
        getSettings(d),
        getCatalog(d),
        getPlanState(d),
        getAttempts(d),
        getLogEntries(d),
        getMocks(d),
        getDecisions(d),
      ]);
      const last = latestMock(mocks);
      const sw = last ? strongestWeakest(last) : null;
      const ctx: PlanContext = {
        today: todayLocal(new Date(), settings.timeZone),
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
      });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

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

  return { data, error, update };
}
