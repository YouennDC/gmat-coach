// Écran Entraîneur (V2.1e) : 9 modules de calcul, modes Infini / Sprint 3 min / Série de 20,
// reprise des erreurs 4 à 8 questions plus tard, niveau par module (règle de l'original).

import { useEffect, useRef, useState } from 'preact/hooks';
import { addDrill, db, getDrills, getFlags, getLogEntries, getSettings, putLogEntry, saveSettings } from '../db/db';
import { localDateOf, today as todayLocal, formatFr } from '../domain/dates';
import {
  DRILL_MODE_LABEL,
  SERIES_LENGTH,
  SPRINT_MS,
  accuracyOf,
  applyAnswer,
  chooseModule,
  dayStats,
  drillErrors,
  dueRetry,
  moduleStats,
  runOver,
  scheduleRetry,
  type DrillMode,
  type DrillRecord,
  type Retry,
} from '../domain/drills';
import { excludedIds, type Flag } from '../domain/flags';
import { entryFromDrill } from '../domain/log';
import { uuid } from '../domain/session';
import type { Settings } from '../domain/settings';
import { DRILL_LABEL, DRILL_MODULES, fmt, generateDrill, isRight, parseAnswer, plainText, regenerateDrill, type DrillModule, type DrillQuestion } from '../gen/drill';
import { freshSeed } from '../gen/rng';
import { flagDrill } from './flagActions';
import { generateDrillForOps } from '../gen/variants';
import { FICHES } from '../content/fiches';
import type { DrillSpec } from '../gen/drill';
import { useWakeLock } from './useWakeLock';

/** Énoncé avec exposants : « 2^{5} » → 2<sup>5</sup>. */
export function MathText({ text }: { text: string }) {
  const parts = text.split(/(\^\{[^}]*\})/);
  return (
    <>
      {parts.map((p, i) => {
        const m = /^\^\{([^}]*)\}$/.exec(p);
        return m ? <sup key={i}>{m[1]}</sup> : <span key={i}>{p}</span>;
      })}
    </>
  );
}

function forcedModules(): DrillModule[] | null {
  const m = /[?&]modules=([a-z,]+)/.exec(location.hash);
  const list = (m?.[1] ?? '').split(',').filter((x): x is DrillModule => (DRILL_MODULES as string[]).includes(x));
  return list.length ? list : null;
}

/** Variantes par piège (V2.3) : sous-types imposés (#/seance/entraineur?modules=pct,frac&ops=change,reverse). */
function forcedOps(): Array<DrillSpec['op']> | null {
  const m = /[?&]ops=([a-z,-]+)/.exec(location.hash);
  const list = (m?.[1] ?? '').split(',').filter(Boolean) as Array<DrillSpec['op']>;
  return list.length ? list : null;
}

interface Run {
  id: string;
  mode: DrillMode;
  startedMs: number;
  count: number;
  answered: number;
  right: number;
  retries: Retry[];
  cur: { q: DrillQuestion; retry: boolean; t0: number };
}

interface Feedback {
  ok: boolean;
  skipped: boolean;
  slow: boolean;
  seconds: number;
  given: string;
  record: DrillRecord;
}

