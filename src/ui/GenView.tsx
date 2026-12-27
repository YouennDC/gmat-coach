import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { NAMED_ERRORS, type DSQuestion, type GIQuestion, type GenResponse, type GeneratedQuestion, type MSRQuestion, type MSRTab, type TAQuestion, type TPAQuestion } from '../gen/types';
import { fmt, taLabels } from '../gen/ta';
import { msrLabels } from '../gen/msr';
import { ChartSvg } from './ChartSvg';

/** Mise à jour fonctionnelle : part toujours du dernier état (deux touches rapides ne s'écrasent pas). */
type Update = (fn: (prev: GenResponse | null) => GenResponse) => void;

/**
 * Affichage d'une question générée (anglais). `response` est contrôlée par le lecteur ;
 * `feedback` affiche la correction (après validation, ou en fin de séance).
 */
export function GenView(props: { q: GeneratedQuestion; response: GenResponse | null; onChange: Update; feedback: boolean }) {
  const q = props.q;
  if (q.kind === 'TA') return <TAView {...props} q={q} />;
  if (q.kind === 'GI') return <GIView {...props} q={q} />;
  if (q.kind === 'TPA') return <TPAView {...props} q={q} />;
  if (q.kind === 'DS') return <DSView {...props} q={q} />;
  return <MSRView {...props} q={q} />;
}

/**
 * Tableau défilant (TA, MSR) : 1re colonne fixe (CSS) et indicateur « ← → » tant que le tableau dépasse la
 * largeur disponible (téléphone en portrait, Split View). Recalculé à chaque changement de taille.
 */
