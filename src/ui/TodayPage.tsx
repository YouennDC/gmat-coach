import { useCallback, useEffect, useState } from 'preact/hooks';
import { BlockError, Guard } from './Guard';
import type { LocalDate } from '../domain/dates';
import { db, getActiveSession, getCards, getDoneSessions, getDrills, getFlags, getLogEntries, getMinutes, getSettings } from '../db/db';
import { today as todayLocal } from '../domain/dates';
import { minuteTotals, minutesLabel, type MinuteRecord } from '../domain/minute';
import { isoWeekday } from '../domain/dates';
import type { DrillRecord } from '../domain/drills';
import { excludedIds } from '../domain/flags';
import { ruleCards, type Card } from '../domain/learning';
import type { LogEntry } from '../domain/log';
import { WeeklyReviewCard } from './LearningViews';
import type { SessionRecord } from '../domain/session';
import { formatFr } from '../domain/dates';
import { decideCuts, markItemDone, parseRef, type CutProposal } from '../domain/schedule';
import { buildFreeToday, buildToday, hm, withRecommendations, type TodayItem, type TodayView } from '../domain/today';
import { WelcomeCard } from './Welcome';
import { refLabel } from '../domain/books';
import { usePlan } from './usePlan';
import { resumeSession, startGeneratedSession, startReviews, startSession } from './sessionActions';
import type { GenType } from '../gen/index';
import { InstallCard } from './InstallCard';
import { daysBetween, localDateOf } from '../domain/dates';
import { TEST_A_DATE } from '../domain/mocks';
import { switchScenario } from '../domain/schedule';
import { offerF13 } from '../domain/today';
import { F13Offer } from './F13Offer';
import { canonical } from '../domain/schedule';

interface Learn {
  entries: LogEntry[];
  cards: Card[];
  drills: DrillRecord[];
  excluded: Set<string>;
  minutes: MinuteRecord[];
  renfortDone: boolean;
}

