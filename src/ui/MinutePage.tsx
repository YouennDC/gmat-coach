// Mode Minute (V2.2b) : micro-séances au téléphone (#/minute, raccourcis #/minute/calc, /regles, /ta).
// Carte « Mes règles » due → calcul mental (module le plus faible) → 1 question générée (TA / GI).
// Reprise instantanée de l'élément en cours ; sortie à tout moment, sans perte ni écran de fin.

import { useEffect, useRef, useState } from 'preact/hooks';
import {
  addAttempt,
  addDrill,
  addMinute,
  db,
  getCards,
  getDrills,
  getFlags,
  getLogEntries,
  getMinuteState,
  getMinutes,
  getSettings,
  putCard,
  saveMinuteState,
  saveSettings,
} from '../db/db';
import { localDateOf, today as todayLocal } from '../domain/dates';
import { getAttempts, questionInfo } from '../db/db';
import { VARIANT_MODULES } from '../domain/learning';
import { weakness } from '../domain/weakness';
import type { DrillModule } from '../gen/drill';
import { applyAnswer, type DrillRecord } from '../domain/drills';
import { excludedIds } from '../domain/flags';
import { reviewCard, ruleCards, type RuleCard } from '../domain/learning';
import {
  MINUTE_TARGET_SEC,
  afterItem,
  minuteTotals,
  minutesLabel,
  nextKind,
  weakestModule,
  type MinuteFocus,
  type MinuteKind,
  type MinuteState,
} from '../domain/minute';
import { levelDiff, statusOf, uuid, type Attempt } from '../domain/session';
import type { Settings } from '../domain/settings';
import { DRILL_LABEL, fmt, generateDrill, isRight, parseAnswer, plainText, regenerateDrill, type DrillQuestion } from '../gen/drill';
import { putLogEntry, setLogDoubtful, syncLogDb } from '../db/db';
import { formatFr } from '../domain/dates';
import { applyDrillReview, dueReviews, entryLabel, type LogEntry } from '../domain/log';
import { minuteReviews } from '../domain/minute';
import { ficheCards, type FicheCard } from '../domain/fiches';
import { FICHES } from '../content/fiches';
import { FicheCardView } from './FichesViews';
import { generate, gradeGenerated, isComplete, regenerate, type GenResponse, type GeneratedQuestion } from '../gen/index';
import { freshSeed } from '../gen/rng';
import { refreshBadge } from './badge';
import { MathText } from './DrillPage';
import { flagDrill, flagGenerated } from './flagActions';
import { GenView } from './GenView';

const focusOf = (): MinuteFocus => {
  const m = /^#\/minute\/(calc|regles|ta)/.exec(location.hash);
  return (m?.[1] as MinuteFocus) ?? null;
};

type Item =
  | { kind: 'card'; ref: string; card: RuleCard }
  | { kind: 'fiche'; ref: string; fc: FicheCard }
  | { kind: 'drill'; ref: string; q: DrillQuestion; why: string }
  | { kind: 'gen'; ref: string; q: GeneratedQuestion }
  // Révision J+3 / J+10 due (décision du 7/12) : erreur de l'entraîneur ou question générée, rejouée à l'identique.
  | { kind: 'review'; ref: string; entry: LogEntry; step: string; sub: 'drill'; q: DrillQuestion }
  | { kind: 'review'; ref: string; entry: LogEntry; step: string; sub: 'gen'; q: GeneratedQuestion };

/** Révision due rejouable (version du générateur toujours prise en charge), sinon null. */
function reviewItem(r: { ref: string; entry: LogEntry; step: string }): Item | null {
  try {
    return r.ref.startsWith('gen:drill:')
      ? { kind: 'review', ref: r.ref, entry: r.entry, step: r.step, sub: 'drill', q: regenerateDrill(r.ref) }
      : { kind: 'review', ref: r.ref, entry: r.entry, step: r.step, sub: 'gen', q: regenerate(r.ref) };
  } catch {
    return null;
  }
}

interface Ctx {
  /** Notion à renforcer (V2.3) quand l'entraîneur ou un générateur la couvre : visée en priorité. */
  target: { label: string; modules: DrillModule[] | null; gen: 'TA' | 'GI' | null } | null;
  settings: Settings;
  cards: RuleCard[];
  /** Cartes « Fiches » dues. */
  fiches: FicheCard[];
  /** Révisions dues jouables ici (entraîneur, générées), dans l'ordre de « À revoir ». */
  reviews: Array<{ ref: string; entry: LogEntry; step: string }>;
  drills: DrillRecord[];
  excluded: Set<string>;
  totals: { today: number; week: number };
  state: MinuteState;
}

