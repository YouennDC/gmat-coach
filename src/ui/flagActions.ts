// « Question douteuse » (V2.1e) : actions partagées par le lecteur, les résultats, l'entraîneur et Plus.

import { db, eraseRecord, getFlags, getSession, getSessionAttempts, getSettings, putFlag, saveSession, saveSettings, setLogDoubtful } from '../db/db';
import { excludedIds, flagIdFor, type Flag, type FlagKind } from '../domain/flags';
import { genGroupsOf, isGenerated, summarize } from '../domain/session';
import type { DrillRecord } from '../domain/drills';
import { answerText, expectedText, questionText } from '../gen/describe';
import type { DrillQuestion } from '../gen/drill';
import type { GenResponse, GeneratedQuestion } from '../gen/index';

/** Recalcule score et groupes d'une séance terminée sans ses questions douteuses. */
export async function recomputeSession(sessionId: string): Promise<void> {
  const d = await db();
  const rec = await getSession(d, sessionId);
  if (!rec || rec.state !== 'done' || !rec.result) return;
  const excluded = excludedIds(await getFlags(d));
  const all = await getSessionAttempts(d, sessionId);
  const kept = all.filter((a) => !excluded.has(a.id));
  const genKept = kept.filter(isGenerated);
  await saveSession(d, {
    ...rec,
    result: { ...rec.result, ...summarize(kept), genGroups: genGroupsOf(genKept), excluded: all.length - kept.length },
    updatedAt: new Date().toISOString(),
  });
}

/** Marque une question générée (TA, GI, MSR) : avant de répondre (passée) ou après (tentative exclue). */
export async function flagGenerated(opts: {
  q: GeneratedQuestion;
  sessionId: string;
  index: number;
  attemptId: string | null;
  response: GenResponse | null;
}): Promise<Flag> {
  const d = await db();
  const now = new Date().toISOString();
  const flag: Flag = {
    id: flagIdFor({ attemptId: opts.attemptId, sessionId: opts.sessionId, index: opts.index }),
    ref: opts.q.id,
    kind: opts.q.kind as FlagKind,
    attemptId: opts.attemptId,
    drillId: null,
    sessionId: opts.sessionId,
    skipped: !opts.attemptId,
    myAnswer: answerText(opts.q, opts.response),
    expected: expectedText(opts.q),
    question: questionText(opts.q),
    at: now,
    updatedAt: now,
  };
  await putFlag(d, flag);
  if (opts.attemptId) {
    await setLogDoubtful(d, opts.attemptId, true);
    await recomputeSession(opts.sessionId);
  }
  return flag;
}

/** Marque une question de l'entraîneur ; si c'était la dernière réponse du module, son effet sur le niveau est annulé. */
export async function flagDrill(q: DrillQuestion, record: DrillRecord | null, given: string): Promise<Flag> {
  const d = await db();
  const now = new Date().toISOString();
  const flag: Flag = {
    id: record ? flagIdFor({ drillId: record.id }) : `flag:skip:${q.id}:${now}`,
    ref: q.id,
    kind: 'DRILL',
    attemptId: null,
    drillId: record?.id ?? null,
    sessionId: record?.runId ?? null,
    skipped: !record,
    myAnswer: given,
    expected: expectedText(q),
    question: questionText(q),
    at: now,
    updatedAt: now,
  };
  await putFlag(d, flag);
  if (record && record.levelAfter !== record.levelBefore) {
    const s = await getSettings(d);
    if (s.drill.levels[record.module] === record.levelAfter) {
      await saveSettings(d, {
        ...s,
        drill: { ...s.drill, levels: { ...s.drill.levels, [record.module]: record.levelBefore }, streaks: { ...s.drill.streaks, [record.module]: 0 } },
      });
    }
  }
  return flag;
}

/** « Retirer » : la question revient dans les statistiques (l'effet déjà annulé sur un niveau n'est pas rejoué). */
export async function unflag(flag: Flag): Promise<void> {
  const d = await db();
  await eraseRecord(d, 'flags', flag.id);
  if (flag.attemptId) {
    await setLogDoubtful(d, flag.attemptId, false);
    if (flag.sessionId) await recomputeSession(flag.sessionId);
  }
}

/** Copie dans le presse-papiers (geste utilisateur requis) ; repli par sélection si l'API manque. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
