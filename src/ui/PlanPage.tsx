import { compareLocal, formatFr } from '../domain/dates';
import { SCENARIO_LABEL } from '../domain/plan';
import { BLOCKED, refLabel } from '../domain/books';
import type { ItemStatus, WeekStatus } from '../domain/schedule';
import { hm } from '../domain/today';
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
  const { data, error, reload } = usePlan();
  if (error) return <p class="report ko">Erreur de lecture des données : {error}</p>;
  if (!data) return <p class="muted">Chargement…</p>;
  const { ctx, plan } = data;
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

  return (
    <div>
      <p class="small">
        Scénario : <strong>{SCENARIO_LABEL[plan.scenario]}</strong>. L’appli propose, tu valides : elle ne change jamais de scénario
        seule (décision au mock 2, saisie en V1.5).
      </p>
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
