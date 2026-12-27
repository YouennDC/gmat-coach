import { useEffect, useMemo, useState } from 'preact/hooks';
import { db, getAttempts, getCards, getDrills, getFlags, getLogEntries, getSettings, putLogEntry, syncLogDb } from '../db/db';
import type { DrillRecord } from '../domain/drills';
import { excludedIds } from '../domain/flags';
import { ruleCards, type Card } from '../domain/learning';
import type { Attempt } from '../domain/session';
import { RedoTab, RulesTab, TypesTab } from './LearningViews';
import { formatFr, today as todayLocal, type LocalDate } from '../domain/dates';
import { CAUSES, dueReviews, entryLabel, missingRule, tickStep, upcomingReviews, type Cause, type LogEntry, type Result } from '../domain/log';
import type { Settings } from '../domain/settings';
import { hm } from '../domain/today';
import { LogEditor } from './LogEditor';
import { startReviews } from './sessionActions';
import { FichesTab } from './FichesViews';
import { FICHES } from '../content/fiches';
import { ficheCards } from '../domain/fiches';

type Tab = 'revoir' | 'regles' | 'fiches' | 'types' | 'refaire' | 'carnet';

export function ErrorsPage() {
  const [tab, setTab] = useState<Tab>('revoir');
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [today, setToday] = useState<LocalDate>('');
  const [extra, setExtra] = useState<{ cards: Card[]; drills: DrillRecord[]; attempts: Attempt[]; excluded: Set<string> }>({
    cards: [],
    drills: [],
    attempts: [],
    excluded: new Set(),
  });
  const load = async () => {
    const d = await db();
    const s = await getSettings(d);
    await syncLogDb(d, s);
    const [log, cards, drills, attempts, flags] = await Promise.all([getLogEntries(d), getCards(d), getDrills(d), getAttempts(d), getFlags(d)]);
    setSettings(s);
    setToday(todayLocal(new Date(), s.timeZone));
    setExtra({ cards, drills, attempts, excluded: excludedIds(flags) });
    setEntries(log);
  };
  useEffect(() => {
    void load();
  }, []);
  if (!entries || !settings) return <p class="muted">Chargement…</p>;
  const due = dueReviews(entries, today, settings);
  const missing = entries.filter((e) => !e.supersededBy && missingRule(e)).length;
  const rulesDue = ruleCards(entries, extra.cards, today).due.length;
  const tabBtn = (id: Tab, label: string) => (
    <button role="tab" aria-selected={tab === id} class={`chip-btn ${tab === id ? 'on' : ''}`} data-tab-id={id} onClick={() => setTab(id)}>
      {label}
    </button>
  );

  return (
    <div>
      <div class="chips" role="tablist" aria-label="Carnet">
        {tabBtn('revoir', `À revoir (${due.length})`)}
        {tabBtn('regles', `Mes règles (${rulesDue})`)}
        {tabBtn('fiches', `Fiches (${ficheCards(FICHES, extra.cards, today).due.length})`)}
        {tabBtn('types', 'Erreurs types')}
        {tabBtn('refaire', 'Refaire')}
        {tabBtn('carnet', `Carnet (${entries.length})${missing ? ` · ${missing} règle${missing > 1 ? 's' : ''} manquante${missing > 1 ? 's' : ''}` : ''}`)}
      </div>
      {tab === 'revoir' && <Review entries={entries} today={today} settings={settings} onChange={load} />}
      {tab === 'regles' && <RulesTab entries={entries} cards={extra.cards} today={today} settings={settings} onChange={() => void load()} />}
      {tab === 'fiches' && <FichesTab cards={extra.cards} today={today} settings={settings} onChange={() => void load()} />}
      {tab === 'types' &&<TypesTab entries={entries} drills={extra.drills} excluded={extra.excluded} today={today} />}
      {tab === 'refaire' && <RedoTab entries={entries} attempts={extra.attempts} excluded={extra.excluded} settings={settings} today={today} />}
      {tab === 'carnet' && <Notebook entries={entries} onChange={(x) => setEntries((l) => l!.map((y) => (y.id === x.id ? x : y)))} />}
    </div>
  );
}

