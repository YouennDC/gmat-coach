import { useEffect, useRef, useState } from 'preact/hooks';
import { db, putLogEntry } from '../db/db';
import { CAUSES, TRAPS, entryLabel, missingRule, stepLabel, type Cause, type LogEntry, type Trap } from '../domain/log';
import { buildDiagnostic } from './diagnostic';
import { copyText } from './flagActions';

/** Délai sans frappe avant l'enregistrement automatique d'un champ libre. */
export const AUTOSAVE_MS = 1000;

type TextField = 'broke' | 'rule' | 'trapOther';

/**
 * Saisie d'une ligne du carnet en 3 touches au plus : cause (1), piège si « Piège » (2).
 * Les puces sont enregistrées aussitôt ; les champs libres pendant la frappe (après 1 s sans saisie),
 * à la sortie du champ, et dès que l'appli passe en arrière-plan ou se ferme.
 */
export function LogEditor({ entry, onChange, compact }: { entry: LogEntry; onChange?: (e: LogEntry) => void; compact?: boolean }) {
  const [e, setE] = useState(entry);
  const [diag, setDiag] = useState<'ok' | 'ko' | null>(null);
  // Toujours partir de la dernière version (deux saisies rapprochées ne s'écrasent pas).
  const latest = useRef(entry);
  const save = async (patch: Partial<LogEntry>) => {
    const next = { ...latest.current, ...patch, updatedAt: new Date().toISOString() };
    latest.current = next;
    dirty.current = false;
    if (timer.current) clearTimeout(timer.current);
    setE(next);
    onChange?.(next);
    await putLogEntry(await db(), next, new Date(next.updatedAt));
  };

  // Champs libres : modification locale immédiate, enregistrement différé.
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = () => {
    if (dirty.current) void save({});
  };
  const type = (field: TextField, value: string) => {
    latest.current = { ...latest.current, [field]: value };
    dirty.current = true;
    setE(latest.current);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, AUTOSAVE_MS);
  };
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      flush(); // en quittant l'écran
    };
  }, []);
  const text = (field: TextField) => ({
    value: e[field],
    onInput: (ev: Event) => type(field, (ev.target as HTMLInputElement | HTMLTextAreaElement).value),
    onBlur: flush,
  });
  const minutes = String(e.minutes).replace('.', ',');
  return (
    <article class={`log-entry ${missingRule(e) ? 'needs-rule' : ''}`} data-testid="log-entry" data-ref={e.ref}>
      <header class="log-head">
        <strong>{entryLabel(e)}</strong>
        <span class={`chip res-${e.result === 'Faux' ? 'ko' : 'warn'}`}>{e.result}</span>
        <span class="muted small">
          {e.section} · {e.type} · {minutes} min{e.notion ? ` · ${e.notion}` : ''}
        </span>
        {e.source === 'generated' && <span class="chip">générée</span>}
        {missingRule(e) && <span class="chip res-ko" data-testid="missing-rule">règle manquante</span>}
      </header>

      <div class="chips" role="group" aria-label={`Cause pour ${entryLabel(e)}`}>
        {CAUSES.map((c: Cause) => (
          <button
            key={c}
            class={`chip-btn ${e.cause === c ? 'on' : ''}`}
            aria-pressed={e.cause === c}
            onClick={() => void save({ cause: e.cause === c ? null : c, trap: c === 'Piège' ? e.trap : null })}
          >
            {c}
          </button>
        ))}
      </div>

      {e.cause === 'Piège' && (
        <div class="chips" role="group" aria-label="Piège">
          {(Object.keys(TRAPS) as Trap[]).map((t) => (
            <button key={t} class={`chip-btn small-chip ${e.trap === t ? 'on' : ''}`} aria-pressed={e.trap === t} onClick={() => void save({ trap: t })}>
              {TRAPS[t]}
            </button>
          ))}
        </div>
      )}
      {e.cause === 'Piège' && e.trap === 'other' && (
        <label class="field">
          <span>Quel piège ?</span>
          <input type="text" {...text('trapOther')} />
        </label>
      )}

      {!compact || e.broke || e.rule || missingRule(e) ? (
        <>
          <label class="field">
            <span>Ce qui a cassé</span>
            <textarea rows={2} {...text('broke')} data-testid="broke-input" />
          </label>
          <label class="field">
            <span>Correction / règle{e.cause === 'Concept' || e.cause === 'Piège' ? ' (à écrire tant que c’est frais)' : ''}</span>
            <textarea rows={2} {...text('rule')} data-testid="rule-input" />
          </label>
        </>
      ) : (
        <details class="why">
          <summary>Ce qui a cassé, correction / règle</summary>
          <label class="field">
            <span>Ce qui a cassé</span>
            <textarea rows={2} {...text('broke')} data-testid="broke-input" />
          </label>
          <label class="field">
            <span>Correction / règle</span>
            <textarea rows={2} {...text('rule')} data-testid="rule-input" />
          </label>
        </details>
      )}
      <p class="muted small">
        {e.date} · J+3 {e.j3DoneAt ? `fait le ${e.j3DoneAt}` : 'à faire'} · J+10 {e.j10DoneAt ? `fait le ${e.j10DoneAt}` : 'à faire'} · {stepLabel(e)}
      </p>
      <div class="doubt-row">
        <button
          class="btn link small"
          data-testid="diagnostic"
          onClick={async () => setDiag((await copyText(await buildDiagnostic(e))) ? 'ok' : 'ko')}
        >
          Préparer un diagnostic IA
        </button>
        {diag && (
          <span class="small" role="status" data-testid="diagnostic-status">
            {diag === 'ok' ? 'Copié : ajoute l’énoncé et colle dans Claude.' : 'Copie impossible ici.'}
          </span>
        )}
      </div>
    </article>
  );
}
