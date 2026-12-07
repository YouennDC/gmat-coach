// Séance : composition, chrono cible, correction, statuts, règle 70/50.
// Module pur (sans DOM ni base) : testé dans tests/session.test.ts.

import { DIFFS, TYPES, rangeOf, type AnswerKey, type BookId, type Diff, type QType } from './books.ts';
import { type LocalDate } from './dates.ts';
import { canonical, isBlocked, parseRef, type CatalogQ } from './schedule.ts';
import type { Settings } from './settings.ts';
import { parseGenRef } from '../gen/index.ts';
import { parseDrillRef } from '../gen/drill.ts';
import type { DrillRecord } from './drills.ts';
import type { GenResponse } from '../gen/types.ts';

// ---------------------------------------------------------------------------
// Identifiants
// ---------------------------------------------------------------------------

/**
 * UUID v4. `crypto.randomUUID` n'existe qu'en contexte sécurisé (HTTPS ou localhost) :
 * sur l'adresse du réseau local en HTTP, on le construit avec `crypto.getRandomValues`.
 */
export function uuid(c: Pick<Crypto, 'getRandomValues'> & { randomUUID?: () => string } = globalThis.crypto): string {
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ---------------------------------------------------------------------------
// Enregistrements
// ---------------------------------------------------------------------------

export type Status = 'ok' | 'faux' | 'hasard' | 'lent';

/** Tentative : ajout seul (jamais modifiée), fusion par union entre appareils. */
export interface Attempt {
  id: string;
  /** Identifiant canonique (« og:741 » même si l'on a joué « vr:239 »). */
  questionId: string;
  /** Référence jouée (« vr:239 ») : sa bonne réponse est celle de ce livre. */
  ref: string;
  sessionId: string;
  at: string;
  localDate: LocalDate;
  /** Réponse A–E ; null pour une TPA (auto-correction par colonne). */
  answer: AnswerKey | null;
  tpa?: { col1: boolean; col2: boolean };
  correct: boolean;
  guessed: boolean;
  seconds: number;
  targetSec: number;
  status: Status;
  type: QType;
  diff: Diff;
  /**
   * app (défaut) : question des livres ; atelier : importée de l'ancien atelier (aucune ligne de carnet) ;
   * generated : question générée par le code (statistiques séparées des questions officielles).
   */
  source?: 'app' | 'atelier' | 'generated';
  /** Question générée : niveau (1 à 5) et réponse détaillée (affirmations ou menus). */
  level?: number;
  response?: GenResponse;
}

/** Tentative sur une question générée (statistiques à part, jamais dans le plan). */
export const isGenerated = (a: Pick<Attempt, 'source' | 'questionId'>): boolean => a.source === 'generated' || a.questionId.startsWith('gen:');

export interface SessionAnswer {
  answer: AnswerKey | null;
  tpa?: { col1: boolean; col2: boolean };
  response?: GenResponse;
  /** Question de l'entraîneur rejouée en révision : réponse tapée (la réponse est un DrillRecord, pas une tentative). */
  drill?: { given: string; correct: boolean };
  guessed: boolean;
  seconds: number;
  /** Tentative (ou, pour l'entraîneur, DrillRecord) enregistrée pour cette réponse. */
  attemptId: string;
}

export interface RuleGroup {
  key: string; // « CR|E »
  n: number;
  right: number;
  acc: number;
}

export interface RuleAdvice {
  key: string;
  type: QType;
  diff: Diff;
  outcome: 'level-up' | 'back-to-course' | 'continue' | 'too-few';
  acc: number;
  n: number;
  text: string;
  /** Pour « back-to-course » : famille la plus ratée de la séance. */
  family?: string;
  /** Décision prise par l'utilisateur. */
  decided?: 'applied' | 'ignored';
}

export interface SessionRecord {
  id: string;
  /** Séance de révisions J+3 / J+10 : pas de règle 70/50. */
  review?: boolean;
  /** Séance du plan d'origine (« S1-CR-OG-620-634#1 »), sinon absent. */
  planSessionId?: string;
  label: string;
  /** Références jouées, dans l'ordre. */
  refs: string[];
  mode: 'immediate' | 'end';
  startedAt: string;
  localDate: LocalDate;
  endedAt?: string;
  /** in-progress : lecteur ouvert ; paused : mise en pause, à reprendre (Aujourd'hui ou Séance). */
  state: 'in-progress' | 'paused' | 'done' | 'abandoned';
  current: number;
  /** Secondes déjà passées sur la question courante (reprise). */
  currentSeconds: number;
  answers: Record<number, SessionAnswer>;
  result?: SessionResult;
  updatedAt: string;
}

export interface SessionResult {
  n: number;
  correct: number;
  /** Bonnes réponses pour la règle 70/50 (juste et non devinée). */
  ruleRight: number;
  avgSec: number;
  avgTargetSec: number;
  groups: RuleGroup[];
  advice: RuleAdvice[];
  /** Questions générées : groupes par type (règle 70/50 des générateurs, à part des questions officielles). */
  genGroups?: RuleGroup[];
  /** Ajustements automatiques de niveau faits à la fin de la séance. */
  genAdjust?: GenAdjust[];
  /** Questions douteuses exclues du score et des groupes (V2.1e). */
  excluded?: number;
}

export interface GenAdjust {
  type: QType;
  from: number;
  to: number;
  acc: number;
  text: string;
}

// ---------------------------------------------------------------------------
// Chrono, correction, statut
// ---------------------------------------------------------------------------

/**
 * Cible d'une question : cible du type, + lecture à la 1re question d'un passage RC, et à la 1re question
 * d'un ensemble MSR (même ensemble = même identifiant sans son rang « :k »).
 */
export function targetFor(refs: string[], index: number, settings: Settings, passageOf: Map<string, string>): number {
  const ref = refs[index]!;
  const type = typeOf(ref);
  let t = settings.targetSec[type] ?? settings.targetSec.TA;
  if (type === 'RC') {
    const p = passageOf.get(ref);
    const prev = index > 0 ? passageOf.get(refs[index - 1]!) : undefined;
    if (!p || p !== prev) t += settings.rcReadBonusSec;
  }
  if (type === 'MSR') {
    const set = (r: string) => r.slice(0, r.lastIndexOf(':'));
    if (index === 0 || set(refs[index - 1]!) !== set(ref)) t += settings.msrReadBonusSec;
  }
  return t;
}

export function typeOf(ref: string): QType {
  const g = parseGenRef(ref);
  if (g) return g.type;
  if (parseDrillRef(ref)) return 'PS'; // entraîneur : calcul (Quant), révision J+3 / J+10
  const { book, n } = parseRef(ref);
  const r = rangeOf(book, n);
  if (!r) throw new Error(`Référence hors livre : ${ref}`);
  return r.type;
}

/** Niveau d'un générateur ramené à une difficulté : 1–2 Easy, 3 Medium, 4–5 Hard. */
export const levelDiff = (level: number): Diff => (level <= 2 ? 'E' : level === 3 ? 'M' : 'H');

export function diffOf(ref: string): Diff {
  const g = parseGenRef(ref) ?? parseDrillRef(ref);
  if (g) return levelDiff(g.level);
  const { book, n } = parseRef(ref);
  return rangeOf(book, n)!.diff;
}

/** Faux / Juste au hasard / Juste mais lent (au-delà de la cible) / Juste. */
export function statusOf(correct: boolean, guessed: boolean, seconds: number, targetSec: number): Status {
  if (!correct) return 'faux';
  if (guessed) return 'hasard';
  if (seconds > targetSec) return 'lent';
  return 'ok';
}

export const STATUS_LABEL: Record<Status, string> = {
  ok: 'Juste',
  faux: 'Faux',
  hasard: 'Juste au hasard',
  lent: 'Juste mais lent',
};

/**
 * Ligne pré-remplie au carnet (décision du 30/11) : faux, deviné (même juste) ou plus de 180 s.
 * Dépasser la cible seulement = statistique, pas de ligne au carnet.
 */
export function needsLogEntry(a: Pick<Attempt, 'correct' | 'guessed' | 'seconds'>, settings: Settings): boolean {
  return !a.correct || a.guessed || a.seconds > settings.slowLogSec;
}

/** Règle 70/50 : une réponse juste ET devinée compte comme fausse ; juste mais lent = juste. */
export const ruleRight = (a: Pick<Attempt, 'correct' | 'guessed'>): boolean => a.correct && !a.guessed;

export function grade(key: AnswerKey | null, answer: SessionAnswer): boolean {
  if (key === null) return !!answer.tpa && answer.tpa.col1 && answer.tpa.col2; // pas de point partiel
  return answer.answer === key;
}

// ---------------------------------------------------------------------------
// Règle 70 / 50
// ---------------------------------------------------------------------------

const NEXT: Partial<Record<Diff, Diff>> = { E: 'M', M: 'H' };
const PREV: Partial<Record<Diff, Diff>> = { M: 'E', H: 'M' };

export const COURSE: Record<QType, string> = {
  PS: 'OG ch.3 (Math Review)',
  DS: 'OG ch.5 (Data Insights Review) et ch.3',
  TPA: 'OG ch.5 (Data Insights Review)',
  RC: 'OG ch.7 (Verbal Review)',
  CR: 'OG ch.7 (Verbal Review)',
  TA: 'OG ch.5 (Data Insights Review)',
  GI: 'OG ch.5 (Data Insights Review)',
  MSR: 'OG ch.5 (Data Insights Review)',
};

// ---------------------------------------------------------------------------
// Règle 70/50 des générateurs (automatique, avec « Annuler » ; décision du 2/12)
// ---------------------------------------------------------------------------

/**
 * Pour chaque type généré de la séance (≥ minQuestionsForRule questions) : ≥ 70 % sur les 2 dernières
 * séances → niveau suivant ; < 50 % → niveau inférieur. Juste et deviné = faux (comme pour les livres).
 */
export function adviseGenerators(
  genGroups: RuleGroup[],
  history: (type: QType) => RuleGroup[],
  levels: Partial<Record<QType, number>>,
  settings: Settings,
): GenAdjust[] {
  const { levelUp, backToCourse, levelUpSessions, minQuestionsForRule } = settings.rules;
  const out: GenAdjust[] = [];
  for (const g of genGroups) {
    const type = g.key as QType;
    if (g.n < minQuestionsForRule) continue;
    const from = levels[type] ?? 1;
    const last = [...history(type).filter((h) => h.n >= minQuestionsForRule).slice(-(levelUpSessions - 1)), g];
    const pct = `${Math.round(g.acc * 100)} %`;
    if (last.length >= levelUpSessions && last.every((h) => h.acc >= levelUp) && from < 5) {
      out.push({ type, from, to: from + 1, acc: g.acc, text: `${TYPES[type].label} généré : ${last.map((h) => `${Math.round(h.acc * 100)} %`).join(', ')} sur ${levelUpSessions} séances → niveau ${from + 1}.` });
    } else if (g.acc < backToCourse && from > 1) {
      out.push({ type, from, to: from - 1, acc: g.acc, text: `${TYPES[type].label} généré : ${pct}, sous 50 % → niveau ${from - 1}.` });
    }
  }
  return out;
}

export function genGroupsOf(attempts: Attempt[]): RuleGroup[] {
  const m = new Map<string, RuleGroup>();
  for (const a of attempts.filter(isGenerated)) {
    const g = m.get(a.type) ?? { key: a.type, n: 0, right: 0, acc: 0 };
    g.n++;
    if (ruleRight(a)) g.right++;
    m.set(a.type, g);
  }
  for (const g of m.values()) g.acc = g.right / g.n;
  return [...m.values()];
}

export function groupsOf(attempts: Attempt[]): RuleGroup[] {
  const m = new Map<string, RuleGroup>();
  for (const a of attempts) {
    const key = `${a.type}|${a.diff}`;
    const g = m.get(key) ?? { key, n: 0, right: 0, acc: 0 };
    g.n++;
    if (ruleRight(a)) g.right++;
    m.set(key, g);
  }
  for (const g of m.values()) g.acc = g.right / g.n;
  return [...m.values()];
}

/**
 * Applique la règle à une séance terminée.
 * `history` : groupes des séances précédentes (plus récente en dernier) pour la même clé.
 */
export function adviseRule(
  groups: RuleGroup[],
  history: (key: string) => RuleGroup[],
  settings: Settings,
  attempts: Attempt[],
  familyOf: (questionId: string) => string | undefined,
): RuleAdvice[] {
  const { levelUp, backToCourse, levelUpSessions, minQuestionsForRule } = settings.rules;
  return groups.map((g) => {
    const [type, diff] = g.key.split('|') as [QType, Diff];
    const lbl = `${TYPES[type].label} ${DIFFS[diff]}`;
    const pct = Math.round(g.acc * 100);
    const base = { key: g.key, type, diff, acc: g.acc, n: g.n };
    if (g.n < minQuestionsForRule) {
      return {
        ...base,
        outcome: 'too-few' as const,
        text: `${lbl} : ${pct} % sur ${g.n} question${g.n > 1 ? 's' : ''}. Moins de ${minQuestionsForRule} questions : la règle 70/50 ne s’applique pas.`,
      };
    }
    const prev = history(g.key).filter((h) => h.n >= minQuestionsForRule);
    const lastN = [...prev.slice(-(levelUpSessions - 1)), g];
    if (lastN.length >= levelUpSessions && lastN.every((h) => h.acc >= levelUp) && NEXT[diff]) {
      return {
        ...base,
        outcome: 'level-up' as const,
        text: `${lbl} : ${lastN.map((h) => `${Math.round(h.acc * 100)} %`).join(', ')} sur ${levelUpSessions} séances. Passe en ${DIFFS[NEXT[diff]!]} pour ce type ; le reste de la plage ${DIFFS[diff]} part en réserve.`,
      };
    }
    if (g.acc < backToCourse) {
      const family = worstFamily(attempts.filter((a) => a.type === type && a.diff === diff), familyOf);
      const lower = PREV[diff] ?? 'E';
      return {
        ...base,
        outcome: 'back-to-course' as const,
        family,
        text: `${lbl} : ${pct} %, sous 50 %. Retour au cours (${COURSE[type]})${family ? ` sur « ${family} »` : ''}, puis 10 questions ${DIFFS[lower]} sur cette notion.`,
      };
    }
    return {
      ...base,
      outcome: 'continue' as const,
      text: `${lbl} : ${pct} %. ${g.acc >= levelUp ? 'Au-dessus de 70 % sur une seule séance' : 'Entre 50 et 70 %'} : on continue à ce niveau.`,
    };
  });
}

function worstFamily(attempts: Attempt[], familyOf: (id: string) => string | undefined): string | undefined {
  const m = new Map<string, { n: number; wrong: number }>();
  for (const a of attempts) {
    const f = familyOf(a.questionId);
    if (!f) continue;
    const x = m.get(f) ?? { n: 0, wrong: 0 };
    x.n++;
    if (!ruleRight(a)) x.wrong++;
    m.set(f, x);
  }
  let best: [string, number] | undefined;
  for (const [f, x] of m) if (!best || x.wrong > best[1]) best = [f, x.wrong];
  return best && best[1] > 0 ? best[0] : undefined;
}

/**
 * Réponse de l'entraîneur rejouée en révision, vue comme une tentative pour le score et le détail de la
 * séance seulement (jamais enregistrée comme tentative : hors faiblesses, hors 70/50, hors plan).
 */
export function drillAsAttempt(r: Pick<DrillRecord, 'id' | 'ref' | 'at' | 'localDate' | 'correct' | 'seconds' | 'target' | 'level'>, sessionId: string): Attempt {
  return {
    id: r.id,
    questionId: r.ref,
    ref: r.ref,
    sessionId,
    at: r.at,
    localDate: r.localDate,
    answer: null,
    correct: r.correct,
    guessed: false,
    seconds: r.seconds,
    targetSec: r.target,
    status: statusOf(r.correct, false, r.seconds, r.target),
    type: 'PS',
    diff: levelDiff(r.level),
    source: 'generated',
    level: r.level,
  };
}

export const isDrillRef = (ref: string): boolean => ref.startsWith('gen:drill:');

export function summarize(attempts: Attempt[]): Omit<SessionResult, 'advice' | 'groups'> {
  const n = attempts.length;
  return {
    n,
    correct: attempts.filter((a) => a.correct).length,
    ruleRight: attempts.filter(ruleRight).length,
    avgSec: n ? attempts.reduce((s, a) => s + a.seconds, 0) / n : 0,
    avgTargetSec: n ? attempts.reduce((s, a) => s + a.targetSec, 0) / n : 0,
  };
}

// ---------------------------------------------------------------------------
// Composition d'une séance
// ---------------------------------------------------------------------------

/** « 620-634 », « 1-15, 40, 52 » → numéros triés, sans doublon. */
export function parseRange(s: string): number[] {
  const out = new Set<number>();
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d{1,3})(?:[-–](\d{1,3}))?$/.exec(part);
    if (!m) continue;
    let a = Number(m[1]);
    let b = m[2] ? Number(m[2]) : a;
    if (a > b) [a, b] = [b, a];
    for (let i = a; i <= b; i++) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

export interface Filters {
  book: BookId;
  mode: 'range' | 'filter';
  range?: string;
  parity?: 'all' | 'odd' | 'even';
  types?: QType[];
  diffs?: Diff[];
  families?: string[];
  onlyNew: boolean;
  onlyFailed: boolean;
  count?: number;
}

/**
 * Questions d'une séance composée à la main. Les passages RC sont regroupés : une question RC
 * entraîne tout son passage (dans les limites du filtre « non faites »).
 */
export function composeSession(
  f: Filters,
  catalog: CatalogQ[],
  done: Set<string>,
  failed: Set<string>,
): string[] {
  const byRef = new Map<string, { q: CatalogQ; family: string; passage?: string }>();
  for (const q of catalog) for (const r of q.refs) byRef.set(r.ref, { q, family: r.family, passage: r.passage });
  const keep = (ref: string) => {
    if (isBlocked(ref)) return false;
    const c = canonical(ref);
    if (f.onlyNew && done.has(c)) return false;
    if (f.onlyFailed && !failed.has(c)) return false;
    return true;
  };
  let refs: string[];
  if (f.mode === 'range') {
    refs = parseRange(f.range ?? '')
      .filter((n) => f.parity === 'odd' ? n % 2 === 1 : f.parity === 'even' ? n % 2 === 0 : true)
      .map((n) => `${f.book}:${n}`)
      .filter((r) => byRef.has(r) && keep(r));
  } else {
    refs = [...byRef.entries()]
      .filter(([r, x]) => {
        const { book, n } = parseRef(r);
        if (book !== f.book) return false;
        if (f.types?.length && !f.types.includes(x.q.type)) return false;
        if (f.diffs?.length && !f.diffs.includes(diffOf(r))) return false;
        if (f.families?.length && !f.families.includes(x.family)) return false;
        if (f.parity === 'odd' && n % 2 === 0) return false;
        if (f.parity === 'even' && n % 2 === 1) return false;
        return keep(r);
      })
      .map(([r]) => r)
      .sort((a, b) => parseRef(a).n - parseRef(b).n);
    if (f.count) refs = limitKeepingPassages(refs, f.count, (r) => byRef.get(r)?.passage);
  }
  return refs;
}

/** Garde au plus `count` questions, mais sans couper un passage RC (on s'arrête avant). */
function limitKeepingPassages(refs: string[], count: number, passageOf: (r: string) => string | undefined): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < refs.length) {
    const p = passageOf(refs[i]!);
    const group: string[] = [];
    if (p) while (i < refs.length && passageOf(refs[i]!) === p) group.push(refs[i++]!);
    else group.push(refs[i++]!);
    if (out.length && out.length + group.length > count) break;
    out.push(...group);
    if (out.length >= count) break;
  }
  return out;
}

export const isDataInsights = (ref: string): boolean => TYPES[typeOf(ref)].section === 'DI';
