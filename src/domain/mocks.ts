// Examens blancs et décisions de scénario (CLAUDE.md « Seuils de décision », décisions du 30/11).
// Module pur : testé dans tests/mocks.test.ts. L'appli PROPOSE ; seule la validation change le plan.

import type { Section } from './books.ts';
import { compareLocal, isLocalDate, type LocalDate } from './dates.ts';
import type { Scenario } from './plan.ts';
import type { Settings } from './settings.ts';

export const SECTION_ORDER_DEFAULT: Section[] = ['Quant', 'DI', 'Verbal'];

export interface Mock {
  id: string;
  /** Numéro de l'examen blanc officiel (1 à 6). */
  n: number;
  date: LocalDate;
  total: number;
  quant: number;
  verbal: number;
  di: number;
  /** Ordre des sections testé. */
  order: Section[];
  notes: string;
  /** Mock 3 passé comme arbitre (mock 2 sur une frontière). */
  arbiter?: boolean;
  updatedAt: string;
}

export type MockInput = Omit<Mock, 'id' | 'updatedAt'>;

/** Valeurs impossibles refusées avec la raison. La cohérence total / sections n'est pas vérifiée (formule non publiée). */
export function validateMock(m: Partial<MockInput>, s: Settings): string[] {
  const f = s.format;
  const errs: string[] = [];
  if (!Number.isInteger(m.n) || m.n! < 1 || m.n! > 6) errs.push('Numéro d’examen blanc : de 1 à 6.');
  if (!isLocalDate(m.date)) errs.push('Date invalide.');
  if (!Number.isInteger(m.total) || m.total! < f.totalMin || m.total! > f.totalMax) {
    errs.push(`Total : un entier entre ${f.totalMin} et ${f.totalMax}.`);
  } else if (m.total! % 10 !== 5) {
    errs.push('Total : un score GMAT Focus finit toujours par 5 (ex. 605, 615).');
  }
  for (const [k, label] of [['quant', 'Quant'], ['verbal', 'Verbal'], ['di', 'Data Insights']] as const) {
    const v = m[k];
    if (!Number.isInteger(v) || v! < f.sectionMin || v! > f.sectionMax) errs.push(`${label} : un entier entre ${f.sectionMin} et ${f.sectionMax}.`);
  }
  const o = m.order ?? [];
  if (o.length !== 3 || new Set(o).size !== 3 || !o.every((x) => SECTION_ORDER_DEFAULT.includes(x))) {
    errs.push('Ordre des sections : les trois sections, chacune une fois.');
  }
  return errs;
}

// ---------------------------------------------------------------------------
// Décisions
// ---------------------------------------------------------------------------

export type ProposalKind =
  | 'A-probable' // mock 1 ≥ 625
  | 'keep-feb' // mock 1 585–615
  | 'defer-mock2' // mock 1 à 5 points d'une frontière
  | 'B-locked' // mock 1 < 585
  | 'test-jan9' // mock 2 (ou 3 arbitre) ≥ 645
  | 'A-safety' // 615–635 et école prioritaire
  | 'B' // 615–635 sans école prioritaire, ou < 615
  | 'arbiter-mock3' // mock 2 à 5 points d'une frontière
  | 'record-only'; // mocks suivants, ou B déjà verrouillé

export interface Proposal {
  kind: ProposalKind;
  /** Scénario appliqué à la validation (absent = le scénario ne change pas). */
  scenario?: Scenario;
  title: string;
  detail: string;
  /** La validation doit demander « École prioritaire ? » (mock 2 et mock 3 arbitre). */
  asksPriority: boolean;
}

/**
 * Scores qui encadrent chaque frontière (« à 5 points d'un seuil », décision du 30/11) : le dernier score
 * sous le seuil et le seuil lui-même. Valeurs par défaut : 575/585 et 615/625 (mock 1), 605/615 et 635/645 (mock 2).
 */
export const nearMock1 = (s: Settings) => [s.thresholds.mock1.keepFeb - 10, s.thresholds.mock1.keepFeb, s.thresholds.mock1.scenarioA - 10, s.thresholds.mock1.scenarioA];
export const nearMock2 = (s: Settings) => [s.thresholds.mock2.safety - 10, s.thresholds.mock2.safety, s.thresholds.mock2.test - 10, s.thresholds.mock2.test];

