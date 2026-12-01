import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  addAttempt,
  db,
  doneMap,
  failedSet,
  getAttempts,
  getCatalog,
  getDoneSessions,
  getActiveSession,
  getPlanState,
  getQuestionByRef,
  getSessionAttempts,
  getSettings,
  getLogEntries,
  syncLogDb,
  saveSession,
  savePlanState,
  type StoredQuestion,
} from '../db/db';
import { BOOKS, DIFFS, TYPES, refLabel, type AnswerKey, type BookId, type Diff, type QType } from '../domain/books';
import { localDateOf, today as todayLocal } from '../domain/dates';
import { applyBackToCourse, applyLevelUp, buildPlan, type CatalogQ, type PlanContext } from '../domain/schedule';
import {
  COURSE,
  STATUS_LABEL,
  adviseRule,
  composeSession,
  diffOf,
  grade,
  groupsOf,
  isDataInsights,
  needsLogEntry,
  statusOf,
  summarize,
  targetFor,
  typeOf,
  uuid,
  type Attempt,
  type Filters,
  type RuleAdvice,
  type SessionAnswer,
  type SessionRecord,
} from '../domain/session';
import type { Settings } from '../domain/settings';
import { Calculator } from './Calculator';
import { LogEditor } from './LogEditor';
import { missingRule, type LogEntry } from '../domain/log';
import { abandonSession, preferredMode, rememberMode, resumeSession, startSession, type CorrectionMode } from './sessionActions';
import { useWakeLock } from './useWakeLock';