export function TodayPage() {
  const { data, error, slow, update, reload } = usePlan();
  const [active, setActive] = useState<SessionRecord | undefined>(undefined);
  // Apprentissage (V2.2a) : cartes « Mes règles » dues, revue du dimanche.
  const [learn, setLearn] = useState<Learn | null>(null);
  const [learnError, setLearnError] = useState<unknown>(null);
  const loadLearn = useCallback(async () => {
    try {
      const d = await db();
      setActive(await getActiveSession(d));
      const [entries, cards, drills, flags, minutes, done] = await Promise.all([getLogEntries(d), getCards(d), getDrills(d), getFlags(d), getMinutes(d), getDoneSessions(d)]);
      const today = todayLocal(new Date(), (await getSettings(d)).timeZone);
      // Renfort du jour fait : une séance « Renfort : … » terminée aujourd'hui.
      const renfortDone = done.some((s) => s.localDate === today && s.label.startsWith('Renfort'));
      setLearn({ entries, cards, drills, excluded: excludedIds(flags), minutes, renfortDone });
      setLearnError(null);
    } catch (e) {
      console.error('Aujourd’hui : lecture du carnet', e);
      setLearnError(e);
    }
  }, []);
  useEffect(() => void loadLearn(), [loadLearn]);
  const retryAll = async () => {
    await Promise.all([reload(), loadLearn()]);
  };

  const minuteBar = (
    <div class="minute-bar">
      <a class="btn primary" href="#/minute" data-testid="minute-start">
        2 min
      </a>
      <span class="small muted" data-testid="minute-today">
        {learn && data
          ? (() => {
              const t = minuteTotals(learn.minutes, data.ctx.today);
              return `Mode Minute · ${minutesLabel(t.today)} grappillées aujourd’hui · ${minutesLabel(t.week)} cette semaine (hors heures du plan)`;
            })()
          : ''}
      </span>
    </div>
  );
  // Jamais de chargement infini : erreur ou lenteur → message et « Réessayer » ; le bouton « 2 min » reste là.
  if (error || !data) {
    return (
      <div>
        {minuteBar}
        {error ? (
          <BlockError name="Données du jour" error={`erreur de lecture : ${error}`} onRetry={retryAll} />
        ) : slow ? (
          <BlockError name="Données du jour" error="aucune réponse après 8 s" onRetry={retryAll} />
        ) : (
          <p class="muted">Chargement…</p>
        )}
      </div>
    );
  }
  const { ctx, plan, due } = data;
  // Mode « Sans plan » (9/12) : aucun élément ni jalon du plan, ni décision de scénario.
  const noPlan = data.planMode.mode === 'free';
  const pendingDecisions = noPlan ? [] : data.pendingDecisions;
  const retest = !noPlan && ctx.state.scenario === 'A' && ctx.today > TEST_A_DATE;
  const f13 = !noPlan && offerF13(ctx.state.scenario, ctx.today);
  // Rappel d'export : s'il y a des données et que le dernier export date de plus de N jours (ou jamais).
  const last = ctx.settings.lastExportAt ? localDateOf(new Date(ctx.settings.lastExportAt), ctx.settings.timeZone) : null;
  const exportLate = ctx.done.size > 0 && (!last || daysBetween(last, ctx.today) > ctx.settings.exportReminderDays);
  // Renfort et calcul mental (V2.3), sur le temps libre du jour. Un échec ici ne bloque pas les autres blocs.
  let view: TodayView | null = null;
  let viewError: unknown = null;
  try {
    view = withRecommendations(noPlan ? buildFreeToday(ctx.today, due, ctx.catalog !== null) : buildToday(plan, ctx, due), {
      weakness: data.reco.weakness,
      catalog: ctx.catalog,
      infoOf: data.reco.infoOf,
      done: new Set(ctx.done.keys()),
      targetSec: (t) => ctx.settings.targetSec[t],
      settings: ctx.settings.reco,
      renfortDone: learn?.renfortDone ?? false,
      calcSeconds: (learn?.drills ?? []).filter((r) => r.localDate === ctx.today).reduce((t, r) => t + r.seconds, 0),
    });
  } catch (e) {
    console.error('Aujourd’hui : calcul du plan du jour', e);
    viewError = e;
  }
  const now = new Date();

  return (
    <div class="two-col">
      <div>
        {minuteBar}
        {view ? (
          <Guard name="Journée" onRetry={retryAll}>
            <section class="card day" aria-label="Journée" data-testid="today-day">
              <div class="day-line">
                <strong class="capitalize">{view.dateLabel}</strong>
                <span class={`chip chip-${view.dayKind}`}>{view.dayLabel}</span>
              </div>
              {noPlan ? (
                <div class="muted small">
                  Révisions, renfort et générateurs, sans plan ni jalons. Pour suivre le plan : <a href="#/plus">Plus › Réglages</a>.
                </div>
              ) : (
                <>
                  <div class="muted small">
                    {view.availableMinutes > 0 ? `${hm(view.availableMinutes)} disponibles` : 'Aucun temps GMAT prévu'}
                    {view.slots.length ? ` · ${view.slots.map((s) => s.replace('-', '–')).join(' ou ')}` : ''}
                    {view.weekId ? ` · semaine ${view.weekId}` : ''}
                  </div>
                  <div class="muted small">Scénario : {view.scenarioLabel}</div>
                </>
              )}
            </section>

            {view.notices.map((n) => (
              <p key={n} class="notice small">
                {n}
              </p>
            ))}
          </Guard>
        ) : (
          <BlockError name="Plan du jour" error={viewError} onRetry={retryAll} />
        )}

        {data.planMode.ask && (
          <Guard name="Accueil" onRetry={retryAll}>
            <WelcomeCard packCount={ctx.catalog?.length ?? null} onChosen={() => void reload()} />
          </Guard>
        )}
        <Guard name="Installation">
          <InstallCard />
        </Guard>
        {learnError ? <BlockError name="Carnet et cartes" error={learnError} onRetry={retryAll} /> : null}
        {exportLate && (
          <p class="notice small" data-testid="export-reminder">
            {last ? `Dernier export il y a ${daysBetween(last, ctx.today)} jours` : 'Aucune sauvegarde exportée pour l’instant'} : exporte une
            sauvegarde (onglet Plus) pour ne rien perdre et passer d’un appareil à l’autre.{' '}
            <a href="#/plus">Exporter</a>
          </p>
        )}
        {learn && (
          <Guard name="Mes règles" onRetry={retryAll}>
            <RulesReminder learn={learn} today={ctx.today} />
          </Guard>
        )}
        {learn && isoWeekday(ctx.today) === 7 && (
          <Guard name="Revue du dimanche" onRetry={retryAll}>
            <WeeklyReviewCard entries={learn.entries} drills={learn.drills} excluded={learn.excluded} today={ctx.today} sunday />
          </Guard>
        )}
        {f13 && <F13Offer onAccept={() => update(switchScenario(ctx.state, 'F13', ctx.today, now))} />}
        {pendingDecisions.map((dec) => (
          <section key={dec.id} class="card resume" data-testid="today-decision">
            <h2>Décision en attente : mock {dec.n} ({dec.total})</h2>
            <p class="small">La proposition est à valider ou refuser dans l’onglet Plus.</p>
            <div class="actions">
              <a class="btn primary" href="#/plus">
                Voir la décision
              </a>
            </div>
          </section>
        ))}
        {retest && (
          <section class="card resume" data-testid="today-retest">
            <h2>Après le test du 9 janv. : retest le 6 févr. ?</h2>
            <p class="small">Proposition : basculer sur S8-B à S11-B (Hard, chrono strict, mocks 3 à 5) pour un retest le 6 févr.</p>
            <div class="actions">
              <button class="btn primary" onClick={() => void update(switchScenario(ctx.state, 'A-retest', ctx.today, now))}>
                Confirmer la bascule
              </button>
            </div>
          </section>
        )}
        {active && (
          <section class="card resume" data-testid="today-resume">
            <h2>Séance {active.state === 'paused' ? 'en pause' : 'en cours'}</h2>
            <p class="small">
              {active.label} · question {active.current + 1}/{active.refs.length}
            </p>
            <div class="actions">
              <button class="btn primary" onClick={() => void resumeSession(active)}>
                Reprendre
              </button>
            </div>
          </section>
        )}

        {view && (
          <Guard name="À faire aujourd’hui" onRetry={retryAll}>
        <ol class="todo" aria-label="À faire aujourd’hui" data-testid="today-list">
          {view.items.map((it) => (
            <TodoRow
              key={it.key}
              item={it}
              onStart={
                it.kind === 'reviews' && it.reviews?.fit.length
                  ? () => void startReviews(it.reviews!.fit)
                  : it.kind === 'renfort' && it.renfort && !it.done
                  ? () => {
                      const r = it.renfort!;
                      if (r.gen) void startGeneratedSession({ types: [r.gen.type as GenType], count: r.gen.count, label: `Renfort : ${r.unit.label}` });
                      else if (r.drillModules) location.hash = `#/seance/entraineur?modules=${r.drillModules.join(',')}`;
                      else
                        void startSession({
                          refs: r.refs,
                          label: `Renfort : ${r.unit.label}`,
                          emptyReason: `Rien à lancer : plus de question non faite sur « ${r.unit.label} » à ce niveau.`,
                        });
                    }
                  : it.kind === 'calc' && !it.done
                  ? () => (location.hash = '#/minute/calc')
                  : it.kind === 'gen'
                  ? () => (location.hash = '#/seance')
                  : it.session?.gen && !it.done
                  ? () =>
                      void startGeneratedSession({
                        types: it.session!.gen!.types as GenType[],
                        count: it.session!.gen!.count,
                        label: it.session!.label,
                        planSessionId: it.session!.id,
                      })
                  : it.session?.refs?.length && !it.done
                  ? () => {
                      const refs = it.session!.refs!.filter((r) => !ctx.done.has(canonical(r)));
                      void startSession({
                        refs,
                        label: it.session!.label,
                        planSessionId: it.session!.id,
                        emptyReason: 'Rien à lancer : toutes les questions de cette séance sont déjà faites. Marque-la faite dans le Plan si besoin.',
                      });
                    }
                  : undefined
              }
              onDone={
                it.manualDone && it.session
                  ? (done) => update(markItemDone(ctx.state, it.session!.id, ctx.today, done, now))
                  : undefined
              }
            />
          ))}
        </ol>
          </Guard>
        )}
      </div>

      <div>
        {/* Changer de plan reconstruit le calendrier : pas de coupe à décider avant. */}
        {view?.proposal && !noPlan && !f13 ? (
          <Guard name="Proposition de coupe" onRetry={retryAll}>
            <CutCard
              proposal={view.proposal}
              onAccept={() => update(decideCuts(ctx, view!.proposal!, true, now))}
              onRefuse={() => update(decideCuts(ctx, view!.proposal!, false, now))}
              late={view.late.map((s) => `${s.label} (${formatFr(s.date!, false)})`)}
            />
          </Guard>
        ) : null}
      </div>
    </div>
  );
}

