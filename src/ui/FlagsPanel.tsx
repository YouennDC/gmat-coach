// Plus › « À examiner » (V2.1e) : questions générées marquées douteuses, avec copie pour un diagnostic.

import { useEffect, useState } from 'preact/hooks';
import { db, getFlags } from '../db/db';
import { describeRef, flagsReport, type Flag } from '../domain/flags';
import { copyText, unflag } from './flagActions';
import { onDataChanged } from './platform';

export function FlagsPanel() {
  const [flags, setFlags] = useState<Flag[]>([]);
  const [copied, setCopied] = useState<'ok' | 'ko' | null>(null);
  const load = async () => setFlags((await getFlags(await db())).sort((a, b) => b.at.localeCompare(a.at)));
  useEffect(() => {
    void load();
    return onDataChanged(() => void load());
  }, []);

  return (
    <section class="card" data-testid="flags-panel">
      <h2>À examiner ({flags.length})</h2>
      <p class="muted small">
        Questions générées marquées « douteuse » : exclues des statistiques et des niveaux. « Tout copier » donne la graine, le modèle, ta réponse,
        la réponse attendue et le texte de chaque question, à coller dans Claude.
      </p>
      {flags.length === 0 ? (
        <p class="small">Aucune question à examiner.</p>
      ) : (
        <>
          <button
            class="btn primary wide"
            data-testid="copy-flags"
            onClick={async () => {
              setCopied((await copyText(flagsReport(flags))) ? 'ok' : 'ko');
            }}
          >
            Tout copier
          </button>
          {copied && (
            <p class="small" role="status" data-testid="copy-status">
              {copied === 'ok' ? `Copié : ${flags.length} question${flags.length > 1 ? 's' : ''}.` : 'Copie impossible ici : sélectionne le texte ci-dessous.'}
            </p>
          )}
          {copied === 'ko' && <textarea class="copy-fallback" readOnly value={flagsReport(flags)} rows={8} />}
          <ul class="flag-list">
            {flags.map((f) => {
              const d = describeRef(f.ref);
              return (
                <li key={f.id} data-testid="flag-item">
                  <p class="small muted">
                    {f.at.slice(0, 10)} · {f.kind} · niveau {d.level} · graine {d.seed}
                    {f.skipped ? ' · passée avant de répondre' : ''}
                  </p>
                  <p class="small">
                    Ta réponse : {f.myAnswer || '—'} · attendue : <strong>{f.expected}</strong>
                  </p>
                  <details>
                    <summary class="small">Texte de la question</summary>
                    <pre class="flag-text">{f.question}</pre>
                  </details>
                  <button
                    class="btn"
                    onClick={async () => {
                      await unflag(f);
                      await load();
                    }}
                  >
                    Retirer
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
