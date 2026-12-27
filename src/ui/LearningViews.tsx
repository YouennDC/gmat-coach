// Mode Apprentissage des erreurs (V2.2a) : Mes règles, Mes erreurs types (+ Calcul mental), Refaire,
// Revue de la semaine, « Tes 3 règles » avant une séance.

import { useState } from 'preact/hooks';
import { db, putCard } from '../db/db';
import { TYPES, type QType } from '../domain/books';
import { formatFr, type LocalDate } from '../domain/dates';
import type { DrillRecord } from '../domain/drills';
import {
  MIN_DRILL_ANSWERS,
  REDO_BATCH,
  TREND_LABEL,
  VARIANT_MODULES,
  calcBlock,
  countable,
  errorTypes,
  familyLabel,
  redoList,
  reviewCard,
  ruleCards,
  weeklyReview,
  weeklyText,
  type Card,
  type ErrorType,
  type RuleCard,
} from '../domain/learning';
import { TRAPS, entryLabel, type LogEntry, type Trap } from '../domain/log';
import { regenerate, type GeneratedQuestion } from '../gen/index';
import { NAMED_ERRORS, type NamedError } from '../gen/types';
import { TRAP_VARIANTS, chosenErrors, generateWithTrap } from '../gen/variants';
import type { Attempt } from '../domain/session';
import type { Settings } from '../domain/settings';
import { DRILL_LABEL, type DrillModule } from '../gen/drill';
import type { GenType } from '../gen/index';
import { copyText } from './flagActions';
import { refreshBadge } from './badge';
import { startGeneratedSession, startSession } from './sessionActions';

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)} %`);

// ---------------------------------------------------------------------------
// Mes règles
// ---------------------------------------------------------------------------

export function RulesTab(props: { entries: LogEntry[]; cards: Card[]; today: LocalDate; settings: Settings; onChange: () => void }) {
  const { due, later } = ruleCards(props.entries, props.cards, props.today);
  const [run, setRun] = useState<RuleCard[] | null>(null);
  const [k, setK] = useState(0);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState({ knew: 0, again: 0 });

  if (run) {
    const cur = run[k];
    if (!cur)
      return (
        <section class="card" data-testid="rules-done">
          <h2>Révision terminée</h2>
          <p>
            {done.knew} sue{done.knew > 1 ? 's' : ''} · {done.again} à revoir
          </p>
          <button
            class="btn primary wide"
            onClick={() => {
              setRun(null);
              props.onChange();
            }}
          >
            Retour à Mes règles
          </button>
        </section>
      );
    const answer = async (knew: boolean) => {
      await putCard(await db(), reviewCard(cur.card, knew, props.today, props.settings.cardIntervals));
      void refreshBadge();
      setDone((d) => (knew ? { ...d, knew: d.knew + 1 } : { ...d, again: d.again + 1 }));
      setShown(false);
      setK((x) => x + 1);
    };
    return (
      <section class="card rule-card" data-testid="rule-card">
        <p class="small muted">
          Carte {k + 1}/{run.length} · boîte {cur.card.box} · {entryLabel(cur.entry)} · {familyLabel(cur.entry.family, cur.entry.type)}
        </p>
        <h2>Ce qui a cassé</h2>
        <p data-testid="rule-front">{cur.entry.broke || `${cur.entry.result} · ${cur.entry.notion}`}</p>
        {shown ? (
          <>
            <h2>Ma règle</h2>
            <p class="rule-back" data-testid="rule-back">
              {cur.entry.rule}
            </p>
            <div class="answer-actions">
              <button class="btn grow" onClick={() => void answer(false)}>
                À revoir
              </button>
              <button class="btn primary grow" onClick={() => void answer(true)}>
                Je savais
              </button>
            </div>
          </>
        ) : (
          <button class="btn primary wide" onClick={() => setShown(true)}>
            Voir ma règle
          </button>
        )}
        <button class="btn link" onClick={() => (setRun(null), props.onChange())}>
          Arrêter
        </button>
      </section>
    );
  }

  return (
    <div data-testid="rules-tab">
      <p class="small">
        Une carte par erreur dont tu as écrit la « Correction / règle ». Recto : ce qui a cassé ; verso : ta règle. Boîtes de {props.settings.cardIntervals.join(', ')} jours.
      </p>
      {due.length ? (
        <button
          class="btn primary wide"
          data-testid="rules-start"
          onClick={() => {
            setRun(due);
            setK(0);
            setShown(false);
            setDone({ knew: 0, again: 0 });
          }}
        >
          Réviser les {due.length} carte{due.length > 1 ? 's' : ''} due{due.length > 1 ? 's' : ''}
        </button>
      ) : (
        <p class="muted">{due.length + later.length ? 'Aucune carte due aujourd’hui.' : 'Aucune carte : écris une « Correction / règle » dans le carnet pour en créer.'}</p>
      )}
      {later.length > 0 && (
        <details class="why">
          <summary>À venir ({later.length})</summary>
          <ul>
            {later.slice(0, 20).map((x) => (
              <li key={x.card.id}>
                {formatFr(x.card.due, false)} · boîte {x.card.box} · {x.entry.rule}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mes erreurs types
// ---------------------------------------------------------------------------

function TypeList({ list, kind }: { list: ErrorType[]; kind: 'recent' | 'total' }) {
  if (!list.length) return <p class="muted small">Pas encore d’erreur avec une cause saisie.</p>;
  return (
    <ol class="types-list">
      {list.map((t) => (
        <li key={`${t.family}|${t.cause}`} data-testid="error-type">
          <details>
            <summary>
              <strong>{t.label}</strong> · {kind === 'recent' ? t.recent : t.total} · <span class={`trend trend-${t.trend}`}>{TREND_LABEL[t.trend]}</span>
            </summary>
            <p class="small muted">
              14 derniers jours : {t.recent} · 14 jours d’avant : {t.previous} · depuis le début : {t.total}
            </p>
            {t.notions.length > 0 && (
              <ul class="small">
                {t.notions.slice(0, 6).map((n) => (
                  <li key={n.notion}>
                    {n.notion} ({n.count})
                  </li>
                ))}
              </ul>
            )}
          </details>
        </li>
      ))}
    </ol>
  );
}

export function TypesTab(props: { entries: LogEntry[]; drills: DrillRecord[]; excluded: Set<string>; today: LocalDate }) {
  const t = errorTypes(props.entries, props.today);
  const calc = calcBlock(props.drills, props.excluded, props.today);
  return (
    <div data-testid="types-tab">
      <section class="card">
        <h2>Mes erreurs types · 14 derniers jours</h2>
        <TypeList list={t.recent} kind="recent" />
        <h2>Depuis le début</h2>
        <TypeList list={t.allTime} kind="total" />
        {t.noCause.total > 0 && (
          <p class="small notice" data-testid="no-cause">
            {t.noCause.total} erreur{t.noCause.total > 1 ? 's' : ''} sans cause saisie ({t.noCause.recent} sur 14 jours) : complète-les dans le carnet pour qu’elles
            comptent ici.
          </p>
        )}
        {t.traps.length > 0 && (
          <>
            <h3>Pièges</h3>
            <ul class="small">
              {t.traps.map((x) => (
                <li key={x.trap}>
                  {x.label} : {x.recent} sur 14 jours · {x.total} depuis le début
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section class="card" data-testid="calc-block">
        <h2>Calcul mental (entraîneur)</h2>
        <p class="small muted">Taux d’erreur par module, à part des questions. Au moins {MIN_DRILL_ANSWERS} réponses pour conclure.</p>
        <div class="table-wrap">
          <table class="detail">
            <thead>
              <tr>
                <th>Module</th>
                <th>14 jours</th>
                <th>Avant</th>
                <th>Depuis le début</th>
              </tr>
            </thead>
            <tbody>
              {calc.map((r) => (
                <tr key={r.module}>
                  <td>{r.label}</td>
                  <td>
                    {r.recentRate === null ? `données insuffisantes (${r.recentN})` : `${pct(r.recentRate)} (${r.recentN})`}
                    {r.trend ? ` ${TREND_LABEL[r.trend].split(' ')[0]}` : ''}
                  </td>
                  <td>{pct(r.previousRate)}</td>
                  <td>{r.totalRate === null ? `— (${r.total})` : `${pct(r.totalRate)} (${r.total})`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <WeeklyReviewCard entries={props.entries} drills={props.drills} excluded={props.excluded} today={props.today} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Revue de la semaine (dimanche dans Aujourd'hui, et toujours dans Erreurs types)
// ---------------------------------------------------------------------------

export function WeeklyReviewCard(props: { entries: LogEntry[]; drills: DrillRecord[]; excluded: Set<string>; today: LocalDate; sunday?: boolean }) {
  const w = weeklyReview(props.entries, props.drills, props.excluded, props.today);
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <section class="card" data-testid="weekly-review">
      <h2>{props.sunday ? 'Revue du dimanche' : 'Revue des 7 derniers jours'}</h2>
      <p class="small muted">
        Du {formatFr(w.from, false)} au {formatFr(w.to, false)} : {w.total} erreur{w.total > 1 ? 's' : ''} au carnet
        {w.calc.length ? `, ${w.calc.reduce((s, c) => s + c.errors, 0)} en calcul mental` : ''}.
      </p>
      <div class="table-wrap">
        <table class="detail" data-testid="weekly-matrix">
          <thead>
            <tr>
              <th>Section</th>
              {w.causes.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {w.sections.map((s) => (
              <tr key={s}>
                <td>{s}</td>
                {w.causes.map((c) => (
                  <td key={c}>{w.matrix[s]![c] || ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="small">Par type : {w.byType.map((t) => `${t.label} ${t.count}`).join(' · ') || '—'}</p>
      <p class="small">Par livre : {w.byBook.map((b) => `${b.book} ${b.count}`).join(' · ') || '—'}</p>
      {w.calc.length > 0 && <p class="small">Calcul mental : {w.calc.map((c) => `${c.label} ${c.errors}/${c.n}`).join(' · ')}</p>}
      <button
        class="btn primary wide"
        data-testid="copy-weekly"
        onClick={async () => setCopied(await copyText(weeklyText(w, props.entries)))}
      >
        Copier le résumé pour Claude
      </button>
      {copied !== null && (
        <p class="small" role="status" data-testid="weekly-copied">
          {copied ? 'Résumé copié.' : 'Copie impossible ici.'}
        </p>
      )}
      {copied === false && <textarea class="copy-fallback" readOnly rows={8} value={weeklyText(w, props.entries)} />}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Refaire
// ---------------------------------------------------------------------------

export function RedoTab(props: { entries: LogEntry[]; attempts: Attempt[]; excluded: Set<string>; settings: Settings; today: LocalDate }) {
  const [withToday, setWithToday] = useState(false);
  const { older, todays } = redoList(props.attempts, props.excluded, props.today);
  const failed = withToday ? [...older, ...todays] : older;
  const types = [...new Set(failed.map((a) => a.type))];
  // Variantes : modules de l'entraîneur des familles calculables, et générateurs des erreurs générées.
  const officialFamilies = new Map<string, number>();
  for (const e of props.entries.filter(countable)) if (e.source === 'official' && VARIANT_MODULES[e.family]) officialFamilies.set(e.family, (officialFamilies.get(e.family) ?? 0) + 1);
  const genTypes = new Map<GenType, number>();
  for (const e of props.entries)
    if (!e.doubtful && e.source === 'generated' && ['TA', 'GI', 'MSR', 'DS', 'TPA'].includes(e.type)) {
      const lv = Number(/niveau (\d)/.exec(e.notion)?.[1] ?? props.settings.genLevels[e.type] ?? 1);
      genTypes.set(e.type as GenType, Math.max(genTypes.get(e.type as GenType) ?? 0, lv));
    }
  return (
    <div data-testid="redo-tab">
      <section class="card">
        <h2>Questions officielles ratées ({older.length + todays.length})</h2>
        <p class="small muted">Dernière tentative fausse ou devinée, de la plus ancienne à la plus récente. L’énoncé reste dans ton PDF.</p>
        {todays.length > 0 && (
          <div class="chips">
            <button class={`chip-btn ${withToday ? 'on' : ''}`} aria-pressed={withToday} data-testid="redo-today" onClick={() => setWithToday(!withToday)}>
              Inclure les erreurs du jour ({todays.length})
            </button>
          </div>
        )}
        {failed.length ? (
          <>
            {failed.length > REDO_BATCH && (
              <button
                class="btn primary wide"
                data-testid="redo-oldest"
                onClick={() => void startSession({ refs: failed.slice(0, REDO_BATCH).map((a) => a.ref), label: 'Refaire : les plus anciennes' })}
              >
                Refaire les {REDO_BATCH} plus anciennes
              </button>
            )}
            <button
              class={`btn wide ${failed.length > REDO_BATCH ? '' : 'primary'}`}
              data-testid="redo-all"
              onClick={() => void startSession({ refs: failed.map((a) => a.ref), label: 'Refaire : questions ratées' })}
            >
              Refaire {failed.length > 1 ? `les ${failed.length} questions` : 'la question'}
            </button>
            <div class="chips">
              {types.map((t) => {
                const refs = failed.filter((a) => a.type === t).map((a) => a.ref);
                return (
                  <button key={t} class="chip-btn" onClick={() => void startSession({ refs, label: `Refaire : ${TYPES[t].label}` })}>
                    {TYPES[t].label} ({refs.length})
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <p class="muted small">{todays.length ? 'Rien d’ancien à refaire. Mieux vaut attendre demain pour les erreurs du jour.' : 'Aucune question ratée à refaire.'}</p>
        )}
      </section>
      <section class="card" data-testid="variants">
        <h2>Variantes générées</h2>
        <p class="small muted">
          Même notion, nouvelles données : le module de l’entraîneur pour les familles calculables, le même générateur (et le même niveau) pour les questions
          générées. Pour viser le piège précis, utilise « Variantes par piège » plus bas.
        </p>
        <div class="chips">
          {[...officialFamilies.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([fam, n]) => {
              const mods = VARIANT_MODULES[fam]!;
              return (
                <a key={fam} class="chip-btn" data-testid="variant-drill" href={`#/seance/entraineur?modules=${mods.join(',')}`}>
                  {familyLabel(fam)} ({n}) → entraîneur : {mods.map((m) => DRILL_LABEL[m as DrillModule]).join(' + ')}
                </a>
              );
            })}
          {[...genTypes.entries()].map(([t, lv]) => (
            <button
              key={t}
              class="chip-btn"
              data-testid="variant-gen"
              onClick={() => void startGeneratedSession({ types: [t], count: t === 'MSR' ? 3 : 1, level: lv, label: `Variante : ${TYPES[t as QType].label} niv. ${lv}` })}
            >
              Variante {TYPES[t as QType].label} · niv. {lv}
            </button>
          ))}
          {officialFamilies.size + genTypes.size === 0 && <p class="muted small">Pas encore d’erreur sur une notion calculable.</p>}
        </div>
      </section>
      <TrapVariants entries={props.entries} attempts={props.attempts} excluded={props.excluded} />
    </div>
  );
}