export interface DecisionContext {
  /** Le scénario B a été verrouillé au mock 1 (< 585). */
  locked: boolean;
  /** Le mock 2 est tombé sur une frontière : le prochain mock 3 arbitre. */
  arbiterPending: boolean;
  schoolPriority: boolean | null;
  /** Date du test déjà fixée (plan du 13 févr.) : un mock mesure les progrès, il ne décide plus de la date. */
  fixedDate?: boolean;
}

/** Ce que l'appli propose après ce mock (jamais appliqué sans validation). */
export function propose(m: Pick<Mock, 'n' | 'total'>, ctx: DecisionContext, settings: Settings): Proposal {
  const t1 = settings.thresholds.mock1;
  const t2 = settings.thresholds.mock2;
  const s = m.total;
  if (ctx.fixedDate) {
    return { kind: 'record-only', title: 'Examen blanc enregistré', detail: 'Test fixé au 13 févr. : ce score mesure tes progrès, il ne change pas la date.', asksPriority: false };
  }
  if (m.n === 1) {
    if (nearMock1(settings).includes(s)) {
      return {
        kind: 'defer-mock2',
        title: 'Garder le 6 févr., décision au mock 2',
        detail: `${s} est à 5 points d’une frontière (${t1.keepFeb} ou ${t1.scenarioA}) : le mock 2 tranchera.`,
        asksPriority: false,
      };
    }
    if (s >= t1.scenarioA) {
      return {
        kind: 'A-probable',
        title: 'Scénario A probable : réserver le 9 janv., garder le 6 févr. en retest',
        detail: `${s} ≥ ${t1.scenarioA}. La décision définitive se prend au mock 2.`,
        asksPriority: false,
      };
    }
    if (s >= t1.keepFeb) {
      return { kind: 'keep-feb', title: 'Garder le 6 févr., décision au mock 2', detail: `${s} entre ${t1.keepFeb} et ${t1.scenarioA - 10}.`, asksPriority: false };
    }
    return {
      kind: 'B-locked',
      scenario: 'B',
      title: 'Scénario B verrouillé : test le 6 févr.',
      detail: `${s} < ${t1.keepFeb}. Écoles de 1re vague en R3 ; demander à l’école prioritaire (deadline 15 janv.) si un score postérieur est accepté.`,
      asksPriority: false,
    };
  }

  const isArbiter = m.n === 3 && ctx.arbiterPending;
  if ((m.n === 2 || isArbiter) && !ctx.locked) {
    // Mock 2 : garde-fou des frontières. Mock 3 arbitre : seuils du mock 2, appliqués strictement.
    if (m.n === 2 && nearMock2(settings).includes(s)) {
      return {
        kind: 'arbiter-mock3',
        title: 'Le mock 3 arbitre, le mardi 5 janv.',
        detail: `${s} est à 5 points d’une frontière (${t2.safety} ou ${t2.test}). Le mock 3 du 16 janv. est avancé au 5 janv. et décide, avec les seuils du mock 2.`,
        asksPriority: true,
      };
    }
    const who = isArbiter ? 'Mock 3 (arbitre)' : 'Mock 2';
    if (s >= t2.test) {
      return { kind: 'test-jan9', scenario: 'A', title: 'Test le 9 janv. (scénario A)', detail: `${who} : ${s} ≥ ${t2.test}.`, asksPriority: true };
    }
    if (s >= t2.safety) {
      return ctx.schoolPriority
        ? {
            kind: 'A-safety',
            scenario: 'A-retest',
            title: '« A sécurité » : test le 9 janv. et retest le 6 févr.',
            detail: `${who} : ${s} entre ${t2.safety} et ${t2.test - 10}, école prioritaire.`,
            asksPriority: true,
          }
        : {
            kind: 'B',
            scenario: 'B',
            title: 'Scénario B : test le 6 févr.',
            detail: `${who} : ${s} entre ${t2.safety} et ${t2.test - 10}, école non prioritaire.`,
            asksPriority: true,
          };
    }
    return { kind: 'B', scenario: 'B', title: 'Scénario B : test le 6 févr.', detail: `${who} : ${s} < ${t2.safety}.`, asksPriority: true };
  }
  return {
    kind: 'record-only',
    title: 'Examen blanc enregistré',
    detail: ctx.locked && m.n === 2 ? 'Le scénario B a été verrouillé au mock 1.' : 'Pas de seuil de décision pour ce mock.',
    asksPriority: false,
  };
}