function Review({ entries, today, settings, onChange }: { entries: LogEntry[]; today: LocalDate; settings: Settings; onChange: () => void }) {
  const due = dueReviews(entries, today, settings);
  const upcoming = upcomingReviews(entries, today).slice(0, 10);
  const total = due.reduce((s, d) => s + d.minutes, 0);
  return (
    <div data-testid="review-list">
      {due.length ? (
        <>
          <p class="small">
            {due.length} révision{due.length > 1 ? 's' : ''} due{due.length > 1 ? 's' : ''} (≈ {hm(total)}), de la plus ancienne à la plus récente.
            Refaite juste : l’étape est cochée. Encore ratée : nouvelle ligne au carnet et cycle relancé depuis ce jour.
          </p>
          <button
            class="btn primary wide"
            data-testid="review-start"
            onClick={() => void startReviews(due)}
          >
            Refaire les {due.length} question{due.length > 1 ? 's' : ''}
          </button>
          <ul class="todo">
            {due.map((d) => (
              <li key={d.entry.id} class="todo-item" data-testid="due-item">
                <div class="todo-head">
                  <span class={`chip ${d.late > 0 ? 'chip-catchup' : 'chip-reviews'}`}>
                    {d.step}
                    {d.late > 0 ? ` · ${d.late} j de retard` : ' · aujourd’hui'}
                  </span>
                  <span class="muted small">≈ {d.minutes} min</span>
                </div>
                <h2 class="todo-title">{entryLabel(d.entry)}</h2>
                <p class="muted small">
                  Erreur du {formatFr(d.entry.date, false)} · {d.entry.result}
                  {d.entry.cause ? ` · ${d.entry.cause}` : ''}
                  {d.entry.rule ? ` — règle : ${d.entry.rule}` : ''}
                </p>
                <div class="actions">
                  <button
                    class="btn"
                    onClick={async () => {
                      await putLogEntry(await db(), tickStep(d.entry, today));
                      onChange();
                    }}
                  >
                    Marquer {d.step} fait
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p class="muted">Aucune révision due aujourd’hui.</p>
      )}
      {upcoming.length > 0 && (
        <details class="why">
          <summary>À venir ({upcomingReviews(entries, today).length})</summary>
          <ul>
            {upcoming.map((u) => (
              <li key={u.entry.id}>
                {entryLabel(u.entry)} · {u.step} le {formatFr(u.due, false)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Notebook({ entries, onChange }: { entries: LogEntry[]; onChange: (e: LogEntry) => void }) {
  const [section, setSection] = useState<string>('');
  const [result, setResult] = useState<Result | ''>('');
  const [cause, setCause] = useState<Cause | '' | 'none'>('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  // La liste filtrée est figée tant que les filtres ne changent pas : une ligne en cours de saisie
  // ne disparaît pas (ex. filtre « Règle manquante » pendant qu'on écrit la règle).
  const ids = useMemo(
    () =>
      entries
        .filter((e) => !section || e.section === section)
        .filter((e) => !result || e.result === result)
        .filter((e) => !cause || (cause === 'none' ? !e.cause : e.cause === cause))
        .filter((e) => !onlyMissing || missingRule(e))
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
        .map((e) => e.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [section, result, cause, onlyMissing, entries.length],
  );
  const byId = new Map(entries.map((e) => [e.id, e]));
  const list = ids.map((id) => byId.get(id)!).filter(Boolean);
  const chip = (on: boolean, label: string, f: () => void) => (
    <button class={`chip-btn ${on ? 'on' : ''}`} aria-pressed={on} onClick={f}>
      {label}
    </button>
  );
  return (
    <div data-testid="notebook">
      <div class="chips" role="group" aria-label="Section">
        {['Quant', 'Verbal', 'DI'].map((s) => chip(section === s, s, () => setSection(section === s ? '' : s)))}
      </div>
      <div class="chips" role="group" aria-label="Résultat">
        {(['Faux', 'Juste au hasard', 'Juste mais lent'] as Result[]).map((r) => chip(result === r, r, () => setResult(result === r ? '' : r)))}
      </div>
      <div class="chips" role="group" aria-label="Cause">
        {CAUSES.map((c) => chip(cause === c, c, () => setCause(cause === c ? '' : c)))}
        {chip(cause === 'none', 'Sans cause', () => setCause(cause === 'none' ? '' : 'none'))}
        {chip(onlyMissing, 'Règle manquante', () => setOnlyMissing(!onlyMissing))}
      </div>
      {list.length ? (
        <div class="log-list">
          {list.map((e) => (
            <LogEditor key={e.id} entry={e} compact onChange={onChange} />
          ))}
        </div>
      ) : (
        <p class="muted">{entries.length ? 'Aucune ligne pour ces filtres.' : 'Carnet vide : les erreurs y arrivent à la fin de chaque séance.'}</p>
      )}
    </div>
  );
}
