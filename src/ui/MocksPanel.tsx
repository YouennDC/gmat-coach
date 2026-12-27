import { useEffect, useState } from 'preact/hooks';
import {
  db,
  deleteMock,
  eraseRecord,
  getDecisions,
  getMocks,
  getPlanState,
  getSettings,
  saveDecision,
  saveMockAndDecision,
  savePlanState,
  saveSettings,
} from '../db/db';
import type { Section } from '../domain/books';
import { formatFr, today as todayLocal } from '../domain/dates';
import {
  SECTIONS,
  SECTION_ORDER_DEFAULT,
  alertsFor,
  planCancellation,
  propose,
  timeShareShift,
  validateMock,
  type CancellationPlan,
  type Decision,
  type DecisionState,
  type Mock,
  type MockInput,
} from '../domain/mocks';
import { defaultSettings } from '../domain/settings';
import { onDataChanged } from './platform';
import { SCENARIO_LABEL } from '../domain/plan';
import { applyDecision, switchScenario, type PlanState } from '../domain/schedule';
import { uuid } from '../domain/session';
import type { Settings } from '../domain/settings';

const ORDERS: Section[][] = [
  ['Quant', 'DI', 'Verbal'],
  ['Quant', 'Verbal', 'DI'],
  ['DI', 'Quant', 'Verbal'],
  ['DI', 'Verbal', 'Quant'],
  ['Verbal', 'Quant', 'DI'],
  ['Verbal', 'DI', 'Quant'],
];
const short = (s: Section) => (s === 'Quant' ? 'Q' : s === 'Verbal' ? 'V' : 'DI');
const orderLabel = (o: Section[]) => o.map(short).join(' → ');
const pct = (x: number) => `${Math.round(x * 100)} %`;

interface Env {
  settings: Settings;
  state: PlanState;
  mocks: Mock[];
  decisions: Decision[];
}