// ---------------------------------------------------------------------------
// Garde-fous et part du temps
// ---------------------------------------------------------------------------

export const SECTIONS: Array<{ key: 'quant' | 'verbal' | 'di'; section: Section; label: string }> = [
  { key: 'quant', section: 'Quant', label: 'Quant' },
  { key: 'verbal', section: 'Verbal', label: 'Verbal' },
  { key: 'di', section: 'DI', label: 'Data Insights' },
];

export interface Alert {
  kind: 'weak-section' | 'slow-progress';
  text: string;
}

/** Section très en dessous des deux autres (≥ weakSectionGap points sous leur moyenne) : elle plafonne le total. */
export function weakSection(m: Pick<Mock, 'quant' | 'verbal' | 'di'>, settings: Settings): Section | null {
  for (const s of SECTIONS) {
    const others = SECTIONS.filter((x) => x.key !== s.key).map((x) => m[x.key]);
    if (m[s.key] <= (others[0]! + others[1]!) / 2 - settings.thresholds.weakSectionGap) return s.section;
  }
  return null;
}

export function alertsFor(m: Mock, mocks: Mock[], settings: Settings): Alert[] {
  const out: Alert[] = [];
  const weak = weakSection(m, settings);
  if (weak) {
    out.push({
      kind: 'weak-section',
      text: `${SECTIONS.find((x) => x.section === weak)!.label} est très en dessous des deux autres sections : elle plafonne le total.`,
    });
  }
  if (m.n === 2 || (m.n === 3 && m.arbiter)) {
    const m1 = mocks.find((x) => x.n === 1);
    if (m1 && m.total - m1.total < settings.thresholds.minProgress) {
      out.push({
        kind: 'slow-progress',
        text: `${m.total - m1.total >= 0 ? '+' : ''}${m.total - m1.total} points depuis le mock 1 (moins de ${settings.thresholds.minProgress}) : problème de méthode, pas de volume.`,
      });
    }
  }
  return out;
}

export function strongestWeakest(m: Pick<Mock, 'quant' | 'verbal' | 'di'>): { strongest: Section; weakest: Section } {
  const sorted = [...SECTIONS].sort((a, b) => m[a.key] - m[b.key]);
  return { weakest: sorted[0]!.section, strongest: sorted[2]!.section };
}

export interface ShareShift {
  from: Section;
  to: Section;
  points: number;
  next: Record<Section, number>;
}

