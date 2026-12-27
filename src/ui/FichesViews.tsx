// Fiches méthode (étape 5a) : Erreurs › Fiches (liste, filtre, recherche, « S'entraîner ») et cartes
// « Fiches » en répétition espacée (recto : Quand ; verso : méthode + piège), aussi dans le mode Minute.

import { Fragment, type ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { db, putCard } from '../db/db';
import { FICHES } from '../content/fiches';
import { THEMES, dueLabel, ficheCards, searchFiches, type Fiche, type FicheCard, type Theme } from '../domain/fiches';
import { reviewCard, type Card } from '../domain/learning';
import type { LocalDate } from '../domain/dates';
import type { Settings } from '../domain/settings';
import { DRILL_LABEL } from '../gen/drill';

/** « **gras** » → <strong>. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

/** Lignes d'un champ : puces « - » → liste, « 1. » → liste numérotée, le reste en paragraphes. */
export function RichLines({ lines }: { lines: string[] }) {
  const out: ComponentChildren[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((t, i) => (
      <li key={i}>
        <Inline text={t} />
      </li>
    ));
    out.push(list.ordered ? <ol key={out.length}>{items}</ol> : <ul key={out.length}>{items}</ul>);
    list = null;
  };
  for (const l of lines) {
    const ul = /^\s*-\s+(.*)$/.exec(l);
    const ol = /^\s*\d+\.\s+(.*)$/.exec(l);
    if (ul || ol) {
      const ordered = !!ol;
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((ul ?? ol)![1]!);
    } else {
      flush();
      out.push(
        <p key={out.length}>
          <Inline text={l} />
        </p>,
      );
    }
  }
  flush();
  return <>{out}</>;
}

export const trainHref = (f: Fiche) =>
  f.drill ? `#/seance/entraineur?modules=${f.drill.module}&ops=${f.drill.ops.join(',')}&fiche=${f.id}` : null;

function FicheBody({ f }: { f: Fiche }) {
  const href = trainHref(f);
  return (
    <div class="fiche-body">
      <p class="small">
        <strong>Quand</strong> : <Inline text={f.quand} />
      </p>
      <h3 class="fiche-h">Méthode</h3>
      <RichLines lines={f.methode} />
      {f.exemple.length > 0 && (
        <>
          <h3 class="fiche-h">Exemple</h3>
          <RichLines lines={f.exemple} />
        </>
      )}
      {f.piege && (
        <p class="fiche-trap">
          <strong>Piège</strong> : <Inline text={f.piege} />
        </p>
      )}
      {f.source && (
        <p class="small muted" data-testid="fiche-source">
          Relire le cours : {f.source}
        </p>
      )}
      {f.source ? null : href ? (
        <a class="btn" href={href} data-testid="fiche-train">
          S’entraîner · {DRILL_LABEL[f.drill!.module]}
        </a>
      ) : (
        <p class="small muted" data-testid="fiche-no-train">
          Pas encore d’exercice chiffré dans l’entraîneur pour cette fiche.
        </p>
      )}
    </div>
  );
}

/** Carte « Fiches » : recto « Quand », verso méthode + piège. Partagée avec le mode Minute. */
export function FicheCardView(props: { fc: FicheCard; header?: string; onAnswer: (knew: boolean) => void | Promise<void> }) {
  const [shown, setShown] = useState(false);
  const f = props.fc.fiche;
  return (
    <section class="card rule-card" data-testid="fiche-card" data-fiche={f.id}>
      <p class="small muted">{props.header ?? `Fiche ${f.id} · boîte ${props.fc.card.box}`}</p>
      <h2>Quand ?</h2>
      <p data-testid="fiche-front">
        <Inline text={f.quand} />
      </p>
      {shown ? (
        <div data-testid="fiche-back">
          <h2>
            {f.id} · {f.title}
          </h2>
          <RichLines lines={f.methode} />
          {f.piege && (
            <p class="fiche-trap">
              <strong>Piège</strong> : <Inline text={f.piege} />
            </p>
          )}
          {f.source && <p class="small muted">Relire le cours : {f.source}</p>}
          <div class="answer-actions">
            <button class="btn grow" onClick={() => void props.onAnswer(false)}>
              À revoir
            </button>
            <button class="btn primary grow" onClick={() => void props.onAnswer(true)}>
              Je savais
            </button>
          </div>
        </div>
      ) : (
        <button class="btn primary wide" data-testid="fiche-show" onClick={() => setShown(true)}>
          Voir la méthode
        </button>
      )}
    </section>
  );
}

export function FichesTab(props: { cards: Card[]; today: LocalDate; settings: Settings; onChange: () => void }) {
  const [query, setQuery] = useState('');
  const [theme, setTheme] = useState<Theme | null>(null);
  const [run, setRun] = useState<FicheCard[] | null>(null);
  const [k, setK] = useState(0);
  const [done, setDone] = useState({ knew: 0, again: 0 });
  const deck = ficheCards(FICHES, props.cards, props.today);

  if (run) {
    const cur = run[k];
    if (!cur)
      return (
        <section class="card" data-testid="fiches-done">
          <h2>Révision terminée</h2>
          <p>
            {done.knew} sue{done.knew > 1 ? 's' : ''} · {done.again} à revoir
          </p>
          <button class="btn primary wide" onClick={() => (setRun(null), props.onChange())}>
            Retour aux fiches
          </button>
        </section>
      );
    return (
      <div>
        <FicheCardView
          key={cur.fiche.id}
          fc={cur}
          header={`Carte ${k + 1}/${run.length} · fiche ${cur.fiche.id} · boîte ${cur.card.box}`}
          onAnswer={async (knew) => {
            await putCard(await db(), reviewCard(cur.card, knew, props.today, props.settings.cardIntervals));
            setDone((d) => (knew ? { ...d, knew: d.knew + 1 } : { ...d, again: d.again + 1 }));
            setK((x) => x + 1);
          }}
        />
        <button class="btn link" onClick={() => (setRun(null), props.onChange())}>
          Arrêter
        </button>
      </div>
    );
  }

  const list = searchFiches(FICHES, query, theme);
  const nextOf = new Map([...deck.later].map((x) => [x.fiche.id, x.card.due]));
  return (
    <div data-testid="fiches-tab">
      <section class="card">
        <p class="small">
          Fiches méthode (F) et cartes de cours (C) : recto « Quand », verso la méthode et le piège. Séparées de « Mes règles ». {deck.unseen > 0 ? `${deck.unseen} fiche${deck.unseen > 1 ? 's' : ''} pas encore vue${deck.unseen > 1 ? 's' : ''} (5 nouvelles par jour au plus).` : ''}
        </p>
        {deck.due.length ? (
          <button
            class="btn primary wide"
            data-testid="fiches-start"
            onClick={() => {
              setRun(deck.due);
              setK(0);
              setDone({ knew: 0, again: 0 });
            }}
          >
            Réviser {deck.due.length} carte{deck.due.length > 1 ? 's' : ''} « Fiches »
          </button>
        ) : (
          <p class="muted small">Aucune carte « Fiches » due aujourd’hui.</p>
        )}
      </section>

      <div class="field">
        <input
          type="search"
          placeholder="Rechercher (ex. reste, PPCM, units digit)"
          aria-label="Rechercher dans les fiches"
          data-testid="fiche-search"
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
      </div>
      <div class="chips" role="group" aria-label="Thème">
        <button class={`chip-btn ${theme === null ? 'on' : ''}`} aria-pressed={theme === null} onClick={() => setTheme(null)}>
          Tous
        </button>
        {THEMES.map((t) => (
          <button key={t} class={`chip-btn ${theme === t ? 'on' : ''}`} aria-pressed={theme === t} onClick={() => setTheme(theme === t ? null : t)}>
            {t}
          </button>
        ))}
      </div>
      <p class="small muted" data-testid="fiche-count">
        {list.length} fiche{list.length > 1 ? 's' : ''}
      </p>
      <ul class="fiche-list">
        {list.map((f) => (
          <li key={f.id} data-testid="fiche-item" data-fiche={f.id}>
            <details class="card fiche">
              <summary>
                <strong>
                  {f.id} · {f.title}
                </strong>
                <span class="small muted">
                  {' '}
                  · {f.theme}
                  {nextOf.has(f.id) ? ` · carte ${dueLabel(nextOf.get(f.id)!, props.today)}` : ''}
                </span>
              </summary>
              <FicheBody f={f} />
            </details>
          </li>
        ))}
      </ul>
      {!list.length && <p class="muted">Aucune fiche ne correspond.</p>}
    </div>
  );
}