export function DrillPage({ onExit }: { onExit: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [records, setRecords] = useState<DrillRecord[]>([]);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [logged, setLogged] = useState<Set<string>>(new Set());
  const [run, setRun] = useState<Run | null>(null);
  const [input, setInput] = useState('');
  const [format, setFormat] = useState(false);
  const [fb, setFb] = useState<Feedback | null>(null);
  const [flagged, setFlagged] = useState(false);
  const [summary, setSummary] = useState<{ mode: DrillMode; n: number; right: number; record: boolean; best: number; runId: string } | null>(null);
  const [reviewOpen, setReviewOpen] = useState<Set<string>>(new Set());
  const [, tick] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  /** Fin de séance en cours (le Sprint se termine pendant un rafraîchissement : une seule fois). */
  const ending = useRef(false);
  /** « Refaire » (V2.2a) : modules imposés par le lien (#/seance/entraineur?modules=pct,frac), sans toucher aux réglages. */
  const [forced] = useState(forcedModules);
  const [ops] = useState(forcedOps);
  // Ouvert depuis une fiche méthode (« S'entraîner ») : #/seance/entraineur?modules=num&ops=divisors&fiche=F03
  const [fiche] = useState(() => FICHES.find((f) => f.id === /[?&]fiche=(F\d{2})/.exec(location.hash)?.[1]) ?? null);
  useWakeLock(!!run);

  const load = async () => {
    const d = await db();
    const [s, r, f, log] = await Promise.all([getSettings(d), getDrills(d), getFlags(d), getLogEntries(d)]);
    setSettings(s);
    setRecords(r);
    setFlags(f);
    setLogged(new Set(log.map((e) => e.attemptId)));
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => tick((x) => x + 1), 200);
    return () => clearInterval(t);
  }, [run?.id]);
  useEffect(() => {
    if (run && !fb) inputRef.current?.focus();
  }, [run?.cur.q.id, fb]);

  if (!settings) return <p class="muted">Chargement…</p>;
  const ds = settings.drill;
  const excl = excludedIds(flags);
  const kept = records.filter((r) => !excl.has(r.id));

  const saveDrill = async (patch: Partial<Settings['drill']>) => {
    const next = { ...settings, drill: { ...settings.drill, ...patch } };
    setSettings(next);
    await saveSettings(await db(), next);
    return next;
  };

  /** Question suivante : reprise due, sinon module tiré au sort (pondéré par la réussite). */
  const nextQuestion = (r: Pick<Run, 'count' | 'retries'>, s: Settings): { cur: Run['cur']; retries: Retry[]; count: number } => {
    const count = r.count + 1;
    const due = dueRetry(r.retries, count, forced ?? s.drill.selected);
    if (due) return { cur: { q: regenerateDrill(due.retry.ref), retry: true, t0: performance.now() }, retries: due.rest, count };
    const m = chooseModule(forced ?? s.drill.selected, (x) => accuracyOf(kept, x), Math.random());
    let q = generateDrill(m, s.drill.levels[m] ?? 1, freshSeed())!;
    if (ops) {
      // Piège ciblé : un sous-type imposé, dans le module tiré, sinon dans un autre module imposé qui l'a.
      // Sous-type absent au niveau courant (ex. reste d'une puissance : niveau 3 et plus) : niveau le plus proche.
      const order = [m, ...(forced ?? s.drill.selected).filter((x) => x !== m)];
      search: for (const mod of order) {
        const L0 = s.drill.levels[mod] ?? 1;
        for (const L of [L0, ...[1, 2, 3, 4, 5].filter((x) => x !== L0).sort((a, b) => Math.abs(a - L0) - Math.abs(b - L0) || b - a)]) {
          const v = generateDrillForOps(mod, L, ops, 200);
          if (v) {
            q = v;
            break search;
          }
        }
      }
    }
    return { cur: { q, retry: false, t0: performance.now() }, retries: r.retries, count };
  };

  const start = () => {
    setSummary(null);
    setFb(null);
    setInput('');
    const n = nextQuestion({ count: 0, retries: [] }, settings);
    setRun({ id: uuid(), mode: ds.mode, startedMs: Date.now(), answered: 0, right: 0, ...n });
  };

  const end = async (r: Run) => {
    if (ending.current) return;
    ending.current = true;
    let record = false;
    let best = ds.bestSprint;
    if (r.mode === 'sprint' && r.right > ds.bestSprint) {
      record = true;
      best = r.right;
      await saveDrill({ bestSprint: r.right });
    }
    setSummary({ mode: r.mode, n: r.answered, right: r.right, record, best, runId: r.id });
    setReviewOpen(new Set());
    setRun(null);
    setFb(null);
    await load();
    ending.current = false;
  };

  // Sprint : fin à 3 min, même au milieu d'une question.
  if (run && run.mode === 'sprint' && runOver('sprint', run.answered, run.startedMs, Date.now())) void end(run);

  const submit = async (skip = false) => {
    if (!run || fb) return;
    const x = skip ? Number.NaN : parseAnswer(input);
    if (!skip && !Number.isFinite(x)) {
      setFormat(true);
      return;
    }
    setFormat(false);
    const q = run.cur.q;
    const seconds = Math.round(((performance.now() - run.cur.t0) / 1000) * 10) / 10;
    const ok = !skip && isRight(q, x);
    const before = ds.levels[q.module] ?? 1;
    const progress = applyAnswer({ levels: ds.levels, streaks: ds.streaks }, q.module, ok, seconds, q.target);
    const now = new Date();
    const rec: DrillRecord = {
      id: uuid(),
      ref: q.id,
      module: q.module,
      sub: q.sub,
      level: q.level,
      at: now.toISOString(),
      localDate: localDateOf(now, settings.timeZone),
      given: skip ? '(passé)' : input.trim(),
      correct: ok,
      seconds,
      target: q.target,
      mode: run.mode,
      runId: run.id,
      retry: run.cur.retry,
      levelBefore: before,
      levelAfter: progress.levels[q.module] ?? before,
    };
    await addDrill(await db(), rec);
    await saveDrill(progress);
    setRecords((x) => [...x, rec]);
    const retries = ok ? run.retries : scheduleRetry(run.retries, q.id, q.module, run.count, Math.random());
    const next = { ...run, answered: run.answered + 1, right: run.right + (ok ? 1 : 0), retries };
    setRun(next);
    setFlagged(false);
    setFb({ ok, skipped: skip, slow: ok && seconds > q.target, seconds, given: rec.given, record: rec });
  };

  const goNext = async () => {
    if (!run) return;
    if (runOver(run.mode, run.answered, run.startedMs, Date.now())) return end(run);
    const s = (await getSettings(await db())) ?? settings;
    setSettings(s);
    const n = nextQuestion(run, s);
    setRun({ ...run, ...n });
    setFb(null);
    setInput('');
    setFlagged(false);
  };

  const markDoubtful = async () => {
    if (!run) return;
    if (fb) {
      await flagDrill(run.cur.q, fb.record, fb.given);
      setFlagged(true);
      await load();
      return;
    }
    if (!window.confirm('Marquer cette question comme douteuse ?\nElle sera passée sans être comptée et ira dans « À examiner » (Plus).')) return;
    await flagDrill(run.cur.q, null, input.trim());
    await load();
    const s = (await getSettings(await db())) ?? settings;
    const n = nextQuestion(run, s);
    setRun({ ...run, ...n });
    setInput('');
  };

  const toLog = async (r: DrillRecord) => {
    let q: DrillQuestion;
    try {
      q = regenerateDrill(r.ref);
    } catch {
      return;
    }
    await putLogEntry(await db(), entryFromDrill(r, { moduleLabel: DRILL_LABEL[r.module], sub: r.sub, question: plainText(q.text), expected: q.display }, new Date()));
    setLogged((x) => new Set(x).add(r.id));
  };

  // ------------------------------------------------------------------ séance en cours
  if (run) {
    const q = run.cur.q;
    const secs = fb ? fb.seconds : (performance.now() - run.cur.t0) / 1000;
    const left = Math.max(0, SPRINT_MS - (Date.now() - run.startedMs));
    const bar = run.mode === 'sprint' ? 100 - left / (SPRINT_MS / 100) : Math.min(100, (secs / q.target) * 100);
    const late = run.mode === 'sprint' ? left < 30_000 : secs > q.target;
    return (
      <div class="drill" data-testid="drill-run">
        <div class="drill-meta">
          <span class="tag">{DRILL_LABEL[q.module]}</span>
          <span class="tag">{q.sub}</span>
          <span class="tag">Niveau {q.level}/5</span>
          <span class="tag">Cible {q.target} s</span>
          {run.cur.retry && <span class="tag retry" data-testid="retry-tag">Reprise d’une erreur</span>}
        </div>
        <div class={`drill-bar ${late ? 'late' : ''}`} aria-hidden="true">
          <i style={{ width: `${bar}%` }} />
        </div>
        <p class="small muted" data-testid="drill-info">
          {run.mode === 'sprint'
            ? `Sprint : ${Math.ceil(left / 1000)} s · ${run.right} bonne${run.right > 1 ? 's' : ''} réponse${run.right > 1 ? 's' : ''}`
            : run.mode === 'series'
              ? `Série : ${run.answered}/${SERIES_LENGTH}`
              : `Infini · question n° ${run.count}`}
          {run.answered ? ` · ${Math.round((run.right / run.answered) * 100)} % de réussite` : ''}
        </p>
        <p class={`drill-q ${q.long ? 'long' : ''}`} data-testid="drill-q" data-drill-id={q.id}>
          <MathText text={q.text} />
        </p>
        {q.hint && <p class="small muted">({q.hint})</p>}
        {fb && (
          <div class={`report ${fb.ok ? 'ok' : 'ko'}`} data-testid="drill-feedback">
            <strong>{fb.ok ? (fb.slow ? 'Juste, mais lent' : 'Juste') : fb.skipped ? 'Passé' : 'Faux'}</strong> — réponse : <strong>{q.display}</strong> · {fmt(fb.seconds)} s (cible {q.target} s)
            <p class="drill-exp">{q.explanation}</p>
          </div>
        )}
        {flagged ? (
          <p class="small notice" data-testid="flagged">
            Marquée douteuse : exclue des statistiques et du niveau, à retrouver dans Plus › À examiner.
          </p>
        ) : (
          <button class="btn link" data-testid="flag-doubtful" onClick={() => void markDoubtful()}>
            Question douteuse
          </button>
        )}
        <form
          class="drill-answer"
          onSubmit={(e) => {
            e.preventDefault();
            if (fb) void goNext();
            else void submit();
          }}
        >
          <input
            ref={inputRef}
            class="drill-input"
            type="text"
            inputMode="decimal"
            enterKeyHint={fb ? 'next' : 'done'}
            autoComplete="off"
            autoCorrect="off"
            spellcheck={false}
            aria-label="Ta réponse"
            data-testid="drill-input"
            value={input}
            disabled={!!fb}
            onInput={(e) => setInput((e.target as HTMLInputElement).value)}
          />
          {format && <p class="small ko-text">Format non reconnu. Exemples : 37.5 · 37,5 · 3/8 · −12</p>}
          <div class="answer-actions">
            {!fb && (
              <button type="button" class="btn" onClick={() => void submit(true)}>
                Passer
              </button>
            )}
            <button type="submit" class="btn primary grow" data-testid="drill-go">
              {fb ? 'Suivante' : 'Valider'}
            </button>
          </div>
          <button type="button" class="btn link" onClick={() => void end(run)}>
            Terminer
          </button>
        </form>
      </div>
    );
  }

  // ------------------------------------------------------------------ préparation, bilan, statistiques
  const stats = moduleStats(kept, new Set());
  const days = dayStats(kept, new Set(), todayLocal(new Date(), settings.timeZone));
  const errors = drillErrors(kept, new Set()).slice(0, 40);
  const toggle = (m: DrillModule) => {
    const sel = ds.selected.includes(m) ? ds.selected.filter((x) => x !== m) : [...ds.selected, m];
    if (sel.length) void saveDrill({ selected: sel });
  };
  return (
    <div class="drill" data-testid="drill-setup">
      <button class="btn link" onClick={onExit}>
        ← Retour à Séance
      </button>
      {summary && (
        <section class="card" data-testid="drill-summary">
          <h2>{summary.mode === 'sprint' ? 'Sprint terminé' : summary.mode === 'series' ? 'Série terminée' : 'Séance terminée'}</h2>
          <p class="big-score">
            {summary.right} / {summary.n}
          </p>
          <p>
            {summary.n ? Math.round((summary.right / summary.n) * 100) : 0} % de réussite
            {summary.mode === 'sprint' && ` · record : ${summary.best} bonnes réponses en 3 min`}
          </p>
          {summary.record && <p><strong>Nouveau record de sprint.</strong></p>}
          {(() => {
            // « Revoir » : questions ratées ou douteuses de cette séance, régénérées depuis leur identifiant.
            const toReview = records.filter((r) => r.runId === summary.runId && (!r.correct || excludedIds(flags).has(r.id)));
            if (!toReview.length) return null;
            return (
              <ul class="review-list" data-testid="drill-review">
                {toReview.map((r) => {
                  let q: DrillQuestion | null = null;
                  try {
                    q = regenerateDrill(r.ref);
                  } catch {
                    q = null;
                  }
                  const open = reviewOpen.has(r.id);
                  return (
                    <li key={r.id} data-testid="drill-review-item">
                      <div class="doubt-row">
                        <span class="small">
                          {DRILL_LABEL[r.module]} · {r.sub} · {r.correct ? 'juste' : r.given === '(passé)' ? 'passée' : 'faux'}
                          {excludedIds(flags).has(r.id) ? ' · douteuse' : ''}
                        </span>
                        <button
                          class="btn"
                          aria-expanded={open}
                          data-testid="drill-review-toggle"
                          onClick={() => setReviewOpen((x) => (x.has(r.id) ? new Set([...x].filter((y) => y !== r.id)) : new Set(x).add(r.id)))}
                        >
                          {open ? 'Masquer' : 'Revoir'}
                        </button>
                      </div>
                      {open &&
                        (q ? (
                          <div class="drill-review-body">
                            <p class="drill-q long">
                              <MathText text={q.text} />
                            </p>
                            {q.hint && <p class="small muted">({q.hint})</p>}
                            <p class="small">
                              Ta réponse : <strong>{r.given}</strong> · bonne réponse : <strong>{q.display}</strong> · {fmt(r.seconds)} s (cible {q.target} s)
                            </p>
                            <p class="drill-exp">{q.explanation}</p>
                          </div>
                        ) : (
                          <p class="small muted">Question d’une version antérieure : elle ne peut plus être réaffichée.</p>
                        ))}
                    </li>
                  );
                })}
              </ul>
            );
          })()}
        </section>
      )}
      <section class="card">
        <h2>Calcul mental (entraîneur)</h2>
        {forced && (
          <p class="small notice" data-testid="drill-forced">
            {fiche ? `Fiche ${fiche.id} · ${fiche.title} : ` : 'Variantes : '}
            {forced.map((m) => DRILL_LABEL[m]).join(' + ')} seulement{ops ? ` (${fiche ? 'sous-type ciblé' : 'piège ciblé'} : ${ops.join(', ')})` : ''}, pour cette
            séance (tes modules cochés ne changent pas).{' '}
            <a href="#/seance/entraineur">Tous mes modules</a>
          </p>
        )}
        <p class="muted small">
          Questions en anglais, à taper au clavier (37.5 ou 37,5 · 3/8 · −12). Le niveau d’un module monte après 3 bonnes réponses dans le temps cible
          et baisse après une erreur. Les erreurs reviennent 4 à 8 questions plus tard.
        </p>
        <div class="chips" role="group" aria-label="Modules" hidden={!!forced}>
          {DRILL_MODULES.map((m) => (
            <button key={m} class={`chip-btn ${ds.selected.includes(m) ? 'on' : ''}`} aria-pressed={ds.selected.includes(m)} onClick={() => toggle(m)}>
              {DRILL_LABEL[m]} · niv. {ds.levels[m] ?? 1}
            </button>
          ))}
        </div>
        <div class="chips" role="group" aria-label="Mode">
          {(['infinite', 'sprint', 'series'] as DrillMode[]).map((m) => (
            <button key={m} class={`chip-btn ${ds.mode === m ? 'on' : ''}`} aria-pressed={ds.mode === m} onClick={() => void saveDrill({ mode: m })}>
              {DRILL_MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <button class="btn primary wide" data-testid="drill-start" onClick={start}>
          Commencer
        </button>
      </section>

      <details class="card" data-testid="drill-stats">
        <summary>
          <h2 class="inline">Statistiques</h2>
        </summary>
        <div class="table-wrap">
          <table class="detail">
            <thead>
              <tr>
                <th>Module</th>
                <th>Niveau</th>
                <th>Questions</th>
                <th>Réussite</th>
                <th>Temps moyen</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.module}>
                  <td>{DRILL_LABEL[s.module]}</td>
                  <td>{ds.levels[s.module] ?? 1}/5</td>
                  <td>{s.n}</td>
                  <td>{s.n ? `${Math.round((s.right / s.n) * 100)} %` : '—'}</td>
                  <td>{s.n ? `${fmt(Math.round(s.avgSec * 10) / 10)} s` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>14 derniers jours</h3>
        <div class="table-wrap">
          <table class="detail">
            <thead>
              <tr>
                <th>Jour</th>
                <th>Questions</th>
                <th>Réussite</th>
                <th>Temps moyen</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <td>{formatFr(d.date, false)}</td>
                  <td>{d.n}</td>
                  <td>{d.n ? `${Math.round((d.right / d.n) * 100)} %` : '—'}</td>
                  <td>{d.n ? `${fmt(Math.round(d.avgSec * 10) / 10)} s` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p class="small muted">Sprint : record de {ds.bestSprint} bonnes réponses en 3 min. Questions douteuses exclues.</p>
      </details>

      <details class="card" data-testid="drill-errors">
        <summary>
          <h2 class="inline">Erreurs de calcul ({errors.length})</h2>
        </summary>
        <p class="small muted">Elles ne vont pas au carnet d’elles-mêmes ; « Au carnet » en ajoute une, avec J+3 et J+10.</p>
        <ul class="drill-errors">
          {errors.map((r) => {
            let text = r.ref;
            let right = '';
            try {
              const q = regenerateDrill(r.ref);
              text = plainText(q.text);
              right = q.display;
            } catch {
              /* version antérieure : on garde l'identifiant */
            }
            return (
              <li key={r.id}>
                <p class="small muted">
                  {formatFr(r.localDate, false)} · {DRILL_LABEL[r.module]} · {r.sub} · {Math.round(r.seconds)} s
                </p>
                <p>{text}</p>
                <p class="small">
                  Ta réponse : {r.given} · bonne réponse : <strong>{right}</strong>
                </p>
                {logged.has(r.id) ? (
                  <p class="small muted">Au carnet.</p>
                ) : (
                  <button class="btn" data-testid="drill-to-log" onClick={() => void toLog(r)}>
                    Au carnet
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}
