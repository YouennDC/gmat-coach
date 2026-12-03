import { useState } from 'preact/hooks';
import { NAMED_ERRORS, type GIQuestion, type GenResponse, type TAQuestion } from '../gen/types';
import { fmt, taLabels } from '../gen/ta';
import { ChartSvg } from './ChartSvg';

/** Mise à jour fonctionnelle : part toujours du dernier état (deux touches rapides ne s'écrasent pas). */
type Update = (fn: (prev: GenResponse | null) => GenResponse) => void;

/**
 * Affichage d'une question générée (anglais). `response` est contrôlée par le lecteur ;
 * `feedback` affiche la correction (après validation, ou en fin de séance).
 */
export function GenView(props: { q: TAQuestion | GIQuestion; response: GenResponse | null; onChange: Update; feedback: boolean }) {
  return props.q.kind === 'TA' ? <TAView {...props} q={props.q} /> : <GIView {...props} q={props.q} />;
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
      <div class="table-wrap ta-wrap">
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
      </div>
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
