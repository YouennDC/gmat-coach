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
  getFlags,
  getCards,
  getSession,
  setLogDoubtful,
  syncLogDb,
  saveSession,
  savePlanState,
  saveSettings,
  type StoredQuestion,
} from '../db/db';
import {
  GEN_LABEL,
  GEN_TYPES,
  generatedSplit,
  gradeGenerated,
  isComplete,
  isGenRef,
  partsOf,
  partsRight,
  regenerate,
  type GenResponse,
  type GenType,
  type GeneratedQuestion,
} from '../gen/index';
import { GenView } from './GenView';
import { flagGenerated, unflag } from './flagActions';
import { DrillPage } from './DrillPage';
import { addDrill, getDrills, putLogEntry } from '../db/db';
import { RulesBrief } from './LearningViews';
import { pickRules, type RuleCard } from '../domain/learning';
import { DRILL_LABEL, DRILL_MODULES, isRight, parseAnswer, parseDrillRef, plainText, regenerateDrill, type DrillQuestion } from '../gen/drill';
import type { DrillRecord } from '../domain/drills';
import { MathText } from './DrillPage';
import { excludedIds, type Flag } from '../domain/flags';
import { markItemDone } from '../domain/schedule';
import { BOOKS, DIFFS, TYPES, refLabel, type AnswerKey, type BookId, type Diff, type QType } from '../domain/books';
import { localDateOf, today as todayLocal } from '../domain/dates';
import { applyBackToCourse, applyLevelUp, buildPlan, type CatalogQ, type PlanContext } from '../domain/schedule';
import {
  COURSE,
  STATUS_LABEL,
  adviseGenerators,
  adviseRule,
  composeSession,
  drillAsAttempt,
  isDrillRef,
  genGroupsOf,
  isGenerated,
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
  type SessionResult,
} from '../domain/session';
import type { Settings } from '../domain/settings';
import { Calculator } from './Calculator';
import { LogEditor } from './LogEditor';
import { applyDrillReview, missingRule, type LogEntry } from '../domain/log';
import { abandonSession, preferredMode, rememberMode, resumeSession, startGeneratedSession, startSession, type CorrectionMode } from './sessionActions';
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

const isDrillHash = () => /^#\/seance\/entraineur/.test(location.hash);