/**
 * Variantes qui ciblent le piège précis (V2.3) : erreurs nommées de mes questions générées ratées, et pièges
 * étiquetés dans le carnet. La variante est tirée jusqu'à contenir ce piège ; son identifiant suffit à la rejouer.
 */
function TrapVariants(props: { entries: LogEntry[]; attempts: Attempt[]; excluded: Set<string> }) {
  const [msg, setMsg] = useState<string | null>(null);
  // Erreurs nommées des questions générées ratées (le piège exact dans lequel je suis tombé).
  const gen = new Map<string, { type: GenType; err: NamedError; n: number; level: number }>();
  for (const a of props.attempts) {
    if (!(a.source === 'generated' || a.ref.startsWith('gen:')) || a.correct || props.excluded.has(a.id)) continue;
    let q: GeneratedQuestion;
    try {
      q = regenerate(a.ref);
    } catch {
      continue;
    }
    for (const err of chosenErrors(q, a.response)) {
      const k = `${q.kind}|${err}`;
      const cur = gen.get(k);
      gen.set(k, { type: q.kind, err, n: (cur?.n ?? 0) + 1, level: Math.max(cur?.level ?? 1, q.level) });
    }
  }
  // Pièges étiquetés dans le carnet.
  const traps = new Map<Trap, number>();
  for (const e of props.entries) if (!e.doubtful && e.trap) traps.set(e.trap, (traps.get(e.trap) ?? 0) + 1);
  if (!gen.size && !traps.size) return null;
  const launch = async (type: GenType, level: number, wanted: NamedError[], label: string) => {
    for (const t of wanted) {
      const refs = generateWithTrap(type, level, t);
      if (refs.length) return void startSession({ refs, label: `Variante : ${label}` });
    }
    setMsg(`Aucune question avec ce piège en ${400} essais : réessaie, ou baisse le niveau.`);
  };
  return (
    <section class="card" data-testid="trap-variants">
      <h2>Variantes par piège</h2>
      <p class="small muted">Une nouvelle question qui contient le piège précis où tu es tombé (même générateur, même niveau).</p>
      <ul class="review-list">
        {[...gen.values()]
          .sort((a, b) => b.n - a.n)
          .map((g) => (
            <li key={`${g.type}|${g.err}`} class="doubt-row">
              <span class="small">
                <strong>{TYPES[g.type as QType].label}</strong> · {NAMED_ERRORS[g.err]} ({g.n})
              </span>
              <button class="btn" data-testid="trap-variant-gen" onClick={() => void launch(g.type, g.level, [g.err], `${TYPES[g.type as QType].label} — ${g.err}`)}>
                Variante
              </button>
            </li>
          ))}
        {[...traps.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([trap, n]) => {
            const v = TRAP_VARIANTS[trap];
            return (
              <li key={trap} class="doubt-row">
                <span class="small">
                  <strong>{TRAPS[trap]}</strong> ({n}){v.kind === 'none' ? ` · ${v.reason}` : ` · ${v.label}`}
                </span>
                {v.kind === 'drill' && (
                  <a class="btn" data-testid="trap-variant-drill" href={`#/seance/entraineur?modules=${v.modules.join(',')}&ops=${v.ops.join(',')}`}>
                    Variante
                  </a>
                )}
                {v.kind === 'gen' && (
                  <button class="btn" onClick={() => void launch(v.type, v.minLevel, v.traps, TRAPS[trap])}>
                    Variante
                  </button>
                )}
              </li>
            );
          })}
      </ul>
      {msg && <p class="small notice">{msg}</p>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// « Tes 3 règles » avant une séance
// ---------------------------------------------------------------------------

export function RulesBrief({ rules, types, onHide }: { rules: RuleCard[]; types: QType[]; onHide: () => void }) {
  if (!rules.length) return null;
  return (
    <section class="card rules-brief" data-testid="rules-brief">
      <h2>Tes {rules.length} règle{rules.length > 1 ? 's' : ''} · {types.map((t) => TYPES[t].label).join(', ')}</h2>
      <ol>
        {rules.map((r) => (
          <li key={r.entry.id}>
            {r.entry.broke && <span class="muted">{r.entry.broke} → </span>}
            <strong>{r.entry.rule}</strong>
          </li>
        ))}
      </ol>
      <button class="btn link" onClick={onHide}>
        Masquer
      </button>
    </section>
  );
}