/** Après chaque mock : +10 points de part du temps pour la section la plus basse, pris sur la plus haute, si l'écart dépasse 3. */
export function timeShareShift(m: Pick<Mock, 'quant' | 'verbal' | 'di'>, share: Record<Section, number>, settings: Settings): ShareShift | null {
  const { strongest, weakest } = strongestWeakest(m);
  const key = (s: Section) => SECTIONS.find((x) => x.section === s)!.key;
  if (m[key(strongest)] - m[key(weakest)] <= settings.thresholds.sectionGapForShift) return null;
  const step = settings.thresholds.shareShift;
  const take = Math.min(step, share[strongest]);
  const next = { ...share, [strongest]: round(share[strongest] - take), [weakest]: round(share[weakest] + take) };
  return { from: strongest, to: weakest, points: Math.round(take * 100), next };
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** Dernier mock (par date puis numéro). */
export function latestMock(mocks: Mock[]): Mock | undefined {
  return [...mocks].sort((a, b) => compareLocal(a.date, b.date) || a.n - b.n).at(-1);
}

export interface Decision {
  id: string;
  mockId: string;
  n: number;
  total: number;
  proposal: Proposal;
  /** Réponse à « École prioritaire ? » donnée à la validation (mock 2, mock 3 arbitre). */
  priority: boolean | null;
  alerts: Alert[];
  shift: ShareShift | null;
  shiftApplied: boolean;
  /** cancelled : décision validée puis annulée (mock modifié ou effacé). */
  status: 'pending' | 'validated' | 'refused' | 'cancelled';
  createdAt: string;
  decidedAt?: string;
}

/** Date du mock 3 arbitre (décision du 30/11) : le mardi 5 janv., comme en S7-A. */
export const ARBITER_MOCK3_DATE: LocalDate = '2027-01-05';
export const TEST_A_DATE: LocalDate = '2027-01-09';

// ---------------------------------------------------------------------------
// Modification ou effacement d'un mock : annulation des décisions qui en dépendent
// ---------------------------------------------------------------------------

export interface DecisionState {
  scenario: Scenario;
  scenarioLocked: boolean;
  arbiterMock3: boolean;
  timeShare: Record<Section, number>;
}

/** Ordre des décisions : heure de validation, puis n° du mock (deux validations dans la même seconde). */
const byDecision = (a: Decision, b: Decision) => (a.decidedAt ?? '').localeCompare(b.decidedAt ?? '') || a.n - b.n;

/** Rejoue les décisions validées, dans l'ordre où elles ont été prises, depuis l'état initial. */
export function replayDecisions(validated: Decision[], initialShare: Record<Section, number>): DecisionState {
  const st: DecisionState = { scenario: 'undecided', scenarioLocked: false, arbiterMock3: false, timeShare: { ...initialShare } };
  for (const d of [...validated].sort(byDecision)) {
    if (d.proposal.kind === 'arbiter-mock3') st.arbiterMock3 = true;
    if (d.proposal.kind === 'B-locked') st.scenarioLocked = true;
    if (d.proposal.scenario) st.scenario = d.proposal.scenario;
    if (d.shiftApplied && d.shift) {
      const p = d.shift.points / 100;
      const take = Math.min(p, st.timeShare[d.shift.from]);
      st.timeShare = { ...st.timeShare, [d.shift.from]: round(st.timeShare[d.shift.from] - take), [d.shift.to]: round(st.timeShare[d.shift.to] + take) };
    }
  }
  return st;
}

export interface CancellationPlan {
  /** Décisions validées à annuler : celle du mock touché et toutes celles prises après (leur contexte change). */
  cancel: Decision[];
  before: DecisionState;
  after: DecisionState;
  /** Ce qui sera reconstruit, en clair. */
  changes: string[];
  /** Mocks dont la décision sera reproposée (en attente de validation). */
  repropose: string[];
}

const SC_LABEL: Record<Scenario, string> = {
  undecided: 'non décidé (plan B par défaut)',
  A: 'A — test le 9 janv.',
  B: 'B — test le 6 févr.',
  'A-retest': 'A puis retest le 6 févr.',
  F13: 'test le 13 févr.',
};

/**
 * Ce qu'implique la modification ou l'effacement d'un mock : null si aucune décision validée n'en dépend.
 * `current` : l'état actuel du plan et la part du temps actuelle.
 */
export function planCancellation(
  mockId: string,
  decisions: Decision[],
  current: DecisionState,
  initialShare: Record<Section, number>,
): CancellationPlan | null {
  const validated = decisions.filter((d) => d.status === 'validated').sort(byDecision);
  const target = validated.find((d) => d.mockId === mockId);
  if (!target) return null;
  const cancel = validated.slice(validated.indexOf(target));
  const keep = validated.filter((d) => !cancel.includes(d));
  const replayed = replayDecisions(keep, initialShare);
  // Plan du 13 févr. : choisi directement, il ne dépend d'aucun mock.
  const after: DecisionState = current.scenario === 'F13' ? { ...replayed, scenario: 'F13' } : replayed;
  const changes: string[] = [];
  if (after.scenario !== current.scenario) {
    changes.push(`Scénario : ${SC_LABEL[current.scenario]} → ${SC_LABEL[after.scenario]} ; S7 à S11 reconstruits à partir d’aujourd’hui, sans les questions faites.`);
  }
  if (current.scenarioLocked && !after.scenarioLocked) changes.push('Le verrou « scénario B » est levé.');
  if (current.arbiterMock3 && !after.arbiterMock3) changes.push('Le mock 3 arbitre du 5 janv. est retiré ; le mock 3 du 16 janv. est rétabli.');
  const shareChanged = (Object.keys(after.timeShare) as Section[]).some((k) => Math.abs(after.timeShare[k] - current.timeShare[k]) > 1e-9);
  if (shareChanged) {
    const fmt = (t: Record<Section, number>) => SECTIONS.map((s) => `${s.label} ${Math.round(t[s.section] * 100)} %`).join(', ');
    changes.push(`Part du temps : ${fmt(current.timeShare)} → ${fmt(after.timeShare)}.`);
  }
  for (const d of cancel) changes.push(`Décision annulée : mock ${d.n} (${d.total}) — ${d.proposal.title}.`);
  return {
    cancel,
    before: current,
    after,
    changes,
    repropose: cancel.filter((d) => d.mockId !== mockId).map((d) => d.mockId),
  };
}