function ScrollTable({ children }: { children: ComponentChildren }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setWide(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);
  return (
    <>
      {wide && (
        <p class="scroll-hint small muted" data-testid="scroll-hint">
          <span aria-hidden="true">← →</span> Fais défiler le tableau ; la 1re colonne reste fixe.
        </p>
      )}
      <div class="table-wrap ta-wrap" ref={wrap} data-wide={wide ? 'true' : undefined}>
        {children}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Multi-Source Reasoning : onglets (un seul visible à la fois) + question
// ---------------------------------------------------------------------------

function MSRTabBody({ tab }: { tab: MSRTab }) {
  return (
    <div class="msr-tab-body">
      {tab.meta && (
        <p class="msr-meta small">
          {tab.meta.map((m) => (
            <span key={m}>
              {m}
              <br />
            </span>
          ))}
        </p>
      )}
      {tab.table && (
        <ScrollTable>
          <table class="ta" data-testid="msr-table">
            <thead>
              <tr>
                <th scope="col">{tab.table.rowHeader}</th>
                {tab.table.columns.map((c) => (
                  <th key={c.label} scope="col" class="msr-th">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tab.table.rows.map((row, i) => (
                <tr key={tab.table!.rowLabels[i]}>
                  <th scope="row">{tab.table!.rowLabels[i]}</th>
                  {row.map((v, k) => (
                    <td key={k}>
                      {tab.table!.columns[k]!.prefix ?? ''}
                      {fmt(v, tab.table!.columns[k]!.decimals)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      )}
      {tab.paragraphs.map((p) => (
        <p key={p}>{p}</p>
      ))}
    </div>
  );
}

function MSRView({ q, response, onChange, feedback }: { q: MSRQuestion; response: GenResponse | null; onChange: Update; feedback: boolean }) {
  const [active, setActive] = useState(0);
  const it = q.item;
  const answers = response?.kind === 'MSR' ? response.answers : it.format === 'mc' ? [null] : it.statements.map(() => null);
  const set = (i: number, v: number | boolean) =>
    onChange((prev) => {
      const next = prev?.kind === 'MSR' ? [...prev.answers] : it.format === 'mc' ? [null] : it.statements.map(() => null as boolean | null);
      next[i] = v;
      return { kind: 'MSR', answers: next };
    });
  const tab = q.tabs[active] ?? q.tabs[0]!;
  return (
    <div class="gen msr" data-testid="gen-msr" data-gen-id={q.id}>
      <section class="msr-sources" aria-label="Sources">
        <div class="msr-tabs" role="tablist" aria-label="Tabs">
          {q.tabs.map((t, i) => (
            <button
              key={t.id}
              role="tab"
              id={`msr-tab-${t.id}`}
              aria-selected={i === active}
              aria-controls="msr-panel"
              class={`msr-tab ${i === active ? 'on' : ''}`}
              onClick={() => setActive(i)}
            >
              {t.title}
            </button>
          ))}
        </div>
        <div id="msr-panel" role="tabpanel" aria-labelledby={`msr-tab-${tab.id}`} data-testid="msr-panel">
          <MSRTabBody tab={tab} />
        </div>
      </section>
      <section class="msr-question">
        <p class="small muted">
          Question {q.index + 1} of 3 · {q.context}
        </p>
        <p data-testid="msr-prompt">{it.prompt}</p>
        {it.format === 'mc' ? (
          <div class="msr-options" role="radiogroup" aria-label="Answer choices">
            {it.options.map((o, k) => {
              const chosen = answers[0] === k;
              const state = feedback ? (k === it.answer ? 'st-ok' : chosen ? 'st-ko' : '') : '';
              return (
                <button key={o} role="radio" aria-checked={chosen} disabled={feedback} class={`ans msr-opt ${chosen ? 'on' : ''} ${state}`} onClick={() => set(0, k)}>
                  <strong>{'ABCDE'[k]}</strong> {o}
                </button>
              );
            })}
          </div>
        ) : (
          <ol class="statements">
            {it.statements.map((s, i) => {
              const [yes, no] = msrLabels(it.format);
              const a = answers[i];
              const ok = a === s.answer;
              return (
                <li key={i} class={feedback ? (ok ? 'st-ok' : 'st-ko') : ''}>
                  <p>{s.text}</p>
                  <div class="yn" role="radiogroup" aria-label={`Statement ${i + 1}`}>
                    {[true, false].map((v) => (
                      <button key={String(v)} class={`ans small-ans ${a === v ? 'on' : ''}`} role="radio" aria-checked={a === v} disabled={feedback} onClick={() => set(i, v)}>
                        {v ? yes : no}
                      </button>
                    ))}
                  </div>
                  {feedback && (
                    <p class="small" data-testid="gen-feedback">
                      <strong>{ok ? 'Correct' : `Incorrect — answer: ${s.answer ? yes : no}`}</strong>. {s.explanation}
                      {!ok && <span class="muted"> Common trap: {NAMED_ERRORS[s.trap]}</span>}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {feedback && it.format === 'mc' && (
          <p class="small" data-testid="gen-feedback">
            <strong>{answers[0] === it.answer ? 'Correct' : `Incorrect — answer: ${'ABCDE'[it.answer]}. ${it.options[it.answer]}`}</strong>. {it.explanation}
            {answers[0] !== it.answer && typeof answers[0] === 'number' && it.errors[answers[0]] && (
              <span class="muted"> Your choice: {NAMED_ERRORS[it.errors[answers[0]]!]}</span>
            )}
          </p>
        )}
      </section>
    </div>
  );
}

function TAView({ q, response, onChange, feedback }: { q: TAQuestion; response: GenResponse | null; onChange: Update; feedback: boolean }) {
  const [sort, setSort] = useState<{ col: number; desc: boolean } | null>(null);
  const answers = response?.kind === 'TA' ? response.answers : q.statements.map(() => null);
  const order = q.rows.map((_, i) => i);
  if (sort) {
    order.sort((a, b) => {
      const va = sort.col < 0 ? q.rowLabels[a]! : q.rows[a]![sort.col]!;
      const vb = sort.col < 0 ? q.rowLabels[b]! : q.rows[b]![sort.col]!;
      const c = typeof va === 'string' ? va.localeCompare(vb as string) : (va as number) - (vb as number);
      return sort.desc ? -c : c;
    });
  }
  const toggle = (col: number) => setSort((s) => (s?.col === col ? { col, desc: !s.desc } : { col, desc: col >= 0 }));
  const [yes, no] = taLabels(q.format);
  const head = (col: number, label: string) => (
    <th key={col} aria-sort={sort?.col === col ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button class="sort" onClick={() => toggle(col)}>
        {label}
        <span aria-hidden="true">{sort?.col === col ? (sort.desc ? ' ▼' : ' ▲') : ' ⇅'}</span>
      </button>
    </th>
  );
  return (
    <div class="gen" data-testid="gen-ta" data-gen-id={q.id}>
      <h3 class="gen-title">{q.title}</h3>
      <ScrollTable>
        <table class="ta" data-testid="ta-table">
          <thead>
            <tr>
              {head(-1, q.rowHeader)}
              {q.columns.map((c, i) => head(i, c.label))}
            </tr>
          </thead>
          <tbody>
            {order.map((i) => (
              <tr key={q.rowLabels[i]}>
                <th scope="row">{q.rowLabels[i]}</th>
                {q.rows[i]!.map((v, c) => (
                  <td key={c}>{fmt(v, q.columns[c]!.decimals)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>
      <details class="why">
        <summary>Column definitions</summary>
        <ul class="small">
          {q.columns.map((c) => (
            <li key={c.key}>
              <strong>{c.label}</strong>: {c.definition}
            </li>
          ))}
        </ul>
      </details>
      <p class="small">{q.instructions}</p>
      <ol class="statements">
        {q.statements.map((s, i) => {
          const a = answers[i];
          const ok = a === s.answer;
          return (
            <li key={i} class={feedback ? (ok ? 'st-ok' : 'st-ko') : ''}>
              <p>{s.text}</p>
              <div class="yn" role="radiogroup" aria-label={`Statement ${i + 1}`}>
                {[true, false].map((v) => (
                  <button
                    key={String(v)}
                    class={`ans small-ans ${a === v ? 'on' : ''}`}
                    role="radio"
                    aria-checked={a === v}
                    disabled={feedback}
                    onClick={() =>
                      onChange((prev) => {
                        const next = prev?.kind === 'TA' ? [...prev.answers] : q.statements.map(() => null as boolean | null);
                        next[i] = v;
                        return { kind: 'TA', answers: next };
                      })
                    }
                  >
                    {v ? yes : no}
                  </button>
                ))}
              </div>
              {feedback && (
                <p class="small" data-testid="gen-feedback">
                  <strong>{ok ? 'Correct' : `Incorrect — answer: ${s.answer ? yes : no}`}</strong>. {s.explanation}
                  {!ok && <span class="muted"> Common trap: {NAMED_ERRORS[s.trap]}</span>}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function GIView({ q, response, onChange, feedback }: { q: GIQuestion; response: GenResponse | null; onChange: Update; feedback: boolean }) {
  const answers = response?.kind === 'GI' ? response.answers : q.blanks.map(() => null);
  return (
    <div class="gen" data-testid="gen-gi" data-gen-id={q.id}>
      <ChartSvg chart={q.chart} />
      <p class="small">{q.instructions}</p>
      <ol class="statements">
        {q.blanks.map((b, i) => {
          const [before, after] = b.text.split('{}');
          const a = answers[i];
          const ok = a === b.answer;
          return (
            <li key={i} class={feedback ? (ok ? 'st-ok' : 'st-ko') : ''}>
              <p class="gi-sentence">
                {before}
                <select
                  aria-label={`Drop-down ${i + 1}`}
                  data-testid={`gi-select-${i}`}
                  value={a === null || a === undefined ? '' : String(a)}
                  disabled={feedback}
                  onChange={(e) => {
                    const v = (e.target as HTMLSelectElement).value;
                    onChange((prev) => {
                      const next = prev?.kind === 'GI' ? [...prev.answers] : q.blanks.map(() => null as number | null);
                      next[i] = v === '' ? null : Number(v);
                      return { kind: 'GI', answers: next };
                    });
                  }}
                >
                  <option value="">Select…</option>
                  {b.options.map((o, k) => (
                    <option key={o} value={k}>
                      {o}
                    </option>
                  ))}
                </select>
                {after}
              </p>
              {feedback && (
                <p class="small" data-testid="gen-feedback">
                  <strong>{ok ? 'Correct' : `Incorrect — answer: ${b.options[b.answer]}`}</strong>. {b.explanation}
                  {!ok && a !== null && a !== undefined && b.errors[a] && <span class="muted"> Your choice: {NAMED_ERRORS[b.errors[a]!]}</span>}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Data Sufficiency : énoncé, deux informations, 5 options toujours dans le même ordre
// ---------------------------------------------------------------------------

function DSView({ q, response, onChange, feedback }: { q: DSQuestion; response: GenResponse | null; onChange: Update; feedback: boolean }) {
  const chosen = response?.kind === 'DS' ? (response.answers[0] ?? null) : null;
  return (
    <div class="gen" data-testid="gen-ds" data-gen-id={q.id}>
      <p data-testid="ds-stem">{q.stem}</p>
      <ol class="ds-statements">
        {q.statements.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div class="msr-options" role="radiogroup" aria-label="Answer choices">
        {q.options.map((o, k) => {
          const on = chosen === k;
          const state = feedback ? (k === q.answer ? 'st-ok' : on ? 'st-ko' : '') : '';
          return (
            <button key={o} role="radio" aria-checked={on} disabled={feedback} class={`ans msr-opt ${on ? 'on' : ''} ${state}`} onClick={() => onChange(() => ({ kind: 'DS', answers: [k] }))}>
              <strong>{'ABCDE'[k]}</strong> {o}
            </button>
          );
        })}
      </div>
      {feedback && (
        <div class="small" data-testid="gen-feedback">
          <p>
            <strong>{chosen === q.answer ? 'Correct' : `Incorrect — answer: ${'ABCDE'[q.answer]}`}</strong>.
            {chosen !== null && q.errors[chosen] && <span class="muted"> Your choice: {NAMED_ERRORS[q.errors[chosen]!]}</span>}
          </p>
          {q.explanation.map((x) => (
            <p key={x}>{x}</p>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Two-Part Analysis : une option par colonne
// ---------------------------------------------------------------------------

function TPAView({ q, response, onChange, feedback }: { q: TPAQuestion; response: GenResponse | null; onChange: Update; feedback: boolean }) {
  const answers = response?.kind === 'TPA' ? response.answers : [null, null];
  const set = (col: number, k: number) =>
    onChange((prev) => {
      const next = prev?.kind === 'TPA' ? [...prev.answers] : [null, null];
      next[col] = k;
      return { kind: 'TPA', answers: next };
    });
  return (
    <div class="gen" data-testid="gen-tpa" data-gen-id={q.id}>
      <p data-testid="tpa-stem">{q.stem}</p>
      <p>{q.ask}</p>
      <table class="tpa-table">
        <thead>
          <tr>
            {q.columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
            <th scope="col">Options</th>
          </tr>
        </thead>
        <tbody>
          {q.options.map((o, k) => (
            <tr key={o}>
              {q.columns.map((c, col) => {
                const on = answers[col] === k;
                const state = feedback ? (q.answers[col] === k ? 'st-ok' : on ? 'st-ko' : '') : '';
                return (
                  <td key={c}>
                    <button role="radio" aria-checked={on} aria-label={`${c}: ${o}`} disabled={feedback} class={`ans tpa-cell ${on ? 'on' : ''} ${state}`} onClick={() => set(col, k)}>
                      {on ? '●' : '○'}
                    </button>
                  </td>
                );
              })}
              <th scope="row">{o}</th>
            </tr>
          ))}
        </tbody>
      </table>
      {feedback && (
        <div class="small" data-testid="gen-feedback">
          {q.columns.map((c, col) => {
            const a = answers[col];
            const e = typeof a === 'number' ? q.errors[col]![a] : null;
            return (
              <p key={c}>
                <strong>
                  {c}: {a === q.answers[col] ? 'Correct' : `Incorrect — answer: ${q.options[q.answers[col]!]}`}
                </strong>
                .{e && <span class="muted"> Your choice: {NAMED_ERRORS[e]}</span>}
              </p>
            );
          })}
          <p>{q.explanation}</p>
        </div>
      )}
    </div>
  );
}