export function MinutePage() {
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [item, setItem] = useState<Item | null>(null);
  const [input, setInput] = useState('');
  const [genResp, setGenResp] = useState<GenResponse | null>(null);
  const [shown, setShown] = useState(false);
  const [fb, setFb] = useState<{ ok: boolean; seconds: number; record?: DrillRecord; attemptId?: string } | null>(null);
  const [flagged, setFlagged] = useState(false);
  const [format, setFormat] = useState(false);
  const [, tick] = useState(0);
  const focus = useRef(focusOf());
  /** Début de l'élément (en tenant compte du temps déjà passé avant une reprise). */
  const t0 = useRef(performance.now());
  /** Temps passé pendant cette visite (bandeau « 2 min faites »). */
  const visit = useRef({ done: 0 });

  const elapsed = () => (performance.now() - t0.current) / 1000;

  /** Construit l'élément depuis l'état (reprise) ou en choisit un nouveau selon l'ordre de choix. */
  const pick = async (c: Ctx, resume: boolean): Promise<void> => {
    const d = await db();
    const today = todayLocal(new Date(), c.settings.timeZone);
    let st = c.state;
    let it: Item | null = null;
    // Reprise seulement si l'élément en cours correspond au raccourci utilisé (sinon le raccourci l'emporte).
    const wanted: Record<Exclude<MinuteFocus, null>, MinuteKind> = { calc: 'drill', ta: 'gen', regles: 'card' };
    const matches = !focus.current || st.current?.kind === wanted[focus.current];
    if (resume && st.current && matches) {
      try {
        const cur = st.current;
        if (cur.kind === 'card') {
          const card = c.cards.find((x) => x.card.id === cur.ref);
          if (card) it = { kind: 'card', ref: cur.ref, card };
        } else if (cur.kind === 'fiche') {
          const fc = c.fiches.find((x) => x.fiche.id === cur.ref);
          if (fc) it = { kind: 'fiche', ref: cur.ref, fc };
        } else if (cur.kind === 'review') {
          const r = c.reviews.find((x) => x.ref === cur.ref);
          it = r ? reviewItem(r) : null; // révision faite entre-temps (autre appareil) : élément suivant
        } else if (cur.kind === 'drill') {
          const q = regenerateDrill(cur.ref);
          it = { kind: 'drill', ref: cur.ref, q, why: DRILL_LABEL[q.module] };
        } else {
          it = { kind: 'gen', ref: cur.ref, q: regenerate(cur.ref) };
        }
        if (it) t0.current = performance.now() - cur.elapsed * 1000;
      } catch {
        it = null;
      }
    }
    if (!it) {
      const kind: MinuteKind = nextKind(st, c.cards.length, focus.current, c.fiches.length, c.reviews.length);
      const card = c.cards[0];
      const fc = c.fiches[0];
      const rev = c.reviews[0];
      it =
        kind === 'card' && card
          ? { kind: 'card', ref: card.card.id, card }
          : kind === 'fiche' && fc
            ? { kind: 'fiche', ref: fc.fiche.id, fc }
            : kind === 'review' && rev
              ? reviewItem(rev)
              : null;
      if (it) {
        // carte, fiche ou révision due
      } else if (kind === 'gen') {
        const type = focus.current === 'ta' ? 'TA' : (c.target?.gen ?? st.nextGen);
        const q = generate(type, c.settings.genLevels[type] ?? 1, freshSeed());
        it = { kind: 'gen', ref: q.id, q };
        if (focus.current === 'ta') focus.current = null; // « Une TA » : une seule, puis l'ordre habituel
      } else {
        // Notion à renforcer couverte par l'entraîneur : ses modules d'abord ; sinon le module le plus faible.
        const pool = c.target?.modules ?? c.settings.drill.selected;
        const w = weakestModule(c.drills, c.excluded, today, pool, st.rotation);
        const q = generateDrill(w.module, c.settings.drill.levels[w.module] ?? 1, freshSeed())!;
        it = {
          kind: 'drill',
          ref: q.id,
          q,
          why: c.target?.modules
            ? `${DRILL_LABEL[w.module]} · notion à renforcer : ${c.target.label}`
            : w.why === 'weak'
              ? `${DRILL_LABEL[w.module]} · module le plus faible (${Math.round((w.rate ?? 0) * 100)} % d’erreurs)`
              : `${DRILL_LABEL[w.module]} · rotation`,
        };
        if (w.why === 'rotation') st = { ...st, rotation: st.rotation + 1 };
      }
      t0.current = performance.now();
      st = { ...st, current: { kind: it.kind, ref: it.ref, elapsed: 0 } };
      await saveMinuteState(d, st);
    }
    setCtx({ ...c, state: st });
    setItem(it);
    setInput('');
    setGenResp(null);
    setShown(false);
    setFb(null);
    setFlagged(false);
    setFormat(false);
  };

  const load = async (resume: boolean) => {
    const d = await db();
    const [settings, entries, cards, drills, flags, minutes, state, attempts, info] = await Promise.all([
      getSettings(d),
      getLogEntries(d),
      getCards(d),
      getDrills(d),
      getFlags(d),
      getMinutes(d),
      getMinuteState(d),
      getAttempts(d),
      questionInfo(d),
    ]);
    const today = todayLocal(new Date(), settings.timeZone);
    const excluded = excludedIds(flags);
    // Notion la plus faible (V2.3) : visée si un module de l'entraîneur ou un générateur TA / GI la couvre.
    const u = weakness(attempts, excluded, info, today, settings.reco).weak[0];
    // Les modules de la notion sont visés même s'ils ne sont pas cochés dans l'entraîneur (c'est le renfort).
    const mods = u && u.level !== 'generated' ? (VARIANT_MODULES[u.family] ?? null) : null;
    const gen = u?.level === 'generated' && (u.family === 'TA' || u.family === 'GI') ? (u.family as 'TA' | 'GI') : null;
    const target = u && (mods?.length || gen) ? { label: u.label, modules: mods?.length ? mods : null, gen } : null;
    // Révisions dues jouables ici : entraîneur et générées, pas les officielles (décision du 7/12) ; versions périmées écartées.
    const reviews = minuteReviews(dueReviews(entries, today, settings))
      .map((r) => ({ ref: r.ref, entry: r.entry, step: r.step }))
      .filter((r) => reviewItem(r) !== null);
    const c: Ctx = {
      target,
      settings,
      cards: ruleCards(entries, cards, today).due,
      fiches: ficheCards(FICHES, cards, today).due,
      reviews,
      drills,
      excluded,
      totals: minuteTotals(minutes, today),
      state,
    };
    await pick(c, resume);
  };

  /** Sauvegarde le temps passé sur l'élément en cours (sortie, arrière-plan) : rien n'est perdu. */
  const persistElapsed = async () => {
    if (!ctx?.state.current) return;
    await saveMinuteState(await db(), { ...ctx.state, current: { ...ctx.state.current, elapsed: Math.round(elapsed()) } });
  };

  useEffect(() => {
    void load(true);
    const t = setInterval(() => tick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') void persistElapsed();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  });

  if (!ctx || !item) return <p class="muted">Chargement…</p>;
  const s = ctx.settings;

  /** Élément terminé : temps compté, enchaînement, élément suivant. */
  const complete = async (seconds: number) => {
    const d = await db();
    const now = new Date();
    await addMinute(d, { id: uuid(), at: now.toISOString(), localDate: localDateOf(now, s.timeZone), kind: item.kind, seconds: Math.round(seconds), ref: item.ref });
    visit.current.done += seconds;
    const st = afterItem(ctx.state, item.kind);
    await saveMinuteState(d, st);
    if (item.kind === 'card') await refreshBadge();
    await load(false);
  };

  const exit = async () => {
    await persistElapsed();
    location.hash = '#/aujourdhui';
  };

  const answerCard = async (knew: boolean) => {
    if (item.kind !== 'card') return;
    const secs = elapsed();
    await putCard(await db(), reviewCard(item.card.card, knew, todayLocal(new Date(), s.timeZone), s.cardIntervals));
    await complete(secs);
  };

  const answerFiche = async (knew: boolean) => {
    if (item.kind !== 'fiche') return;
    const secs = elapsed();
    await putCard(await db(), reviewCard(item.fc.card, knew, todayLocal(new Date(), s.timeZone), s.cardIntervals));
    await complete(secs);
  };

  /** Question de l'entraîneur affichée : calcul mental, ou révision due d'une erreur de l'entraîneur. */
  const drillQ = item.kind === 'drill' ? item.q : item.kind === 'review' && item.sub === 'drill' ? item.q : null;
  const genQ = item.kind === 'gen' ? item.q : item.kind === 'review' && item.sub === 'gen' ? item.q : null;
  const isReview = item.kind === 'review';

  const submitDrill = async (skip = false) => {
    if (!drillQ || fb) return;
    const x = skip ? Number.NaN : parseAnswer(input);
    if (!skip && !Number.isFinite(x)) return setFormat(true);
    const q = drillQ;
    const seconds = Math.round(elapsed() * 10) / 10;
    const ok = !skip && isRight(q, x);
    const d = await db();
    const cur = await getSettings(d);
    const before = cur.drill.levels[q.module] ?? 1;
    // Révision : mêmes règles que dans une séance (niveau de l'entraîneur inchangé).
    const progress = isReview
      ? { levels: cur.drill.levels, streaks: cur.drill.streaks }
      : applyAnswer({ levels: cur.drill.levels, streaks: cur.drill.streaks }, q.module, ok, seconds, q.target);
    const now = new Date();
    const rec: DrillRecord = {
      id: uuid(),
      ref: q.id,
      module: q.module,
      sub: q.sub,
      level: q.level,
      at: now.toISOString(),
      localDate: localDateOf(now, s.timeZone),
      given: skip ? '(passé)' : input.trim(),
      correct: ok,
      seconds,
      target: q.target,
      mode: isReview ? 'review' : 'minute',
      runId: `minute:${localDateOf(now, s.timeZone)}`,
      retry: false,
      levelBefore: before,
      levelAfter: progress.levels[q.module] ?? before,
    };
    await addDrill(d, rec);
    if (isReview) {
      const info = { moduleLabel: DRILL_LABEL[q.module], sub: q.sub, question: plainText(q.text), expected: q.display };
      for (const e of applyDrillReview(await getLogEntries(d), rec, info, now)) await putLogEntry(d, e, now);
    } else {
      await saveSettings(d, { ...cur, drill: { ...cur.drill, ...progress } });
    }
    setFormat(false);
    setFb({ ok, seconds, record: rec });
  };

  const submitGen = async () => {
    if (!genQ || fb || !isComplete(genQ, genResp)) return;
    const q = genQ;
    const seconds = Math.round(elapsed() * 10) / 10;
    const ok = gradeGenerated(q, genResp!);
    const target = s.targetSec[q.kind] ?? 135;
    const now = new Date();
    const localDate = localDateOf(now, s.timeZone);
    const a: Attempt = {
      id: uuid(),
      questionId: q.id,
      ref: q.id,
      source: 'generated',
      level: q.level,
      response: genResp!,
      sessionId: `minute:${localDate}`,
      at: now.toISOString(),
      localDate,
      answer: null,
      correct: ok,
      guessed: false,
      seconds,
      targetSec: target,
      status: statusOf(ok, false, seconds, target),
      type: q.kind,
      diff: levelDiff(q.level),
    };
    const d = await db();
    await addAttempt(d, a);
    // Révision due : le carnet coche l'étape (juste) ou relance le cycle (raté), comme après une séance.
    if (isReview) await syncLogDb(d, s);
    setFb({ ok, seconds, attemptId: a.id });
  };

  const markDoubtful = async () => {
    if (!fb) return;
    if (drillQ && fb.record) await flagDrill(drillQ, fb.record, fb.record.given);
    if (genQ && fb.attemptId)
      await flagGenerated({ q: genQ, sessionId: `minute:${todayLocal(new Date(), s.timeZone)}`, index: 0, attemptId: fb.attemptId, response: genResp });
    if (isReview && genQ && fb.attemptId) await setLogDoubtful(await db(), fb.attemptId, true);
    setFlagged(true);
  };

  const visitSecs = visit.current.done + (fb ? 0 : elapsed());
  const twoDone = visitSecs >= MINUTE_TARGET_SEC;

  return (
    <div class="minute" data-testid="minute">
      <div class="minute-head">
        <span class="small muted" data-testid="minute-totals">
          Grappillé : {minutesLabel(ctx.totals.today)} aujourd’hui · {minutesLabel(ctx.totals.week)} cette semaine
        </span>
        <button class="btn" data-testid="minute-exit" onClick={() => void exit()}>
          Sortir
        </button>
      </div>
      {twoDone && (
        <p class="small notice" data-testid="minute-done">
          2 min faites. Tu peux continuer ou sortir : rien n’est perdu.
        </p>
      )}

      {item.kind === 'card' && (
        <section class="card rule-card" data-testid="minute-card">
          <p class="small muted">Mes règles · carte due · boîte {item.card.card.box}</p>
          <h2>Ce qui a cassé</h2>
          <p>{item.card.entry.broke || `${item.card.entry.result} · ${item.card.entry.notion}`}</p>
          {shown ? (
            <>
              <h2>Ma règle</h2>
              <p class="rule-back">{item.card.entry.rule}</p>
              <div class="answer-actions">
                <button class="btn grow" onClick={() => void answerCard(false)}>
                  À revoir
                </button>
                <button class="btn primary grow" onClick={() => void answerCard(true)}>
                  Je savais
                </button>
              </div>
            </>
          ) : (
            <button class="btn primary wide" onClick={() => setShown(true)}>
              Voir ma règle
            </button>
          )}
        </section>
      )}

      {item.kind === 'fiche' && <FicheCardView key={item.ref} fc={item.fc} header={`Fiches · carte due · ${item.fc.fiche.id} · boîte ${item.fc.card.box}`} onAnswer={answerFiche} />}

      {item.kind === 'review' && (
        <p class="small notice" data-testid="minute-review">
          Révision {item.step} due · {entryLabel(item.entry)} · erreur du {formatFr(item.entry.date, false)}. Juste : étape cochée ; raté : cycle relancé.
        </p>
      )}

      {drillQ && (
        <section class="card" data-testid="minute-drill">
          <p class="small muted">
            {item.kind === 'drill' ? `Calcul mental · ${item.why}` : 'Entraîneur · rejouée depuis sa graine'} · niveau {drillQ.level}/5 · cible {drillQ.target} s
          </p>
          <p class={`drill-q ${drillQ.long ? 'long' : ''}`} data-testid="drill-q" data-drill-id={drillQ.id}>
            <MathText text={drillQ.text} />
          </p>
          {drillQ.hint && <p class="small muted">({drillQ.hint})</p>}
          {fb && (
            <div class={`report ${fb.ok ? 'ok' : 'ko'}`} data-testid="drill-feedback">
              <strong>{fb.ok ? 'Juste' : 'Faux'}</strong> — réponse : <strong>{drillQ.display}</strong> · {fmt(fb.seconds)} s
              <p class="drill-exp">{drillQ.explanation}</p>
            </div>
          )}
          <form
            class="drill-answer"
            onSubmit={(e) => {
              e.preventDefault();
              if (fb) void complete(fb.seconds);
              else void submitDrill();
            }}
          >
            <input
              class="drill-input"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label="Ta réponse"
              data-testid="drill-input"
              value={input}
              disabled={!!fb}
              onInput={(e) => setInput((e.target as HTMLInputElement).value)}
            />
            {format && <p class="small ko-text">Format non reconnu. Exemples : 37.5 · 37,5 · 3/8 · −12</p>}
            <div class="answer-actions">
              {/* En révision, « Passer » relancerait le cycle : on sort plutôt (rien n'est perdu). */}
              {!fb && !isReview && (
                <button type="button" class="btn" onClick={() => void submitDrill(true)}>
                  Passer
                </button>
              )}
              <button type="submit" class="btn primary grow" data-testid="minute-go">
                {fb ? 'Suivante' : 'Valider'}
              </button>
            </div>
          </form>
        </section>
      )}

      {genQ && (
        <section class="card" data-testid="minute-gen">
          <p class="small muted">
            Question générée · {genQ.kind} · niveau {genQ.level}
            {isReview ? ' · rejouée à l’identique' : ''}
          </p>
          <GenView key={item.ref} q={genQ} response={genResp} onChange={(fn) => setGenResp((prev) => fn(prev))} feedback={!!fb} />
          <div class="answer-actions">
            {fb ? (
              <button class="btn primary grow" data-testid="minute-go" onClick={() => void complete(fb.seconds)}>
                Suivante
              </button>
            ) : (
              <button class="btn primary grow" data-testid="minute-go" disabled={!isComplete(genQ, genResp)} onClick={() => void submitGen()}>
                Valider
              </button>
            )}
          </div>
        </section>
      )}

      {fb && (drillQ || genQ) &&
        (flagged ? (
          <p class="small notice">Marquée douteuse : exclue des statistiques et du niveau.</p>
        ) : (
          <button class="btn link" onClick={() => void markDoubtful()}>
            Question douteuse
          </button>
        ))}
    </div>
  );
}
