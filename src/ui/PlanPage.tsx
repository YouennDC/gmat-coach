import { useState } from 'preact/hooks';
import { compareLocal, formatFr } from '../domain/dates';
import { PLAN_START, SCENARIO_LABEL } from '../domain/plan';
import { BLOCKED, refLabel } from '../domain/books';
import { buildPlan, switchScenario, type ItemStatus, type WeekStatus } from '../domain/schedule';
import { hm, offerF13 } from '../domain/today';
import { F13Offer } from './F13Offer';
import { usePlan } from './usePlan';
import { ModeChoice } from './Welcome';

const STATE_CLASS: Record<ItemStatus['state'], string> = {
  faite: 'ok',
  'en cours': 'doing',
  'à venir': 'todo',
  'en retard': 'late',
  coupée: 'cut',
  'en réserve': 'cut',
  manquée: 'late',
};

const short = (d: string) => formatFr(d, false).replace(/^\S+ /, '');

export function PlanPage() {
  const { data, error, reload, update } = usePlan();
  const [tab, setTab] = useState<'current' | 'old'>('current');
  if (error) return <p class="report ko">Erreur de lecture des données : {error}</p>;
  if (!data) return <p class="muted">Chargement…</p>;
  const { ctx } = data;
  if (data.planMode.mode === 'free') {
    return (
      <section class="card" data-testid="plan-free">
        <h2>Mode « Sans plan »</h2>
        <p class="small">Aucun plan ni jalon n’est suivi : Aujourd’hui propose tes révisions dues, un renfort, le mode Minute et les générateurs.</p>
        <p class="muted small">Pour suivre le plan de révision S1 à S11, choisis « Plan personnel » :</p>
        <ModeChoice current="free" onChosen={() => void reload()} />
      </section>
    );
  }

  const isF13 = ctx.state.scenario === 'F13';
  const old = isF13 && tab === 'old';
  // Ancien plan : calendrier d'origine (test le 6 févr.), recalculé pour l'affichage seulement. Rien n'est enregistré.
  const plan = old ? buildPlan({ ...ctx, state: { ...ctx.state, scenario: 'B', rebaseOn: PLAN_START, arbiterMock3: false } }) : data.plan;
  const tabBtn = (id: typeof tab, label: string) => (
    <button role="tab" aria-selected={tab === id} class={`chip-btn ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)}>
      {label}
    </button>
  );
  return (
    <div>
      {isF13 && (
        <div class="chips" role="tablist" aria-label="Plan">
          {tabBtn('current', 'Plan du 13 févr.')}
          {tabBtn('old', 'Ancien plan (6 févr.)')}
        </div>
      )}
      {offerF13(ctx.state.scenario, ctx.today) && <F13Offer onAccept={() => update(switchScenario(ctx.state, 'F13', ctx.today, new Date()))} />}
      {old ? (
        <p class="notice small" data-testid="old-plan">
          Ancien plan, pour consultation : ses dates d’origine, avec tes questions faites. Aujourd’hui suit le plan du 13 févr.
        </p>
      ) : (
        <p class="small">
          Scénario : <strong>{SCENARIO_LABEL[plan.scenario]}</strong>{isF13 ? ' ' : '. '}L’appli propose, tu valides : elle ne change jamais de scénario
          seule{isF13 ? '' : ' (décision au mock 2, saisie en V1.5)'}.
        </p>
      )}
      {Object.entries(BLOCKED).map(([id, why]) => (
        <p key={id} class="notice small" data-testid="blocked">
          Question bloquée, retirée de toutes les séances : {why}
        </p>
      ))}
      {plan.overflow.length > 0 && (
        <p class="notice small" data-testid="overflow">
          {plan.overflow.length} séance(s) ne tiennent plus avant la fin du plan ({hm(plan.overflow.reduce((s, x) => s + x.minutes, 0))}) :{' '}
          {plan.overflow.map((s) => s.label).join(' ; ')}.
        </p>
      )}
      <div class="weeks">
        {plan.weeks.map((w) => (
          <WeekCard key={w.week.id} w={w} today={ctx.today} isDone={plan.isDone} />
        ))}
      </div>
    </div>
  );
}

function WeekCard({ w, today, isDone }: { w: WeekStatus; today: string; isDone: (s: ItemStatus['sessions'][number]) => boolean }) {
  const current = compareLocal(today, w.week.start) >= 0 && compareLocal(today, w.week.end) <= 0;
  const past = compareLocal(today, w.week.end) > 0;
  return (
    <details class={`card week ${current ? 'current' : ''}`} open={current} data-week={w.week.id}>
      <summary>
        <span class="week-id">{w.week.id}</span>
        <span class="week-dates">
          {short(w.week.start)} – {short(w.week.end)}
        </span>
        {current && <span class="chip chip-session">en cours</span>}
        {past && <span class="muted small">passée</span>}
      </summary>
      <p class="muted small">
        {w.week.content} · plan : {String(w.week.hours).replace('.', ',')} h · prévu : {hm(w.plannedMin)} · capacité : {hm(w.capacityMin)} ·
        réalisé : {hm(w.doneMin)}
      </p>
      <ul class="items">
        {w.items.map((it) => (
          <li key={it.item.id} data-item={it.item.id} data-state={it.state}>
            <div class="item-line">
              <span class={`chip state-${STATE_CLASS[it.state]}`}>{it.state}</span>
              <span class="item-label">{it.item.label}</span>
              {it.item.protected && <span class="muted small">protégé</span>}
              {it.blocked.length > 0 && <span class="chip state-late">{it.blocked.map(refLabel).join(', ')} bloquée</span>}
            </div>
            <div class="muted small">
              {it.refs ? `${it.done}/${it.total} faites${it.cut ? ` · ${it.cut} coupées` : ''}${it.reserve ? ` · ${it.reserve} en réserve` : ''}` : it.item.filter ? `${it.total} questions, choisies au démarrage` : ''}
              {it.sessions.length > 0 &&
                ` · ${it.sessions
                  .map((s) => `${s.date ? short(s.date) : 'hors délai'}${isDone(s) ? ' ✓' : ''}${s.carried ? ' (reportée)' : ''}`)
                  .join(', ')}`}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