export function SessionPage() {
  const [env, setEnv] = useState<Env | null>(null);
  const [finished, setFinished] = useState<SessionRecord | null>(null);
  // Sous-écran Entraîneur (#/seance/entraineur) : accessible sans pack, même pendant une séance en pause.
  const [drill, setDrill] = useState(isDrillHash);
  // Un autre lien vers l'entraîneur (ex. « Refaire » → modules imposés) recrée l'écran.
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onHash = () => {
      setDrill(isDrillHash());
      setHash(location.hash);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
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

  if (drill && !env?.session?.state?.startsWith('in-progress'))
    return (
      <DrillPage
        key={hash}
        onExit={() => {
          location.hash = '#/seance';
          void load();
        }}
      />
    );
  if (!env) return <p class="muted">Chargement…</p>;
  if (finished) return <Results rec={finished} settings={env.settings} onClose={() => (setFinished(null), void load())} />;
  // Sans pack (mode libre, 9/12) : entraîneur, générateurs et révisions des questions générées restent jouables ;
  // seules les questions des livres demandent le pack.
  if (!env.catalog && !env.session) {
    return (
      <div class="composer">
        <DrillCard settings={env.settings} />
        <GeneratorsCard settings={env.settings} mode={preferredMode()} onStarted={() => void load()} />
        <p class="notice small" data-testid="no-pack">
          Questions des livres : importe d’abord le pack privé (onglet Plus), il contient les corrigés.
        </p>
      </div>
    );
  }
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
        {env.catalog ? (
          <Composer env={env} onStarted={() => void load()} />
        ) : (
          <div class="composer">
            <DrillCard settings={env.settings} />
            <GeneratorsCard settings={env.settings} mode={preferredMode()} onStarted={() => void load()} />
          </div>
        )}
      </>
    );
  }
  if (env.session) {
    return (
      <Player
        key={env.session.id}
        rec={env.session}
        settings={env.settings}
        catalog={env.catalog ?? []}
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

/** Générateurs (V2.1a) : TA et GI en anglais, niveau courant ajusté par la règle 70/50 ou niveau imposé. */
function GeneratorsCard({ settings, mode, onStarted }: { settings: Settings; mode: CorrectionMode; onStarted: () => void }) {
  // TA, GI et MSR cochés par défaut (décision du 3/12).
  const [types, setTypes] = useState<GenType[]>(['TA', 'GI', 'MSR']);
  const [level, setLevel] = useState<number | null>(null);
  const [count, setCount] = useState(10);
  const toggle = (t: GenType) => setTypes((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));
  return (
    <section class="card" data-testid="generators">
      <h2>Générateurs (Data Insights)</h2>
      <p class="muted small">
        Questions générées par le code, en anglais, absentes de tes livres. Une seule bonne réponse, vérifiée par le code. Marquées « générée »,
        statistiques à part.
      </p>
      <div class="chips" role="group" aria-label="Types générés">
        {GEN_TYPES.map((t) => (
          <button key={t} class={`chip-btn ${types.includes(t) ? 'on' : ''}`} aria-pressed={types.includes(t)} onClick={() => toggle(t)}>
            {GEN_LABEL[t]} · niv. {settings.genLevels[t] ?? 1}
          </button>
        ))}
      </div>
      <div class="chips" role="group" aria-label="Niveau">
        <button class={`chip-btn ${level === null ? 'on' : ''}`} aria-pressed={level === null} onClick={() => setLevel(null)}>
          Niveau automatique
        </button>
        {[1, 2, 3, 4, 5].map((l) => (
          <button key={l} class={`chip-btn ${level === l ? 'on' : ''}`} aria-pressed={level === l} onClick={() => setLevel(l)}>
            {l}
          </button>
        ))}
      </div>
      <div class="chips" role="group" aria-label="Nombre de questions">
        {[5, 10, 20].map((n) => (
          <button key={n} class={`chip-btn ${count === n ? 'on' : ''}`} aria-pressed={count === n} onClick={() => setCount(n)}>
            {n} questions
          </button>
        ))}
      </div>
      <button
        class="btn primary wide"
        disabled={!types.length}
        data-testid="start-generated"
        onClick={async () => {
          if (await startGeneratedSession({ types, count, level: level ?? undefined, mode })) onStarted();
        }}
      >
        {(() => {
          // MSR : ensembles de 3 questions, le total peut différer du nombre choisi.
          const s = generatedSplit(types, count);
          return `Générer ${s.total} questions${s.sets ? ` (dont ${s.sets} ensemble${s.sets > 1 ? 's' : ''} MSR de 3)` : ''}`;
        })()}
      </button>
    </section>
  );
}

function DrillCard({ settings }: { settings: Settings }) {
  return (
    <section class="card" data-testid="drill-card">
      <h2>Calcul mental (entraîneur)</h2>
      <p class="muted small">
        9 modules, niveaux 1–5 · Infini, Sprint 3 min ou Série de 20 ·{' '}
        {DRILL_MODULES.filter((m) => settings.drill.selected.includes(m)).length} module(s) coché(s).
      </p>
      <a class="btn wide" href="#/seance/entraineur" data-testid="open-drill">
        Ouvrir l’entraîneur
      </a>
    </section>
  );
}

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
      <DrillCard settings={env.settings} />
      <GeneratorsCard settings={env.settings} mode={mode} onStarted={onStarted} />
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
  /** Question des livres (absente pour une question générée). */
  q?: StoredQuestion;
  /** Question générée par le code (TA, GI), régénérée depuis son identifiant. */
  gen?: GeneratedQuestion;
  /** Question de l'entraîneur rejouée depuis sa graine (révision J+3 / J+10 d'une erreur « Au carnet »). */
  drill?: DrillQuestion;
  key: AnswerKey | null;
  type: QType;
  passage?: string;
  explPage: number | null;
}

function Player(props: { rec: SessionRecord; settings: Settings; catalog: CatalogQ[]; onQuit: () => void; onFinish: (r: SessionRecord) => void }) {
  const { settings } = props;
  const [rec, setRec] = useState(props.rec);
  /** Dernier état enregistré : lu par les gestionnaires créés une seule fois (arrière-plan), qui garderaient sinon le `rec` d'ouverture. */
  const recRef = useRef(props.rec);
  const [info, setInfo] = useState<QInfo[] | null>(null);
  const [sel, setSel] = useState<AnswerKey | null>(null);
  const [tpa, setTpa] = useState<{ col1: boolean | null; col2: boolean | null }>({ col1: null, col2: null });
  // Réponse en cours à une question générée, rattachée à l'identifiant de SA question : au passage à la
  // question suivante, une réponse de la question précédente n'est jamais réutilisée.
  const [genState, setGenState] = useState<{ ref: string; r: GenResponse } | null>(null);
  /** Réponse tapée à une question de l'entraîneur, et format non reconnu. */
  const [drillIn, setDrillIn] = useState('');
  const [drillFormat, setDrillFormat] = useState(false);
  const [guessed, setGuessed] = useState(false);
  const [feedback, setFeedback] = useState<{ correct: boolean; key: AnswerKey | null; explPage: number | null } | null>(null);
  const [showCalc, setShowCalc] = useState(false);
  /** Question marquée douteuse après la correction (affichage). */
  const [doubtful, setDoubtful] = useState<string | null>(null);
  /** « Tes 3 règles » (V2.2a) : rappel avant la 1re question, pour les types de la séance. */
  const [brief, setBrief] = useState<{ rules: RuleCard[]; types: QType[] } | null>(null);
  const [briefHidden, setBriefHidden] = useState(false);
  const [, force] = useState(0);
  const wake = useWakeLock(true);

  // Chrono : temps visible cumulé ; mis en pause quand l'app passe en arrière-plan.
  const clock = useRef({ acc: props.rec.currentSeconds, since: performance.now() as number | null });
  const elapsed = () => clock.current.acc + (clock.current.since === null ? 0 : (performance.now() - clock.current.since) / 1000);

  useEffect(() => {
    void (async () => {
      const d = await db();
      const list = await Promise.all(
        rec.refs.map(async (ref): Promise<QInfo> => {
          if (parseDrillRef(ref)) return { ref, drill: regenerateDrill(ref), key: null, type: 'PS', explPage: null };
          if (isGenRef(ref)) {
            const gen = regenerate(ref);
            return { ref, gen, key: null, type: gen.kind, explPage: null };
          }
          const q = (await getQuestionByRef(d, ref))!;
          const r = q.refs.find((x) => x.ref === ref)!;
          return { ref, q, key: r.key, type: q.type, passage: r.passage, explPage: r.explPage };
        }),
      );
      setInfo(list);
      if (!rec.review && Object.keys(rec.answers).length === 0) {
        const types = [...new Set(list.map((x) => x.type))];
        const [log, cards] = await Promise.all([getLogEntries(d), getCards(d)]);
        setBrief({ rules: pickRules(log, cards, types, todayLocal(new Date(), settings.timeZone)), types });
      }
    })();
    const t = setInterval(() => force((x) => x + 1), 250);
    // Chrono déjà arrêté (correction affichée) : rien à enregistrer ni à relancer.
    let stopped: typeof clock.current | null = null;
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        if (clock.current.since === null) return;
        clock.current.acc = elapsed();
        clock.current.since = null;
        stopped = clock.current;
        void persist({ currentSeconds: clock.current.acc });
      } else {
        if (stopped === clock.current) clock.current.since = performance.now();
        stopped = null;
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const persist = async (patch: Partial<SessionRecord>) => {
    const next = { ...recRef.current, ...patch, updatedAt: new Date().toISOString() };
    recRef.current = next;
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
  const target = cur.drill ? cur.drill.target : targetFor(rec.refs, i, settings, passageOf);
  const firstOfPassage = cur.type === 'RC' && (i === 0 || info[i - 1]!.passage !== cur.passage);
  const t = feedback ? clock.current.acc : elapsed();
  const genResp = genState?.ref === cur.ref ? genState.r : null;
  const updateGen = (fn: (prev: GenResponse | null) => GenResponse) =>
    setGenState((prev) => ({ ref: cur.ref, r: fn(prev?.ref === cur.ref ? prev.r : null) }));
  const isTpa = !cur.gen && !cur.drill && cur.key === null;
  const canValidate = cur.drill
    ? drillIn.trim() !== ''
    : cur.gen
      ? isComplete(cur.gen, genResp)
      : isTpa
        ? tpa.col1 !== null && tpa.col2 !== null
        : sel !== null;
  const di = isDataInsights(cur.ref);

  const nextQuestion = async (base: SessionRecord) => {
    setSel(null);
    setGenState(null);
    setDrillIn('');
    setDrillFormat(false);
    setGuessed(false);
    setTpa({ col1: null, col2: null });
    setFeedback(null);
    setShowCalc(false);
    setDoubtful(null);
    clock.current = { acc: 0, since: performance.now() };
    if (base.current >= base.refs.length) await finish(base);
  };

  /** « Question douteuse » : avant de répondre, passée sans être comptée ; après, tentative exclue. */
  const markDoubtful = async () => {
    if (!cur.gen) return;
    if (feedback) {
      const ans = rec.answers[i];
      await flagGenerated({ q: cur.gen, sessionId: rec.id, index: i, attemptId: ans?.attemptId ?? null, response: ans?.response ?? null });
      setDoubtful(cur.ref);
      return;
    }
    if (!window.confirm('Marquer cette question comme douteuse ?\nElle sera passée sans être comptée et ira dans « À examiner » (Plus).')) return;
    await flagGenerated({ q: cur.gen, sessionId: rec.id, index: i, attemptId: null, response: genResp });
    const next = await persist({ current: i + 1, currentSeconds: 0 });
    await nextQuestion(next);
  };

  /**
   * Question de l'entraîneur (révision) : la réponse est une réponse de l'entraîneur (mode « révision », sans
   * effet sur son niveau), et le carnet suit les règles des questions officielles : juste → étape cochée,
   * fausse → nouvelle ligne et cycle relancé.
   */
  const validateDrill = async () => {
    const q = cur.drill!;
    const x = parseAnswer(drillIn);
    if (!Number.isFinite(x)) return setDrillFormat(true);
    const seconds = Math.round(elapsed() * 10) / 10;
    clock.current = { acc: seconds, since: null };
    const correct = isRight(q, x);
    const now = new Date();
    const d = await db();
    const lv = (await getSettings(d)).drill.levels[q.module] ?? 1;
    const record: DrillRecord = {
      id: uuid(),
      ref: q.id,
      module: q.module,
      sub: q.sub,
      level: q.level,
      at: now.toISOString(),
      localDate: localDateOf(now, settings.timeZone),
      given: drillIn.trim(),
      correct,
      seconds,
      target: q.target,
      mode: 'review',
      runId: rec.id,
      retry: false,
      levelBefore: lv,
      levelAfter: lv,
    };
    await addDrill(d, record);
    const info = { moduleLabel: DRILL_LABEL[q.module], sub: q.sub, question: plainText(q.text), expected: q.display };
    for (const e of applyDrillReview(await getLogEntries(d), record, info, now)) await putLogEntry(d, e, now);
    const ans: SessionAnswer = { answer: null, drill: { given: record.given, correct }, guessed: false, seconds, attemptId: record.id };
    const next = await persist({ answers: { ...rec.answers, [i]: ans }, current: i + 1, currentSeconds: 0 });
    setDrillFormat(false);
    if (rec.mode === 'immediate') setFeedback({ correct, key: null, explPage: null });
    else await nextQuestion(next);
  };

  const validate = async () => {
    if (!canValidate || feedback) return;
    if (cur.drill) return void (await validateDrill());
    const seconds = Math.round(elapsed() * 10) / 10;
    clock.current = { acc: seconds, since: null };
    const ans: SessionAnswer = {
      answer: cur.gen || isTpa ? null : sel,
      tpa: isTpa ? { col1: !!tpa.col1, col2: !!tpa.col2 } : undefined,
      response: cur.gen ? genResp! : undefined,
      guessed,
      seconds,
      attemptId: uuid(),
    };
    // Question générée : juste seulement si toutes les affirmations / tous les menus sont justes.
    const correct = cur.gen ? gradeGenerated(cur.gen, genResp!) : grade(cur.key, ans);
    const now = new Date();
    const attempt: Attempt = {
      id: ans.attemptId,
      questionId: cur.gen ? cur.ref : cur.q!.id,
      ref: cur.ref,
      ...(cur.gen ? { source: 'generated' as const, level: cur.gen.level, response: genResp! } : {}),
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
    // Révision d'erreurs de l'entraîneur : ses réponses (DrillRecord) comptent dans le score de la séance.
    const drillAnswers = (await getDrills(d)).filter((r) => r.runId === base.id).map((r) => drillAsAttempt(r, base.id));
    if (!attempts.length && !drillAnswers.length) {
      await saveSession(d, { ...base, state: 'abandoned', updatedAt: new Date().toISOString() });
      props.onQuit();
      return;
    }
    // Révisions J+3/J+10 : pas de règle 70/50 (ce n'est pas une série d'un type).
    const prev = (await getDoneSessions(d)).filter((s) => !s.review);
    // Questions douteuses : hors score, hors groupes et hors niveau automatique (décision du 3/12).
    const excl = excludedIds(await getFlags(d));
    const kept = attempts.filter((a) => !excl.has(a.id));
    // Questions officielles et générées : règles 70/50 séparées (statistiques séparées).
    const official = kept.filter((a) => !isGenerated(a));
    const groups = groupsOf(official);
    const familyOf = (id: string) => props.catalog.find((q) => q.id === id)?.refs[0]?.family;
    const advice = base.review
      ? []
      : adviseRule(
          groups,
          (key) => prev.flatMap((s) => s.result?.groups.filter((g) => g.key === key) ?? []),
          settings,
          official,
          familyOf,
        );
    // Générateurs : ajustement automatique du niveau (message + « Annuler »), décision du 2/12.
    const genGroups = genGroupsOf(kept);
    const s0 = await getSettings(d);
    const genAdjust = base.review
      ? []
      : adviseGenerators(genGroups, (type) => prev.flatMap((s) => s.result?.genGroups?.filter((g) => g.key === type) ?? []), s0.genLevels, s0);
    if (genAdjust.length) {
      const now = new Date().toISOString();
      await saveSettings(d, {
        ...s0,
        genLevels: { ...s0.genLevels, ...Object.fromEntries(genAdjust.map((g) => [g.type, g.to])) },
        genLevelLog: [...s0.genLevelLog, ...genAdjust.map((g) => ({ at: now, type: g.type, from: g.from, to: g.to, sessionId: base.id }))].slice(-50),
      });
    }
    const done: SessionRecord = {
      ...base,
      state: 'done',
      endedAt: new Date().toISOString(),
      result: {
        ...summarize([...kept, ...drillAnswers.filter((a) => !excl.has(a.id))]),
        groups,
        advice,
        genGroups,
        genAdjust,
        excluded: attempts.length + drillAnswers.length - kept.length - drillAnswers.filter((a) => !excl.has(a.id)).length,
      },
      updatedAt: new Date().toISOString(),
    };
    recRef.current = done; // un passage en arrière-plan pendant la suite ne rouvre pas la séance
    await saveSession(d, done);
    // Séance générée du plan (vendredi) : l'élément du plan est fait.
    if (base.planSessionId && base.refs.every(isGenRef)) {
      const st = await getPlanState(d);
      await savePlanState(d, markItemDone(st, base.planSessionId, base.localDate, true));
    }
    // Carnet : nouvelles lignes et révisions cochées ou relancées ; lignes des questions douteuses marquées.
    await syncLogDb(d, settings);
    for (const a of attempts) if (excl.has(a.id)) await setLogDoubtful(d, a.id, true);
    props.onFinish(done);
  };

  const quit = async () => {
    // Pause pendant la correction : la question suivante n'a pas commencé.
    await persist({ currentSeconds: feedback ? 0 : elapsed(), state: 'paused' });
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
        {brief && !briefHidden && i === 0 && !feedback && Object.keys(rec.answers).length === 0 && (
          <RulesBrief rules={brief.rules} types={brief.types} onHide={() => setBriefHidden(true)} />
        )}
        {cur.type === 'RC' && cur.passage && (
          <p class="small" data-testid="passage">
            Passage {refLabel(`${cur.passage.split('-')[0]}`)}–{cur.passage.split('-')[1]}
            {firstOfPassage ? ' · 1re question : +1 min 30 de lecture dans la cible' : ''}
          </p>
        )}
        {cur.drill ? (
          <div data-testid="review-drill">
            <p class="small muted">Entraîneur · {DRILL_LABEL[cur.drill.module]} — {cur.drill.sub} · rejouée à l’identique depuis sa graine</p>
            <p class={`drill-q ${cur.drill.long ? 'long' : ''}`} data-testid="drill-q" data-drill-id={cur.drill.id}>
              <MathText text={cur.drill.text} />
            </p>
            {cur.drill.hint && <p class="small muted">({cur.drill.hint})</p>}
          </div>
        ) : cur.gen ? (
          <GenView key={cur.ref} q={cur.gen} response={genResp ?? (feedback ? rec.answers[i]?.response ?? null : null)} onChange={updateGen} feedback={!!feedback} />
        ) : (
          <p class="muted small">L’énoncé est dans ton PDF ({BOOKS[cur.ref.split(':')[0] as BookId].label}, n° {cur.ref.split(':')[1]}).</p>
        )}
        {cur.gen && (
          <div class="doubt-row">
            <p class="muted small">Question générée par le code (anglais) — statistiques séparées des questions officielles.</p>
            {doubtful === cur.ref ? (
              <p class="small notice" data-testid="flagged">
                Marquée douteuse : exclue des statistiques et du niveau, à retrouver dans Plus › À examiner.
              </p>
            ) : (
              <button class="btn link" data-testid="flag-doubtful" onClick={() => void markDoubtful()}>
                Question douteuse
              </button>
            )}
          </div>
        )}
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
            {cur.drill && (
              <>
                {' '}— réponse : <strong>{cur.drill.display}</strong>
                <p class="drill-exp">{cur.drill.explanation}</p>
              </>
            )}
          </div>
        )}
      </div>

      <footer class="answer-bar">
        {!feedback && cur.drill && (
          <form
            class="drill-answer"
            onSubmit={(e) => {
              e.preventDefault();
              void validate();
            }}
          >
            <input
              class="drill-input"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label="Ta réponse"
              data-testid="drill-input"
              value={drillIn}
              onInput={(e) => setDrillIn((e.target as HTMLInputElement).value)}
            />
            {drillFormat && <p class="small ko-text">Format non reconnu. Exemples : 37.5 · 37,5 · 3/8 · −12</p>}
          </form>
        )}
        {!feedback &&
          !cur.gen &&
          !cur.drill &&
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
          {!feedback && !cur.drill && (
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
    void (async () => {
      const d = await db();
      const drill = (await getDrills(d)).filter((r) => r.runId === rec.id).map((r) => drillAsAttempt(r, rec.id));
      setAttempts([...(await getSessionAttempts(d, rec.id)), ...drill].sort((a, b) => a.at.localeCompare(b.at)));
    })();
  }, [rec.id]);
  /** Réponse tapée à une question de l'entraîneur (révision), d'après la séance. */
  const drillGiven = (id: string) => Object.values(rec.answers).find((x) => x.attemptId === id)?.drill?.given ?? '—';
  // Résultat rechargé après une question marquée douteuse (score et groupes recalculés).
  const [r, setRes] = useState<SessionResult>(rec.result!);
  const [flags, setFlags] = useState<Flag[]>([]);
  const reloadFlags = async () => {
    const d = await db();
    setFlags(await getFlags(d));
    const s = await getSession(d, rec.id);
    if (s?.result) setRes(s.result);
  };
  useEffect(() => {
    void reloadFlags();
  }, [rec.id]);
  const excl = excludedIds(flags);
  const toggleDoubtful = async (a: Attempt) => {
    const f = flags.find((x) => x.attemptId === a.id);
    if (f) await unflag(f);
    else await flagGenerated({ q: regenerate(a.ref), sessionId: rec.id, index: rec.refs.indexOf(a.ref), attemptId: a.id, response: a.response ?? null });
    await reloadFlags();
    setAttempts((x) => [...x]); // relit le carnet (ligne marquée ou démarquée)
  };
  const pct = r.n ? Math.round((r.correct / r.n) * 100) : 0;
  // Entraîneur : cycle relancé seulement sur une réponse fausse (comme « Au carnet »).
  const toLog = attempts.filter((a) => (isDrillRef(a.ref) ? !a.correct : needsLogEntry(a, settings)) && !excl.has(a.id));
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
            <span>
              bonnes réponses ({pct} %)
              {r.excluded ? <span data-testid="excluded"> · {r.excluded} douteuse{r.excluded > 1 ? 's' : ''} exclue{r.excluded > 1 ? 's' : ''}</span> : null}
            </span>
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

      {(r.genAdjust?.length ?? 0) > 0 && <GenAdjustCard rec={rec} />}

      <section class="card" data-testid="rule" hidden={rec.review || advice.length === 0}>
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
                <th>
                  <span class="sr-only">Question douteuse</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.id} class={`st-${a.status} ${excl.has(a.id) ? 'doubtful' : ''}`}>
                  <td>{refLabel(a.ref)}</td>
                  {isDrillRef(a.ref) ? (
                    <>
                      <td>{drillGiven(a.id)}</td>
                      <td>{drillDisplay(a.ref)}</td>
                    </>
                  ) : isGenerated(a) ? (
                    <>
                      <td>{genScore(a)}</td>
                      <td>générée</td>
                    </>
                  ) : (
                    <>
                      <td>{a.answer ?? (a.tpa ? `${a.tpa.col1 ? 'J' : 'F'} / ${a.tpa.col2 ? 'J' : 'F'}` : '—')}</td>
                      <td>{a.answer === null ? 'livre' : <KeyOf refId={a.ref} />}</td>
                    </>
                  )}
                  <td class={a.seconds > a.targetSec ? 'warn-text' : ''}>
                    {mmss(a.seconds)} / {mmss(a.targetSec)}
                  </td>
                  <td>
                    {STATUS_LABEL[a.status]}
                    {a.guessed && a.correct ? ' (deviné)' : ''}
                    {excl.has(a.id) ? ' · douteuse' : ''}
                  </td>
                  <td>
                    {isGenerated(a) && !isDrillRef(a.ref) && (
                      <button class="btn link small" data-testid="toggle-doubtful" onClick={() => void toggleDoubtful(a)}>
                        {excl.has(a.id) ? 'Retirer « douteuse »' : 'Douteuse'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <GeneratedReview attempts={attempts.filter((a) => isGenerated(a) && !isDrillRef(a.ref) && (!a.correct || a.guessed || excl.has(a.id)))} excluded={excl} />
      <button class="btn primary wide" onClick={onClose}>
        Retour
      </button>
    </div>
  );
}

/**
 * « Revoir » (correction avant V2.3) : questions générées ratées, devinées ou douteuses, réaffichées telles
 * que vues (tableau, graphique, onglets MSR), avec ma réponse, la bonne réponse et l'explication.
 * Régénérées depuis l'identifiant : rien n'est stocké. Jamais pour une question officielle (énoncé au livre).
 */
function GeneratedReview({ attempts, excluded }: { attempts: Attempt[]; excluded: Set<string> }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  if (!attempts.length) return null;
  const toggle = (id: string) => setOpen((x) => (x.has(id) ? new Set([...x].filter((y) => y !== id)) : new Set(x).add(id)));
  return (
    <section class="card" data-testid="gen-review">
      <h2>À revoir ({attempts.length})</h2>
      <p class="small muted">Questions générées ratées, devinées ou douteuses, réaffichées telles que tu les as vues.</p>
      <ul class="review-list">
        {attempts.map((a) => {
          let q: GeneratedQuestion | null = null;
          try {
            q = regenerate(a.ref);
          } catch {
            q = null;
          }
          return (
            <li key={a.id} data-testid="gen-review-item">
              <div class="doubt-row">
                <span class="small">
                  <strong>{refLabel(a.ref)}</strong> · {a.correct ? (a.guessed ? 'juste au hasard' : 'juste') : 'faux'}
                  {excluded.has(a.id) ? ' · douteuse' : ''}
                </span>
                <button class="btn" aria-expanded={open.has(a.id)} data-testid="gen-review-toggle" onClick={() => toggle(a.id)}>
                  {open.has(a.id) ? 'Masquer' : 'Revoir'}
                </button>
              </div>
              {open.has(a.id) &&
                (q ? (
                  <GenView q={q} response={a.response ?? null} onChange={() => undefined} feedback />
                ) : (
                  <p class="small muted">Question produite par une version antérieure du générateur : elle ne peut plus être réaffichée.</p>
                ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** « 2/3 justes » : détail d'une question générée (affirmations ou menus justes). */
function drillDisplay(ref: string): string {
  try {
    return regenerateDrill(ref).display;
  } catch {
    return '—';
  }
}

function genScore(a: Attempt): string {
  try {
    const q = regenerate(a.ref);
    const r = a.response;
    if (!r) return '—';
    const ok = partsRight(q, r);
    const n = partsOf(q);
    return n === 1 ? (ok ? 'juste' : 'fausse') : `${ok}/${n} juste${ok > 1 ? 's' : ''}`;
  } catch {
    return '—';
  }
}

/** Ajustements automatiques du niveau des générateurs, avec « Annuler » (décision du 2/12). */
function GenAdjustCard({ rec }: { rec: SessionRecord }) {
  const [undone, setUndone] = useState<Set<string>>(new Set());
  const undo = async (type: QType, from: number, to: number) => {
    const d = await db();
    const s = await getSettings(d);
    // On ne revient en arrière que si le niveau n'a pas changé depuis.
    if ((s.genLevels[type] ?? 1) === to) {
      await saveSettings(d, {
        ...s,
        genLevels: { ...s.genLevels, [type]: from },
        genLevelLog: s.genLevelLog.map((l) => (l.sessionId === rec.id && l.type === type ? { ...l, undone: true } : l)),
      });
    }
    setUndone((x) => new Set(x).add(type));
  };
  return (
    <section class="card" data-testid="gen-adjust">
      <h2>Niveau des générateurs</h2>
      <ul class="advice">
        {rec.result!.genAdjust!.map((g) => (
          <li key={g.type}>
            <p>{g.text}</p>
            {undone.has(g.type) ? (
              <p class="muted small">Annulé : niveau {g.from} conservé.</p>
            ) : (
              <button class="btn" onClick={() => void undo(g.type, g.from, g.to)}>
                Annuler (rester au niveau {g.from})
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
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