function newDecision(mock: Mock, all: Mock[], state: PlanState, settings: Settings): Decision {
  return {
    id: uuid(),
    mockId: mock.id,
    n: mock.n,
    total: mock.total,
    proposal: propose(mock, { locked: state.scenarioLocked, arbiterPending: !!mock.arbiter, schoolPriority: settings.schoolPriority, fixedDate: state.scenario === 'F13' }, settings),
    priority: null,
    alerts: alertsFor(mock, all, settings),
    shift: timeShareShift(mock, settings.timeShare, settings),
    shiftApplied: false,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
}

interface Ask {
  kind: 'edit' | 'delete';
  mock: Mock;
  input?: MockInput;
  plan: CancellationPlan;
}

export function MocksPanel() {
  const [env, setEnv] = useState<Env | null>(null);
  const [editing, setEditing] = useState<Mock | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const load = async () => {
    const d = await db();
    const [settings, state, mocks, decisions] = await Promise.all([getSettings(d), getPlanState(d), getMocks(d), getDecisions(d)]);
    setEnv({ settings, state, mocks, decisions });
  };
  useEffect(() => {
    void load();
    return onDataChanged(() => void load());
  }, []);
  if (!env) return null;
  const pending = env.decisions.filter((x) => x.status === 'pending');
  const hasArbiterResult = env.mocks.some((m) => m.arbiter);

  const current: DecisionState = {
    scenario: env.state.scenario,
    scenarioLocked: env.state.scenarioLocked,
    arbiterMock3: env.state.arbiterMock3,
    timeShare: env.settings.timeShare,
  };
  const initialShare = defaultSettings().timeShare;

  /** Modifier ou effacer : si une décision validée en dépend, on montre d'abord ce qui sera reconstruit. */
  const request = (kind: 'edit' | 'delete', mock: Mock, input?: MockInput) => {
    const plan = planCancellation(mock.id, env.decisions, current, initialShare);
    if (plan) {
      setAsk({ kind, mock, input, plan });
      return;
    }
    const msg =
      kind === 'delete'
        ? `Effacer le mock ${mock.n} du ${formatFr(mock.date, false)} (${mock.total}) ? Sa décision non validée sera aussi effacée.`
        : `Enregistrer les modifications du mock ${mock.n} ? Sa décision sera recalculée.`;
    if (window.confirm(msg)) void perform(kind, mock, input, null);
  };

  const perform = async (kind: 'edit' | 'delete', mock: Mock, input: MockInput | undefined, plan: CancellationPlan | null) => {
    const d = await db();
    const now = new Date();
    const today = todayLocal(now, env.settings.timeZone);
    let state = await getPlanState(d);
    let settings = await getSettings(d);
    let decisions = await getDecisions(d);
    if (plan) {
      // 1. Annuler la décision du mock et celles prises après ; rejouer les autres.
      for (const c of plan.cancel) await saveDecision(d, { ...c, status: 'cancelled', decidedAt: now.toISOString() });
      if (plan.after.scenario !== state.scenario) state = switchScenario(state, plan.after.scenario, today, now);
      state = { ...state, scenarioLocked: plan.after.scenarioLocked, arbiterMock3: plan.after.arbiterMock3, updatedAt: now.toISOString() };
      await savePlanState(d, state);
      settings = { ...settings, timeShare: plan.after.timeShare };
      await saveSettings(d, settings, now);
      decisions = await getDecisions(d);
    }
    // 2. Effacer ou modifier le mock ; ses décisions non validées sont remplacées.
    const mocks = await getMocks(d);
    if (kind === 'delete') {
      await deleteMock(d, mock.id);
    } else if (input) {
      const updated: Mock = { ...mock, ...input, updatedAt: now.toISOString() };
      for (const x of decisions.filter((y) => y.mockId === mock.id && y.status !== 'cancelled')) await eraseRecord(d, 'decisions', x.id, now);
      const others = mocks.filter((m) => m.id !== mock.id);
      await saveMockAndDecision(d, updated, newDecision(updated, [...others, updated], state, settings));
    }
    // 3. Les mocks dont la décision a été annulée sont reproposés (à revalider, dans l'ordre).
    for (const id of plan?.repropose ?? []) {
      const m = mocks.find((x) => x.id === id);
      if (m && id !== mock.id) await saveDecision(d, newDecision(m, mocks, state, settings));
    }
    setAsk(null);
    setEditing(null);
    void load();
  };

  return (
    <section class="card" aria-labelledby="mocks-title" data-testid="mocks">
      <h2 id="mocks-title">Examens blancs</h2>
      <p class="muted small">
        Scénario : <strong>{SCENARIO_LABEL[env.state.scenario]}</strong>
        {env.state.scenarioLocked ? ' · B verrouillé au mock 1' : ''}
        {env.state.arbiterMock3 && !hasArbiterResult ? ' · mock 3 arbitre le mardi 5 janv.' : ''}. L’appli propose, tu valides : elle ne change
        jamais de scénario seule. Les scores estimés restent indicatifs, jamais une prédiction.
      </p>

      {ask && (
        <article class="card decision" data-testid="cancel-plan">
          <h3>
            {ask.kind === 'delete' ? 'Effacer' : 'Modifier'} le mock {ask.mock.n} : une décision validée en dépend
          </h3>
          <p class="small">Il faut d’abord l’annuler. Voici ce qui sera reconstruit :</p>
          <ul class="small">
            {ask.plan.changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          {ask.plan.repropose.length > 0 && (
            <p class="muted small">Les mocks suivants verront leur décision reproposée, à revalider.</p>
          )}
          <div class="actions">
            <button class="btn primary" onClick={() => void perform(ask.kind, ask.mock, ask.input, ask.plan)}>
              Annuler la décision et {ask.kind === 'delete' ? 'effacer' : 'enregistrer'}
            </button>
            <button class="btn" onClick={() => setAsk(null)}>
              Ne rien changer
            </button>
          </div>
        </article>
      )}

      {[...pending]
        .sort((a, b) => a.n - b.n)
        .map((dec, i, arr) => (
          <DecisionCard key={dec.id} dec={dec} env={env} onDone={load} blockedBy={i > 0 ? arr[0]!.n : null} />
        ))}

      {editing ? (
        <MockForm
          key={editing.id}
          env={env}
          initial={editing}
          onCancel={() => setEditing(null)}
          onValid={(input) => request('edit', editing, input)}
        />
      ) : (
        <MockForm env={env} onSaved={load} />
      )}

      <SchoolPriority settings={env.settings} onChange={load} />

      {env.mocks.length > 0 && (
        <div class="table-wrap">
          <table class="detail" data-testid="mock-history">
            <thead>
              <tr>
                <th>N°</th>
                <th>Date</th>
                <th>Total</th>
                <th>Q / V / DI</th>
                <th>Ordre</th>
                <th>Décision</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {[...env.mocks]
                .sort((a, b) => a.date.localeCompare(b.date) || a.n - b.n)
                .map((m) => {
                  const decs = env.decisions.filter((x) => x.mockId === m.id);
                  const dec = decs.find((x) => x.status !== 'cancelled') ?? decs[0];
                  return (
                    <tr key={m.id}>
                      <td>
                        {m.n}
                        {m.arbiter ? ' (arbitre)' : ''}
                      </td>
                      <td>{formatFr(m.date, false)}</td>
                      <td>
                        <strong>{m.total}</strong>
                      </td>
                      <td>
                        {m.quant} / {m.verbal} / {m.di}
                      </td>
                      <td>{orderLabel(m.order)}</td>
                      <td>
                        {dec
                          ? `${dec.proposal.title} — ${dec.status === 'validated' ? 'validée' : dec.status === 'refused' ? 'refusée' : dec.status === 'cancelled' ? 'annulée' : 'en attente'}`
                          : '—'}
                      </td>
                      <td class="row-actions">
                        <button class="btn" onClick={() => (setAsk(null), setEditing(m))} aria-label={`Modifier le mock ${m.n}`}>
                          Modifier
                        </button>
                        <button class="btn" onClick={() => request('delete', m)} aria-label={`Effacer le mock ${m.n}`}>
                          Effacer
                        </button>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}
      <p class="muted small">
        Part du temps hebdomadaire : {SECTIONS.map((s) => `${s.label} ${pct(env.settings.timeShare[s.section])}`).join(' · ')}.
      </p>
    </section>
  );
}

function MockForm({
  env,
  onSaved,
  initial,
  onValid,
  onCancel,
}: {
  env: Env;
  onSaved?: () => void;
  /** Mode modification : valeurs de départ, et la validation est confiée au parent. */
  initial?: Mock;
  onValid?: (input: MockInput) => void;
  onCancel?: () => void;
}) {
  const nextN = Math.min(6, Math.max(0, ...env.mocks.map((m) => m.n)) + 1);
  const [n, setN] = useState(initial?.n ?? nextN);
  const [date, setDate] = useState(initial?.date ?? todayLocal(new Date(), env.settings.timeZone));
  const [total, setTotal] = useState(initial ? String(initial.total) : '');
  const [q, setQ] = useState(initial ? String(initial.quant) : '');
  const [v, setV] = useState(initial ? String(initial.verbal) : '');
  const [di, setDi] = useState(initial ? String(initial.di) : '');
  const [order, setOrder] = useState<Section[]>(initial?.order ?? SECTION_ORDER_DEFAULT);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

  const submit = async () => {
    const input: MockInput = {
      n,
      date,
      total: num(total),
      quant: num(q),
      verbal: num(v),
      di: num(di),
      order,
      notes,
      arbiter: initial ? initial.arbiter : n === 3 && env.state.arbiterMock3 && !env.mocks.some((m) => m.arbiter),
    };
    const errs = validateMock(input, env.settings);
    setErrors(errs);
    if (errs.length) return;
    if (onValid) {
      onValid(input);
      return;
    }
    const now = new Date().toISOString();
    const mock: Mock = { ...input, id: uuid(), updatedAt: now };
    const proposal = propose(
      mock,
      { locked: env.state.scenarioLocked, arbiterPending: !!input.arbiter, schoolPriority: env.settings.schoolPriority, fixedDate: env.state.scenario === 'F13' },
      env.settings,
    );
    const all = [...env.mocks, mock];
    const decision: Decision = {
      id: uuid(),
      mockId: mock.id,
      n: mock.n,
      total: mock.total,
      proposal,
      priority: null,
      alerts: alertsFor(mock, all, env.settings),
      shift: timeShareShift(mock, env.settings.timeShare, env.settings),
      shiftApplied: false,
      status: 'pending',
      createdAt: now,
    };
    await saveMockAndDecision(await db(), mock, decision);
    setTotal('');
    setQ('');
    setV('');
    setDi('');
    setNotes('');
    onSaved?.();
  };

  const numField = (label: string, val: string, set: (s: string) => void, testid: string, placeholder: string) => (
    <label class="field">
      <span>{label}</span>
      <input type="text" inputMode="numeric" value={val} placeholder={placeholder} onInput={(e) => set((e.target as HTMLInputElement).value)} data-testid={testid} />
    </label>
  );

  return (
    <details class="why" open={env.mocks.length === 0 || !!initial} data-testid={initial ? 'mock-edit' : 'mock-form'}>
      <summary>{initial ? `Modifier le mock ${initial.n}` : 'Saisir un examen blanc'}</summary>
      <div class="chips" role="group" aria-label="Numéro">
        {[1, 2, 3, 4, 5, 6].map((k) => (
          <button key={k} class={`chip-btn ${n === k ? 'on' : ''}`} aria-pressed={n === k} onClick={() => setN(k)}>
            Mock {k}
          </button>
        ))}
      </div>
      <label class="field">
        <span>Date</span>
        <input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} data-testid="mock-date" />
      </label>
      <div class="grid-4">
        {numField('Total (205–805)', total, setTotal, 'mock-total', '605')}
        {numField('Quant', q, setQ, 'mock-quant', '60–90')}
        {numField('Verbal', v, setV, 'mock-verbal', '60–90')}
        {numField('Data Insights', di, setDi, 'mock-di', '60–90')}
      </div>
      <div class="chips" role="group" aria-label="Ordre des sections">
        {ORDERS.map((o) => (
          <button key={orderLabel(o)} class={`chip-btn ${orderLabel(order) === orderLabel(o) ? 'on' : ''}`} aria-pressed={orderLabel(order) === orderLabel(o)} onClick={() => setOrder(o)}>
            {orderLabel(o)}
          </button>
        ))}
      </div>
      <label class="field">
        <span>Notes</span>
        <textarea rows={2} value={notes} onInput={(e) => setNotes((e.target as HTMLTextAreaElement).value)} />
      </label>
      {errors.length > 0 && (
        <ul class="report ko small" data-testid="mock-errors">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <button class="btn primary wide" onClick={() => void submit()}>
        {initial ? 'Enregistrer les modifications' : 'Enregistrer et voir la décision proposée'}
      </button>
      {onCancel && (
        <button class="btn wide" onClick={onCancel}>
          Abandonner la modification
        </button>
      )}
    </details>
  );
}

function DecisionCard({ dec, env, onDone, blockedBy }: { dec: Decision; env: Env; onDone: () => void; blockedBy: number | null }) {
  const mock = env.mocks.find((m) => m.id === dec.mockId)!;
  const [prio, setPrio] = useState<boolean | null>(env.settings.schoolPriority);
  const [applyShift, setApplyShift] = useState(true);
  // Toujours recalculée à partir de l'état du moment (scénario verrouillé, arbitrage en cours) et de la
  // réponse « École prioritaire ? » : une décision reproposée après une annulation reste juste.
  const proposal = propose(
    mock,
    { locked: env.state.scenarioLocked, arbiterPending: !!mock.arbiter && env.state.arbiterMock3, schoolPriority: proposalAsksPriority(mock, env) ? prio : null, fixedDate: env.state.scenario === 'F13' },
    env.settings,
  );
  const asksPriority = proposal.asksPriority;
  const needsPriority = asksPriority && prio === null;

  const decide = async (validate: boolean) => {
    const d = await db();
    const now = new Date();
    const today = todayLocal(now, env.settings.timeZone);
    if (validate) {
      const settings: Settings = { ...env.settings };
      if (asksPriority) settings.schoolPriority = prio;
      if (dec.shift && applyShift) settings.timeShare = dec.shift.next;
      await saveSettings(d, settings, now);
      await savePlanState(d, applyDecision(await getPlanState(d), proposal, today, now));
    }
    await saveDecision(d, {
      ...dec,
      proposal,
      priority: asksPriority ? prio : null,
      shiftApplied: validate && !!dec.shift && applyShift,
      status: validate ? 'validated' : 'refused',
      decidedAt: now.toISOString(),
    });
    onDone();
  };

  return (
    <article class="card decision" data-testid="decision">
      <p class="muted small">
        Mock {dec.n}
        {mock.arbiter ? ' (arbitre)' : ''} · {formatFr(mock.date, false)} · {dec.total} (Q {mock.quant} · V {mock.verbal} · DI {mock.di})
      </p>
      <h3 data-testid="decision-title">{proposal.title}</h3>
      <p class="small">{proposal.detail}</p>
      {proposal.scenario && (
        <p class="small">
          À la validation : scénario <strong>{SCENARIO_LABEL[proposal.scenario]}</strong> (S7 à S11 reconstruits sans les questions faites).
        </p>
      )}
      {dec.alerts.map((a) => (
        <p key={a.kind} class="notice small" data-testid={`alert-${a.kind}`}>
          {a.text}
        </p>
      ))}
      {asksPriority && (
        <div class="chips" role="radiogroup" aria-label="École prioritaire ?">
          <span class="small">École prioritaire (deadline 15 janv.) ?</span>
          <button class={`chip-btn ${prio === true ? 'on' : ''}`} role="radio" aria-checked={prio === true} onClick={() => setPrio(true)}>
            Oui
          </button>
          <button class={`chip-btn ${prio === false ? 'on' : ''}`} role="radio" aria-checked={prio === false} onClick={() => setPrio(false)}>
            Non
          </button>
        </div>
      )}
      {dec.shift && (
        <label class="check small">
          <input type="checkbox" checked={applyShift} onChange={(e) => setApplyShift((e.target as HTMLInputElement).checked)} />
          Part du temps : +{dec.shift.points} points pour {SECTIONS.find((s) => s.section === dec.shift!.to)!.label}, pris sur{' '}
          {SECTIONS.find((s) => s.section === dec.shift!.from)!.label} (écart de section supérieur à 3 points).
        </label>
      )}
      <div class="actions">
        <button class="btn primary" disabled={needsPriority || blockedBy !== null} onClick={() => void decide(true)}>
          {blockedBy !== null ? `Valide d’abord le mock ${blockedBy}` : needsPriority ? 'Réponds d’abord : école prioritaire ?' : 'Valider la décision'}
        </button>
        <button class="btn" onClick={() => void decide(false)}>
          Refuser
        </button>
      </div>
    </article>
  );
}

function SchoolPriority({ settings, onChange }: { settings: Settings; onChange: () => void }) {
  const set = async (v: boolean | null) => {
    const d = await db();
    await saveSettings(d, { ...(await getSettings(d)), schoolPriority: v });
    onChange();
  };
  const v = settings.schoolPriority;
  return (
    <div class="setting-block">
      <h3>École prioritaire (deadline 15 janv.)</h3>
      <p class="muted small">Demandé à la validation du mock 2 ; décide entre « A sécurité » et B pour un score de 615 à 635.</p>
      <div class="chips" role="radiogroup" aria-label="École prioritaire (réglage)" data-testid="priority-setting">
      {([true, false, null] as const).map((x) => (
        <button key={String(x)} class={`chip-btn ${v === x ? 'on' : ''}`} role="radio" aria-checked={v === x} onClick={() => void set(x)}>
          {x === true ? 'Oui' : x === false ? 'Non' : 'Pas encore décidé'}
        </button>
      ))}
      </div>
    </div>
  );
}

/** La décision de ce mock pose-t-elle la question « École prioritaire ? » dans l'état actuel ? */
function proposalAsksPriority(mock: Mock, env: Env): boolean {
  return propose(mock, { locked: env.state.scenarioLocked, arbiterPending: !!mock.arbiter && env.state.arbiterMock3, schoolPriority: null, fixedDate: env.state.scenario === 'F13' }, env.settings).asksPriority;
}