function RulesReminder({ learn, today }: { learn: Learn; today: LocalDate }) {
  const n = ruleCards(learn.entries, learn.cards, today).due.length;
  return n > 0 ? (
    <p class="notice small" data-testid="rules-reminder">
      Mes règles : {n} carte{n > 1 ? 's' : ''} à revoir (quelques secondes chacune).{' '}
      <a href="#/erreurs">Réviser</a>
    </p>
  ) : null;
}

function TodoRow({ item, onDone, onStart }: { item: TodayItem; onDone?: (done: boolean) => void; onStart?: () => void }) {
  if (item.kind === 'info') {
    return (
      <li class="todo-item info" data-kind="info">
        <p>{item.title}</p>
      </li>
    );
  }
  const tag = { reviews: 'Révisions', milestone: 'Jalon', catchup: 'Rattrapage', session: 'Séance', renfort: 'Renfort', calc: 'Calcul mental', gen: 'Générateurs', free: 'Temps libre', info: '' }[item.kind];
  return (
    <li class={`todo-item ${item.done ? 'done' : ''}`} data-kind={item.kind}>
      <div class="todo-head">
        <span class={`chip chip-${item.kind}`}>{tag}</span>
        {item.minutes > 0 && <span class="muted small">≈ {hm(item.minutes)}</span>}
      </div>
      <h2 class="todo-title">{item.title}</h2>
      {item.detail && <p class="muted small">{item.detail}</p>}
      {item.why.length > 0 && (
        <details class="why">
          <summary>Pourquoi ?</summary>
          <ul>
            {item.why.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}
      <div class="actions">
        {item.kind === 'free' ? null : item.kind !== 'milestone' || item.session?.kind === 'review' ? (
          onStart ? (
            <button class="btn primary" onClick={onStart}>
              {item.kind === 'reviews' ? `Réviser (${item.reviews?.fit.length ?? 0})` : item.kind === 'gen' ? 'Ouvrir' : 'Démarrer'}
            </button>
          ) : item.session?.kind === 'filter' && !item.session.refs ? (
            <span class="muted small">Contenu choisi selon tes résultats : compose-la dans l’onglet Séance.</span>
          ) : null
        ) : null}
        {onDone && (
          <button class="btn" aria-pressed={item.done} onClick={() => onDone(!item.done)}>
            {item.done ? '✓ Fait' : 'Marquer fait'}
          </button>
        )}
      </div>
    </li>
  );
}

function CutCard(props: { proposal: CutProposal; late: string[]; onAccept: () => void; onRefuse: () => void }) {
  const { proposal: p } = props;
  const [busy, setBusy] = useState(false);
  const run = async (f: () => void | Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section class="card cut" aria-labelledby="cut-title" data-testid="cut-proposal">
      <h2 id="cut-title">
        {[
          p.lateCount > 1 ? `${p.lateCount} séances de retard (${hm(p.lateMinutes)})` : null,
          p.overflowCount > 0 ? `plan qui déborde de ${hm(p.overflowMinutes)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
          .replace(/^p/, 'P')}
      </h2>
      {p.lateCount > 1 && (
        <details class="why">
          <summary>Séances en retard</summary>
          <ul>
            {props.late.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </details>
      )}
      {p.overflowCount > 0 && (
        <p class="muted small">
          {p.overflowCount} séance(s) ne tiennent plus avant la fin du plan, même en remplissant les fins de créneau.
        </p>
      )}
      <p class="small">Proposition, selon l’ordre de coupe (tu acceptes ou tu refuses) :</p>
      {p.groups.length ? (
        <ul class="cut-groups">
          {p.groups.map((g) => (
            <li key={g.tier}>
              <strong>
                {g.tier >= 3 ? Math.floor(g.tier) : g.tier}) {g.label}
              </strong>{' '}
              — {g.refs.length ? `${g.refs.length} question${g.refs.length > 1 ? 's' : ''}` : ''}
              {g.items.length ? `${g.refs.length ? ' + ' : ''}${g.items.length} séance(s) à contenu variable` : ''} (≈ {hm(g.minutes)})
              {g.refs.length > 0 && <div class="muted small refs">{summarize(g.refs)}</div>}
            </li>
          ))}
        </ul>
      ) : (
        <p class="small">Rien ne peut être coupé pour l’instant.</p>
      )}
      {p.unavailable.length > 0 && (
        <p class="muted small">
          Indisponible : {p.unavailable.map((u) => u.label).join(' ; ')} ({p.unavailable[0]!.reason}).
        </p>
      )}
      {p.shortfallMinutes > 0 && (
        <p class="small warn-text">
          La coupe libère {hm(p.freedMinutes)} sur {hm(p.needMinutes)}. Le reste ({hm(p.shortfallMinutes)}) reste signalé dans le Plan ; il
          sera de nouveau proposé à la coupe s’il augmente, par exemple quand la section la plus forte sera connue après le mock 1.
        </p>
      )}
      <p class="muted small">Jamais coupés : examens blancs et leur analyse, révisions J+3/J+10, Data Insights, Critical Reasoning.</p>
      <div class="actions">
        <button class="btn primary" disabled={busy} onClick={() => run(props.onAccept)}>
          Accepter la coupe
        </button>
        <button class="btn" disabled={busy} onClick={() => run(props.onRefuse)}>
          {p.lateCount > 1 ? 'Refuser (tout décaler)' : 'Refuser'}
        </button>
      </div>
    </section>
  );
}

function summarize(refs: string[]): string {
  const byBook = new Map<string, number[]>();
  for (const r of refs) {
    const { book, n } = parseRef(r);
    byBook.set(book, [...(byBook.get(book) ?? []), n]);
  }
  return [...byBook.entries()]
    .map(([b, ns]) => `${refLabel(`${b}:${ns[0]}`).split(' ')[0]} ${ns.slice(0, 12).join(', ')}${ns.length > 12 ? '…' : ''}`)
    .join(' · ');
}