const mmss = (s: number) => {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

interface Env {
  settings: Settings;
  catalog: CatalogQ[] | null;
  attempts: Attempt[];
  session: SessionRecord | undefined;
}

export function SessionPage() {
  const [env, setEnv] = useState<Env | null>(null);
  const [finished, setFinished] = useState<SessionRecord | null>(null);
  const load = async () => {
    const d = await db();
    const [settings, catalog, attempts, session] = await Promise.all([
      getSettings(d),
      getCatalog(d),
      getAttempts(d),
      getActiveSession(d),
    ]);
    setEnv({ settings, catalog, attempts, session });
  };
  useEffect(() => {
    void load();
  }, []);

  if (!env) return <p class="muted">Chargement…</p>;
  if (finished) return <Results rec={finished} settings={env.settings} onClose={() => (setFinished(null), void load())} />;
  if (!env.catalog) return <p class="notice small">Importe d’abord le pack privé (onglet Plus) : il contient les corrigés.</p>;
  if (env.session?.state === 'paused') {
    const s = env.session;
    return (
      <>
        <section class="card resume" data-testid="paused">
          <h2>Séance en pause</h2>
          <p>
            {s.label} · question {s.current + 1}/{s.refs.length}
          </p>
          <div class="actions">
            <button class="btn primary" onClick={() => void resumeSession(s).then(load)}>
              Reprendre
            </button>
            <button
              class="btn"
              onClick={() => {
                if (window.confirm('Abandonner cette séance ? Les réponses déjà données restent enregistrées.')) void abandonSession(s).then(load);
              }}
            >
              Abandonner
            </button>
          </div>
        </section>
        <Composer env={env} onStarted={() => void load()} />
      </>
    );
  }
  if (env.session) {
    return (
      <Player
        key={env.session.id}
        rec={env.session}
        settings={env.settings}
        catalog={env.catalog}
        onQuit={() => void load()}
        onFinish={(r) => setFinished(r)}
      />
    );
  }
  return <Composer env={env} onStarted={() => void load()} />;
}

// ---------------------------------------------------------------------------
// Composer une séance
// ---------------------------------------------------------------------------

function Composer({ env, onStarted }: { env: Env; onStarted: () => void }) {
  const catalog = env.catalog!;
  const [f, setF] = useState<Filters>({ book: 'og', mode: 'range', range: '', parity: 'all', types: [], diffs: [], families: [], onlyNew: true, onlyFailed: false, count: 15 });
  const [mode, setMode] = useState<CorrectionMode>(preferredMode());
  const done = useMemo(() => new Set(doneMap(env.attempts).keys()), [env.attempts]);
  const failed = useMemo(() => failedSet(env.attempts), [env.attempts]);
  const refs = useMemo(() => composeSession(f, catalog, done, failed), [f, catalog, done, failed]);
  const typesOfBook = [...new Set(catalog.flatMap((q) => q.refs.filter((r) => r.book === f.book).map(() => q.type)))];
  const families = [
    ...new Set(
      catalog.flatMap((q) => q.refs.filter((r) => r.book === f.book && (!f.types?.length || f.types.includes(q.type))).map((r) => r.family)),
    ),
  ].sort();
  const totalTarget = refs.reduce((s, r) => s + env.settings.targetSec[typeOf(r)], 0);
  const set = (p: Partial<Filters>) => setF((x) => ({ ...x, ...p }));
  const toggle = <T,>(list: T[] | undefined, v: T) => (list ?? []).includes(v) ? (list ?? []).filter((x) => x !== v) : [...(list ?? []), v];

  return (
    <div class="composer">
      <section class="card">
        <h2>Composer une séance</h2>
        <div class="chips" role="group" aria-label="Livre">
          {(Object.keys(BOOKS) as BookId[]).map((b) => (
            <button key={b} class={`chip-btn ${f.book === b ? 'on' : ''}`} aria-pressed={f.book === b} onClick={() => set({ book: b, types: [], families: [] })}>
              {BOOKS[b].short}
            </button>
          ))}
        </div>
        <div class="chips" role="group" aria-label="Sélection">
          <button class={`chip-btn ${f.mode === 'range' ? 'on' : ''}`} aria-pressed={f.mode === 'range'} onClick={() => set({ mode: 'range' })}>
            Plage de numéros
          </button>
          <button class={`chip-btn ${f.mode === 'filter' ? 'on' : ''}`} aria-pressed={f.mode === 'filter'} onClick={() => set({ mode: 'filter' })}>
            Filtres
          </button>
        </div>
        {f.mode === 'range' ? (
          <label class="field">
            <span>Numéros (ex. 620-634, ou 1-15, 40, 52)</span>
            <input type="text" inputMode="numeric" value={f.range} onInput={(e) => set({ range: (e.target as HTMLInputElement).value })} data-testid="range-input" />
          </label>
        ) : (
          <>
            <div class="chips" role="group" aria-label="Type">
              {typesOfBook.map((t) => (
                <button key={t} class={`chip-btn ${f.types?.includes(t) ? 'on' : ''}`} aria-pressed={!!f.types?.includes(t)} onClick={() => set({ types: toggle(f.types, t), families: [] })}>
                  {t === 'PS' ? 'QR' : t}
                </button>
              ))}
            </div>
            <div class="chips" role="group" aria-label="Difficulté">
              {(Object.keys(DIFFS) as Diff[]).map((d) => (
                <button key={d} class={`chip-btn ${f.diffs?.includes(d) ? 'on' : ''}`} aria-pressed={!!f.diffs?.includes(d)} onClick={() => set({ diffs: toggle(f.diffs, d) })}>
                  {DIFFS[d]}
                </button>
              ))}
            </div>
            <details class="why">
              <summary>Notions ({f.families?.length || 'toutes'})</summary>
              <div class="chips">
                {families.map((fam) => (
                  <button key={fam} class={`chip-btn ${f.families?.includes(fam) ? 'on' : ''}`} aria-pressed={!!f.families?.includes(fam)} onClick={() => set({ families: toggle(f.families, fam) })}>
                    {fam}
                  </button>
                ))}
              </div>
            </details>
            <label class="field">
              <span>Nombre de questions (passages RC entiers)</span>
              <input type="number" min={1} max={50} value={f.count} onInput={(e) => set({ count: Number((e.target as HTMLInputElement).value) || 1 })} />
            </label>
          </>
        )}
        <div class="chips" role="group" aria-label="Parité">
          {(['all', 'odd', 'even'] as const).map((p) => (
            <button key={p} class={`chip-btn ${f.parity === p ? 'on' : ''}`} aria-pressed={f.parity === p} onClick={() => set({ parity: p })}>
              {p === 'all' ? 'Tous' : p === 'odd' ? 'Impairs' : 'Pairs'}
            </button>
          ))}
        </div>
        <div class="chips">
          <button class={`chip-btn ${f.onlyNew ? 'on' : ''}`} aria-pressed={f.onlyNew} onClick={() => set({ onlyNew: !f.onlyNew })}>
            Non faites
          </button>
          <button class={`chip-btn ${f.onlyFailed ? 'on' : ''}`} aria-pressed={f.onlyFailed} onClick={() => set({ onlyFailed: !f.onlyFailed })}>
            Ratées
          </button>
        </div>
        <div class="chips" role="group" aria-label="Correction">
          <button class={`chip-btn ${mode === 'end' ? 'on' : ''}`} aria-pressed={mode === 'end'} onClick={() => (setMode('end'), rememberMode('end'))}>
            Correction en fin de séance
          </button>
          <button class={`chip-btn ${mode === 'immediate' ? 'on' : ''}`} aria-pressed={mode === 'immediate'} onClick={() => (setMode('immediate'), rememberMode('immediate'))}>
            Correction immédiate
          </button>
        </div>
        <p class="small" data-testid="compose-preview">
          {refs.length ? (
            <>
              <strong>{refs.length} question{refs.length > 1 ? 's' : ''}</strong> · {BOOKS[f.book].short} · résolution ≈ {Math.round(totalTarget / 60)} min (+ revue au moins aussi longue)
            </>
          ) : (
            'Aucune question ne correspond.'
          )}
        </p>
        <button
          class="btn primary wide"
          disabled={!refs.length}
          onClick={async () => {
            const label = f.mode === 'range' ? `${BOOKS[f.book].short} ${f.range}` : `${BOOKS[f.book].short} — ${refs.length} questions`;
            if (await startSession({ refs, label, mode })) onStarted();
          }}
        >
          Démarrer
        </button>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Jouer la séance
// ---------------------------------------------------------------------------

interface QInfo {
  ref: string;
  q: StoredQuestion;
  key: AnswerKey | null;
  type: QType;
  passage?: string;
  explPage: number | null;
}

function Player(props: { rec: SessionRecord; settings: Settings; catalog: CatalogQ[]; onQuit: () => void; onFinish: (r: SessionRecord) => void }) {
  const { settings } = props;
  const [rec, setRec] = useState(props.rec);
  const [info, setInfo] = useState<QInfo[] | null>(null);
  const [sel, setSel] = useState<AnswerKey | null>(null);
  const [tpa, setTpa] = useState<{ col1: boolean | null; col2: boolean | null }>({ col1: null, col2: null });
  const [guessed, setGuessed] = useState(false);
  const [feedback, setFeedback] = useState<{ correct: boolean; key: AnswerKey | null; explPage: number | null } | null>(null);
  const [showCalc, setShowCalc] = useState(false);
  const [, force] = useState(0);
  const wake = useWakeLock(true);

  // Chrono : temps visible cumulé ; mis en pause quand l'app passe en arrière-plan.
  const clock = useRef({ acc: props.rec.currentSeconds, since: performance.now() as number | null });
  const elapsed = () => clock.current.acc + (clock.current.since === null ? 0 : (performance.now() - clock.current.since) / 1000);

  useEffect(() => {
    void (async () => {
      const d = await db();
      const list = await Promise.all(
        rec.refs.map(async (ref) => {
          const q = (await getQuestionByRef(d, ref))!;
          const r = q.refs.find((x) => x.ref === ref)!;
          return { ref, q, key: r.key, type: q.type, passage: r.passage, explPage: r.explPage };
        }),
      );
      setInfo(list);
    })();
    const t = setInterval(() => force((x) => x + 1), 250);
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        clock.current.acc = elapsed();
        clock.current.since = null;
        void persist({ currentSeconds: clock.current.acc });
      } else if (clock.current.since === null) {
        clock.current.since = performance.now();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const persist = async (patch: Partial<SessionRecord>) => {
    const next = { ...rec, ...patch, updatedAt: new Date().toISOString() };
    setRec(next);
    await saveSession(await db(), next);
    return next;
  };

  if (!info) return <p class="muted">Chargement de la séance…</p>;
  // Avec la correction immédiate, on reste sur la question corrigée jusqu'à « Suivante ».
  const i = feedback ? rec.current - 1 : rec.current;
  if (i >= rec.refs.length) return <p class="muted">Calcul du résultat…</p>;
  const cur = info[i]!;
  const passageOf = new Map(info.filter((x) => x.passage).map((x) => [x.ref, x.passage!]));
  const target = targetFor(rec.refs, i, settings, passageOf);
  const firstOfPassage = cur.type === 'RC' && (i === 0 || info[i - 1]!.passage !== cur.passage);
  const t = feedback ? clock.current.acc : elapsed();
  const isTpa = cur.key === null;
  const canValidate = isTpa ? tpa.col1 !== null && tpa.col2 !== null : sel !== null;
  const di = isDataInsights(cur.ref);

  const nextQuestion = async (base: SessionRecord) => {
    setSel(null);
    setGuessed(false);
    setTpa({ col1: null, col2: null });
    setFeedback(null);
    setShowCalc(false);
    clock.current = { acc: 0, since: performance.now() };
    if (base.current >= base.refs.length) await finish(base);
  };

  const validate = async () => {
    if (!canValidate || feedback) return;
    const seconds = Math.round(elapsed() * 10) / 10;
    clock.current = { acc: seconds, since: null };
    const ans: SessionAnswer = {
      answer: isTpa ? null : sel,
      tpa: isTpa ? { col1: !!tpa.col1, col2: !!tpa.col2 } : undefined,
      guessed,
      seconds,
      attemptId: uuid(),
    };
    const correct = grade(cur.key, ans);
    const now = new Date();
    const attempt: Attempt = {
      id: ans.attemptId,
      questionId: cur.q.id,
      ref: cur.ref,
      sessionId: rec.id,
      at: now.toISOString(),
      localDate: localDateOf(now, settings.timeZone),
      answer: ans.answer,
      tpa: ans.tpa,
      correct,
      guessed,
      seconds,
      targetSec: target,
      status: statusOf(correct, guessed, seconds, target),
      type: cur.type,
      diff: diffOf(cur.ref),
    };
    await addAttempt(await db(), attempt);
    const next = await persist({ answers: { ...rec.answers, [i]: ans }, current: i + 1, currentSeconds: 0 });
    if (rec.mode === 'immediate') setFeedback({ correct, key: cur.key, explPage: cur.explPage });
    else await nextQuestion(next);
  };

  const finish = async (base: SessionRecord) => {
    const d = await db();
    const attempts = await getSessionAttempts(d, base.id);
    if (!attempts.length) {
      await saveSession(d, { ...base, state: 'abandoned', updatedAt: new Date().toISOString() });
      props.onQuit();
      return;
    }
    // Révisions J+3/J+10 : pas de règle 70/50 (ce n'est pas une série d'un type).
    const prev = (await getDoneSessions(d)).filter((s) => !s.review);
    const groups = groupsOf(attempts);
    const familyOf = (id: string) => props.catalog.find((q) => q.id === id)?.refs[0]?.family;
    const advice = base.review
      ? []
      : adviseRule(
          groups,
          (key) => prev.flatMap((s) => s.result?.groups.filter((g) => g.key === key) ?? []),
          settings,
          attempts,
          familyOf,
        );
    const done: SessionRecord = {
      ...base,
      state: 'done',
      endedAt: new Date().toISOString(),
      result: { ...summarize(attempts), groups, advice },
      updatedAt: new Date().toISOString(),
    };
    await saveSession(d, done);
    // Carnet : nouvelles lignes et révisions cochées ou relancées.
    await syncLogDb(d, settings);
    props.onFinish(done);
  };

  const quit = async () => {
    await persist({ currentSeconds: elapsed(), state: 'paused' });
    props.onQuit();
  };

  const over = t > target;
  return (
    <div class="player" data-testid="player">
      <header class="player-top">
        <div class="player-ref">
          <span class="ref-big" data-testid="q-ref">{refLabel(cur.ref)}</span>
          <span class="muted small">
            {TYPES[cur.type].label} · {DIFFS[diffOf(cur.ref)]} · {i + 1}/{rec.refs.length}
          </span>
        </div>
        <div class={`timer ${over ? 'over' : ''}`} role="timer" aria-live="off" data-testid="timer">
          <span class="timer-now">{mmss(t)}</span>
          <span class="timer-target">cible {mmss(target)}</span>
        </div>
      </header>
      <div class="progress" aria-hidden="true">
        <i style={{ width: `${(i / rec.refs.length) * 100}%` }} />
      </div>

      <div class="player-body">
        {cur.type === 'RC' && cur.passage && (
          <p class="small" data-testid="passage">
            Passage {refLabel(`${cur.passage.split('-')[0]}`)}–{cur.passage.split('-')[1]}
            {firstOfPassage ? ' · 1re question : +1 min 30 de lecture dans la cible' : ''}
          </p>
        )}
        <p class="muted small">L’énoncé est dans ton PDF ({BOOKS[cur.ref.split(':')[0] as BookId].label}, n° {cur.ref.split(':')[1]}).</p>
        {wake === 'unsupported' && <p class="muted small">Écran : garde-le allumé toi-même (verrou d’écran non pris en charge ici).</p>}
        {di && (
          <button class="btn" aria-expanded={showCalc} onClick={() => setShowCalc((x) => !x)} data-testid="calc-toggle">
            {showCalc ? 'Masquer la calculatrice' : 'Calculatrice'}
          </button>
        )}
        {/* Masquer ne remet pas à zéro ; chaque question repart d'une calculatrice vide. */}
        {di && (
          <div hidden={!showCalc}>
            <Calculator key={cur.ref} />
          </div>
        )}
        {feedback && (
          <div class={`report ${feedback.correct ? 'ok' : 'ko'}`} data-testid="feedback">
            <strong>{feedback.correct ? 'Juste' : 'Faux'}</strong>
            {feedback.key && ` · bonne réponse : ${feedback.key}`}
            {feedback.explPage && ` · explication p. ${feedback.explPage}`}
            {feedback.correct && guessed && ' · deviné : compte comme faux pour la règle 70/50'}
          </div>
        )}
      </div>

      <footer class="answer-bar">
        {!feedback &&
          (isTpa ? (
            <div class="tpa" data-testid="tpa">
              {(['col1', 'col2'] as const).map((c, k) => (
                <div key={c} class="tpa-row" role="group" aria-label={`Colonne ${k + 1}`}>
                  <span>Colonne {k + 1}</span>
                  <button class={`ans ${tpa[c] === true ? 'on' : ''}`} aria-pressed={tpa[c] === true} onClick={() => setTpa((x) => ({ ...x, [c]: true }))}>
                    Juste
                  </button>
                  <button class={`ans ${tpa[c] === false ? 'on' : ''}`} aria-pressed={tpa[c] === false} onClick={() => setTpa((x) => ({ ...x, [c]: false }))}>
                    Faux
                  </button>
                </div>
              ))}
              <p class="muted small">Auto-correction avec le corrigé du livre : pas de point partiel.</p>
            </div>
          ) : (
            <div class="answers" role="group" aria-label="Réponse">
              {(['A', 'B', 'C', 'D', 'E'] as AnswerKey[]).map((k) => (
                <button key={k} class={`ans ${sel === k ? 'on' : ''}`} aria-pressed={sel === k} onClick={() => setSel(k)}>
                  {k}
                </button>
              ))}
            </div>
          ))}
        <div class="answer-actions">
          {!feedback && (
            <button class={`btn ${guessed ? 'on' : ''}`} aria-pressed={guessed} onClick={() => setGuessed((x) => !x)}>
              {guessed ? '✓ J’ai deviné' : 'J’ai deviné'}
            </button>
          )}
          {feedback ? (
            <button class="btn primary grow" onClick={() => void nextQuestion(rec)}>
              {rec.current >= rec.refs.length ? 'Voir le résultat' : 'Suivante'}
            </button>
          ) : (
            <button class="btn primary grow" disabled={!canValidate} onClick={() => void validate()}>
              Valider
            </button>
          )}
        </div>
        <div class="answer-actions minor">
          <button class="btn link" onClick={() => void quit()}>
            Pause (reprendre plus tard)
          </button>
          {i > 0 && !feedback && (
            <button class="btn link" onClick={() => void finish(rec)}>
              Terminer maintenant
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Résultat
// ---------------------------------------------------------------------------

function Results({ rec, settings, onClose }: { rec: SessionRecord; settings: Settings; onClose: () => void }) {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [advice, setAdvice] = useState<RuleAdvice[]>(rec.result?.advice ?? []);
  useEffect(() => {
    void (async () => setAttempts((await getSessionAttempts(await db(), rec.id)).sort((a, b) => a.at.localeCompare(b.at))))();
  }, [rec.id]);
  const r = rec.result!;
  const pct = Math.round((r.correct / r.n) * 100);
  const toLog = attempts.filter((a) => needsLogEntry(a, settings));
  const [entries, setEntries] = useState<LogEntry[]>([]);
  useEffect(() => {
    void (async () => {
      const all = await getLogEntries(await db());
      const ids = new Set(attempts.map((a) => a.id));
      const fresh = all.filter((e) => ids.has(e.attemptId)).sort((a, b) => a.ref.localeCompare(b.ref));
      // Une saisie faite pendant la lecture est plus récente : elle l'emporte.
      setEntries((prev) => fresh.map((f) => {
        const p = prev.find((x) => x.id === f.id);
        return p && p.updatedAt >= f.updatedAt ? p : f;
      }));
    })();
  }, [attempts]);
  const missing = entries.filter(missingRule).length;

  const decide = async (k: number, apply: boolean) => {
    const a = advice[k]!;
    const d = await db();
    if (apply) {
      const [settingsNow, catalog, all, state] = await Promise.all([getSettings(d), getCatalog(d), getAttempts(d), getPlanState(d)]);
      const ctx: PlanContext = { today: todayLocal(new Date(), settingsNow.timeZone), settings: settingsNow, catalog, state, done: doneMap(all) };
      const next =
        a.outcome === 'level-up'
          ? applyLevelUp(ctx, buildPlan(ctx), a.type, a.diff)
          : applyBackToCourse(ctx, a.type, a.diff, a.family, COURSE[a.type]);
      await savePlanState(d, next);
    }
    const updated = advice.map((x, j) => (j === k ? { ...x, decided: apply ? ('applied' as const) : ('ignored' as const) } : x));
    setAdvice(updated);
    await saveSession(d, { ...rec, result: { ...r, advice: updated }, updatedAt: new Date().toISOString() });
  };

  return (
    <div class="results" data-testid="results">
      <section class="card">
        <h2>{rec.label}</h2>
        <div class="kpis">
          <div class="kpi">
            <strong data-testid="score">
              {r.correct} / {r.n}
            </strong>
            <span>bonnes réponses ({pct} %)</span>
          </div>
          <div class="kpi">
            <strong>
              {r.ruleRight} / {r.n}
            </strong>
            <span>pour la règle 70/50 (devinées = fausses)</span>
          </div>
          <div class="kpi">
            <strong class={r.avgSec > r.avgTargetSec ? 'warn-text' : ''}>{mmss(r.avgSec)}</strong>
            <span>temps moyen (cible {mmss(r.avgTargetSec)})</span>
          </div>
        </div>
      </section>

      {rec.review && (
        <section class="card" data-testid="review-outcome">
          <h2>Révisions</h2>
          <p>
            {r.n - toLog.length} cochée{r.n - toLog.length > 1 ? 's' : ''} (refaites justes) · {toLog.length} relancée
            {toLog.length > 1 ? 's' : ''} (nouvelle ligne au carnet, J+3/J+10 depuis aujourd’hui).
          </p>
        </section>
      )}

      <section class="card" data-testid="rule" hidden={rec.review}>
        <h2>Règle 70/50</h2>
        <ul class="advice">
          {advice.map((a, k) => (
            <li key={a.key}>
              <p>{a.text}</p>
              {(a.outcome === 'level-up' || a.outcome === 'back-to-course') &&
                (a.decided ? (
                  <p class="muted small">{a.decided === 'applied' ? 'Appliqué au plan.' : 'Ignoré.'}</p>
                ) : (
                  <div class="actions">
                    <button class="btn primary" onClick={() => void decide(k, true)}>
                      {a.outcome === 'level-up' ? 'Passer au niveau suivant' : 'Ajouter cours + 10 questions au plan'}
                    </button>
                    <button class="btn" onClick={() => void decide(k, false)}>
                      Ignorer
                    </button>
                  </div>
                ))}
            </li>
          ))}
        </ul>
      </section>

      <section class="card" data-testid="to-log">
        <h2>Au carnet ({toLog.length})</h2>
        <p class="muted small">
          Faux, devinées ou au-delà de 3 min, ajoutées automatiquement avec J+3 et J+10. Une touche pour la cause, une de plus pour un
          piège ; le reste est facultatif.
        </p>
        <div class="log-list">
          {entries.map((e) => (
            <LogEditor key={e.id} entry={e} onChange={(x) => setEntries((l) => l.map((y) => (y.id === x.id ? x : y)))} />
          ))}
        </div>
        {missing > 0 && (
          <p class="notice small" data-testid="rule-reminder">
            Fin de revue : {missing} erreur{missing > 1 ? 's' : ''} « Concept » ou « Piège » sans correction / règle. Écris-la tant que c’est
            frais ; sinon elle restera marquée « règle manquante » dans le carnet.
          </p>
        )}
      </section>

      <section class="card">
        <h2>Détail</h2>
        <div class="table-wrap">
          <table class="detail" data-testid="detail">
            <thead>
              <tr>
                <th>N°</th>
                <th>Ta rép.</th>
                <th>Bonne</th>
                <th>Temps</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.id} class={`st-${a.status}`}>
                  <td>{refLabel(a.ref)}</td>
                  <td>{a.answer ?? (a.tpa ? `${a.tpa.col1 ? 'J' : 'F'} / ${a.tpa.col2 ? 'J' : 'F'}` : '—')}</td>
                  <td>{a.answer === null ? 'livre' : <KeyOf refId={a.ref} />}</td>
                  <td class={a.seconds > a.targetSec ? 'warn-text' : ''}>
                    {mmss(a.seconds)} / {mmss(a.targetSec)}
                  </td>
                  <td>
                    {STATUS_LABEL[a.status]}
                    {a.guessed && a.correct ? ' (deviné)' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <button class="btn primary wide" onClick={onClose}>
        Retour
      </button>
    </div>
  );
}

function KeyOf({ refId }: { refId: string }) {
  const [k, setK] = useState<string>('…');
  useEffect(() => {
    void (async () => {
      const q = await getQuestionByRef(await db(), refId);
      setK(q?.refs.find((r) => r.ref === refId)?.key ?? '—');
    })();
  }, [refId]);
  return <>{k}</>;
}
