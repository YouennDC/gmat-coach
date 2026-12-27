// Moteur du plan : plages → questions → séances → calendrier → retard → proposition de coupe.
// Module pur : toutes les entrées (date du jour, réglages, catalogue, état, questions faites)
// sont passées en paramètres, ce qui rend chaque règle testable.

import { BLOCKED, DUPLICATES, TYPES, rangeOf, refId, type BookId, type Diff, type QType, type Section } from './books.ts';
import { addDays, compareLocal, daysBetween, isoWeekday, type LocalDate } from './dates.ts';
import {
  GEN_DI_TYPES,
  PLAN_START,
  itemsFor,
  weeksFor,
  type PlanItem,
  type Scenario,
  type Timed,
  type WeekDef,
} from './plan.ts';
import type { Settings } from './settings.ts';

// ---------------------------------------------------------------------------
// Entrées
// ---------------------------------------------------------------------------

/** Vue allégée d'une question du pack (aucune réponse ici). */
export interface CatalogQ {
  id: string;
  type: QType;
  diff: Diff;
  section: Section;
  refs: Array<{ ref: string; book: BookId; n: number; family: string; passage?: string }>;
}

export interface PlanState {
  id: 'plan';
  scenario: Scenario;
  /** Date à partir de laquelle le plan est (re)construit ; les questions faites avant sont retirées. */
  rebaseOn: LocalDate;
  /** Questions coupées (identifiants canoniques). */
  cutRefs: string[];
  /** Éléments entiers coupés (filtres dynamiques). */
  cutItems: string[];
  /** Questions mises en réserve par la règle 70/50 (montée de niveau). */
  reserveRefs: string[];
  /** Éléments ajoutés par la règle 70/50 (retour au cours + 10 questions du niveau inférieur). */
  extraItems: PlanItem[];
  /** Scénario B verrouillé au mock 1 (< 585) : le mock 2 ne le change plus. */
  scenarioLocked: boolean;
  /** Mock 2 sur une frontière : le mock 3 du 16 janv. est avancé au mardi 5 janv. et arbitre. */
  arbiterMock3: boolean;
  /** Éléments sans question marqués faits (cours, analyses, jalons, séances filtrées) → date. */
  doneItems: Record<string, LocalDate>;
  /** Débordement (minutes) déjà présenté et refusé : on ne le repropose que s'il augmente. */
  overflowAck: number;
  log: Array<{
    at: string;
    on: LocalDate;
    action: 'cut' | 'refuse' | 'scenario' | 'done' | 'undone' | 'level-up' | 'back-to-course';
    detail: string;
  }>;
  updatedAt: string;
}

export function defaultPlanState(now: Date = new Date()): PlanState {
  return {
    id: 'plan',
    scenario: 'undecided',
    rebaseOn: PLAN_START,
    cutRefs: [],
    cutItems: [],
    reserveRefs: [],
    extraItems: [],
    scenarioLocked: false,
    arbiterMock3: false,
    doneItems: {},
    overflowAck: 0,
    log: [],
    updatedAt: now.toISOString(),
  };
}

export interface PlanContext {
  today: LocalDate;
  settings: Settings;
  /** null si le pack n'est pas importé : les plages restent utilisables, pas les filtres. */
  catalog: CatalogQ[] | null;
  state: PlanState;
  /** Questions faites (id canonique) → date locale de la 1re tentative. */
  done: Map<string, LocalDate>;
  /** Section la plus forte (dernier mock) ; null = inconnue. */
  strongestSection?: Section | null;
  /** Section la plus faible (dernier mock) ; null = inconnue. */
  weakestSection?: Section | null;
  /** Familles faibles (moteur V2) ; vide = aucune établie. */
  weakFamilies?: Set<string>;
  /** Type officiel le plus faible (moteur V2.3) ; null = données insuffisantes. */
  weakestType?: QType | null;
  /** Jours où des révisions J+3/J+10 sont dues (15 min réservées les jours de télétravail). */
  reviewDays?: Set<LocalDate>;
}

// ---------------------------------------------------------------------------
// Références
// ---------------------------------------------------------------------------

const CANON = new Map<string, string>();
for (const [a, b] of DUPLICATES) CANON.set(b, a);
/** « vr:239 » → « og:741 » (même question, comptée une fois). */
export const canonical = (ref: string): string => CANON.get(ref) ?? ref;

/** Question bloquée en attente d'une décision (voir BLOCKED) : jamais proposée. */
export const isBlocked = (ref: string): boolean => canonical(ref) in BLOCKED;

export function parseRef(ref: string): { book: BookId; n: number } {
  const [book, n] = ref.split(':') as [BookId, string];
  return { book, n: Number(n) };
}

const typeOfRef = (ref: string): QType | null => {
  const { book, n } = parseRef(ref);
  return rangeOf(book, n)?.type ?? null;
};

// ---------------------------------------------------------------------------
// Séances
// ---------------------------------------------------------------------------

export interface PlannedSession {
  id: string;
  itemId: string;
  week: string;
  kind: PlanItem['kind'];
  label: string;
  /** Références affichées (« vr:239 ») ; null pour un filtre pas encore résolu ou un élément sans question. */
  refs: string[] | null;
  count: number;
  minutes: number;
  protected: boolean;
  timed: Timed;
  type?: QType;
  index: number;
  of: number;
  fixedDate?: LocalDate;
  /** Rappel d'un jalon (voir PlanItem.remind). */
  remind?: PlanItem['remind'];
  /** Difficulté de la série (ordre Easy → Medium → Hard d'un même type). */
  diff?: Diff;
  /** Cours : types préparés (ordre cours → série). */
  covers?: QType[];
  /** Séance de questions générées (types et nombre), générées au démarrage. */
  gen?: PlanItem['gen'];
  /** Planifiée avant le début de sa semaine (avance de 7 jours au plus). */
  advanced?: boolean;
  /** 20 min de notion en S1–S3 (sans chrono) ; 0 à partir de S4 (décision du 30/11). */
  notionMin: number;
  /** Taille d'un bloc pour remplir une fin de créneau : 5 en S1–S3, 10 à partir de S4. */
  blockSize: number;
  /** Bloc détaché d'une séance pour remplir une fin de créneau. */
  isBlock: boolean;
  /** Date planifiée ; null = ne tient pas avant la fin du plan. */
  date: LocalDate | null;
  /** Planifiée après la fin de sa semaine (report). */
  carried: boolean;
}

export interface ItemStatus {
  item: PlanItem;
  /** Toutes les questions de l'élément (faites comprises). */
  refs: string[] | null;
  total: number;
  done: number;
  cut: number;
  state: 'faite' | 'en cours' | 'à venir' | 'en retard' | 'coupée' | 'en réserve' | 'manquée';
  reserve: number;
  /** Questions de la plage bloquées en attente d'une décision. */
  blocked: string[];
  sessions: PlannedSession[];
}

export interface WeekStatus {
  week: WeekDef;
  capacityMin: number;
  plannedMin: number;
  doneMin: number;
  items: ItemStatus[];
}

export interface PlanResult {
  scenario: Scenario;
  weeks: WeekStatus[];
  sessions: PlannedSession[];
  /** Séances qui ne tiennent plus avant le test. */
  overflow: PlannedSession[];
  /** Séances planifiées avant aujourd'hui et non faites (hors dates imposées). */
  late: PlannedSession[];
  isDone: (s: PlannedSession) => boolean;
  doneDate: (s: PlannedSession) => LocalDate | null;
}

const SESSION_MAX = 15;
const NOTION_MIN = 20;
const AVG_TARGET_SEC = 125;

/**
 * Durée d'une séance de questions : notion (20 min en S1–S3, 0 ensuite) + résolution
 * + revue au moins aussi longue que la résolution.
 */
export function sessionMinutes(
  refs: string[] | null,
  count: number,
  type: QType | undefined,
  settings: Settings,
  passages = 0,
  notionMin = NOTION_MIN,
): number {
  let sec: number;
  if (refs) {
    sec = refs.reduce((s, r) => s + settings.targetSec[typeOfRef(r) ?? 'PS'], 0);
  } else {
    sec = count * (type ? settings.targetSec[type] : AVG_TARGET_SEC);
  }
  sec += passages * settings.rcReadBonusSec;
  return Math.ceil((notionMin + (2 * sec) / 60) / 5) * 5;
}

/** Découpe n questions en paquets équilibrés de 15 au plus (12–15 en pratique). */
export function chunkSizes(n: number): number[] {
  if (n <= 0) return [];
  const k = Math.ceil(n / SESSION_MAX);
  const base = Math.floor(n / k);
  const extra = n % k;
  return Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0));
}

interface Resolved {
  item: PlanItem;
  /** Toutes les questions de l'élément (faites comprises), ou null si non résoluble. */
  all: string[] | null;
}

const SECTION_TYPES: Record<Section, QType[]> = { Quant: ['PS'], Verbal: ['CR', 'RC'], DI: ['DS', 'TPA'] };

/**
 * Filtres qui dépendent du dernier mock (section la plus faible), traduits en critères concrets.
 *  - S4 « 2 séances sur la section la plus faible du mock 1 » : OG Medium des types de cette section ;
 *  - S11-B « Hard Reviews de la section la plus faible » : QRv Hard (Quant), VRv Hard (Verbal) ;
 *    Data Insights n'a pas de Reviews : OG Hard DS/TPA (hypothèse, à valider).
 */
function concreteFilter(f: NonNullable<PlanItem['filter']>, weakest: Section | null | undefined, eng: Engine) {
  // Moteur de recommandation (V2.3) : familles faibles (S3) et type le plus faible (S7-A).
  if (f.dynamic === 'weak-families')
    return eng.weakFamilies?.size
      ? { books: f.books, types: [f.type ?? 'PS'] as QType[], diff: (f.diff ?? 'E') as Diff, families: eng.weakFamilies, parity: f.parity, from: f.from, to: f.to }
      : null;
  if (f.dynamic === 'weakest-type') return eng.weakestType ? { books: ['og'] as BookId[], types: [eng.weakestType], diff: (f.diff ?? 'H') as Diff } : null;
  if (!weakest) return null;
  if (f.dynamic === 'weakest-section') return { books: ['og'] as BookId[], types: SECTION_TYPES[weakest], diff: 'M' as Diff };
  if (f.dynamic === 'weakest-section-hard-reviews') {
    if (weakest === 'Quant') return { books: ['qr'] as BookId[], types: ['PS'] as QType[], diff: 'H' as Diff };
    if (weakest === 'Verbal') return { books: ['vr'] as BookId[], types: ['CR', 'RC'] as QType[], diff: 'H' as Diff };
    return null; // Data Insights : questions générées (voir resolveItems)
  }
  return null;
}

/** Données du moteur de recommandation utilisées par le plan (V2.3). */
export interface Engine {
  weakFamilies?: Set<string>;
  weakestType?: QType | null;
}

/** Résout chaque élément en questions, dans l'ordre du plan, sans jamais prévoir deux fois la même. */
export function resolveItems(items: PlanItem[], catalog: CatalogQ[] | null, weakest?: Section | null, eng: Engine = {}): Resolved[] {
  const assigned = new Set<string>();
  const byRef = new Map<string, { q: CatalogQ; r: CatalogQ['refs'][number] }>();
  const passageMembers = new Map<string, string[]>();
  if (catalog) {
    for (const q of catalog) {
      for (const r of q.refs) {
        byRef.set(r.ref, { q, r });
        if (r.passage) {
          const list = passageMembers.get(r.passage) ?? [];
          list.push(r.ref);
          passageMembers.set(r.passage, list);
        }
      }
    }
  }
  const take = (ref: string, out: string[]) => {
    const c = canonical(ref);
    if (assigned.has(c) || c in BLOCKED) return;
    assigned.add(c);
    out.push(ref);
  };

  return items.map((item) => {
    if (item.refs) {
      const out: string[] = [];
      for (const r of item.refs) take(r, out);
      return { item, all: out };
    }
    if (item.kind === 'range' && item.book && item.from && item.to) {
      const out: string[] = [];
      for (let n = item.from; n <= item.to; n++) {
        if (item.parity === 'odd' && n % 2 === 0) continue;
        if (item.parity === 'even' && n % 2 === 1) continue;
        const ref = refId(item.book, n);
        const p = byRef.get(ref)?.r.passage;
        if (item.type === 'RC' && p) {
          // Un passage RC n'est jamais coupé : il va entier au 1er élément qui le touche.
          for (const m of passageMembers.get(p) ?? [ref]) take(m, out);
        } else {
          take(ref, out);
        }
      }
      out.sort((a, b) => parseRef(a).n - parseRef(b).n);
      return { item, all: out };
    }
    if (item.kind === 'filter' && item.filter && !item.filter.dynamic && catalog) {
      const f = item.filter;
      const out: string[] = [];
      for (const q of catalog) {
        if (out.length >= f.count) break;
        if (f.type && q.type !== f.type) continue;
        if (f.diff && q.diff !== f.diff) continue;
        const r = q.refs.find((x) => f.books.includes(x.book));
        if (!r) continue;
        if (f.parity === 'odd' && r.n % 2 === 0) continue;
        if (f.parity === 'even' && r.n % 2 === 1) continue;
        if (f.from && r.n < f.from) continue;
        if (f.to && r.n > f.to) continue;
        if (f.families?.length && !f.families.includes(r.family)) continue;
        if (assigned.has(canonical(r.ref))) continue;
        take(r.ref, out);
      }
      return { item, all: out };
    }
    // S11-B, section la plus faible = Data Insights : d'abord des questions générées (TA, GI, MSR ;
    // TPA n'a pas de générateur tant que 2.1c est reportée). Décision du plan V2, moteur V2.3.
    if (item.kind === 'filter' && item.filter?.dynamic === 'weakest-section-hard-reviews' && weakest === 'DI') {
      const gen: PlanItem = { ...item, kind: 'generated', gen: { types: GEN_DI_TYPES, count: item.filter.count }, note: 'Data Insights, section la plus faible : questions générées TA, GI et MSR (les livres n’ont pas de Reviews DI).' };
      return { item: gen, all: null };
    }
    const conc = item.kind === 'filter' && item.filter?.dynamic && catalog ? concreteFilter(item.filter, weakest, eng) : null;
    if (conc && item.filter) {
      const out: string[] = [];
      const extra = conc as { families?: Set<string>; parity?: 'odd' | 'even'; from?: number; to?: number };
      for (const q of catalog!) {
        if (out.length >= item.filter.count) break;
        if (!conc.types.includes(q.type) || q.diff !== conc.diff) continue;
        const r = q.refs.find((x) => conc.books.includes(x.book));
        if (!r || assigned.has(canonical(r.ref))) continue;
        if (extra.families && !extra.families.has(r.family)) continue;
        if (extra.parity === 'odd' && r.n % 2 === 0) continue;
        if (extra.parity === 'even' && r.n % 2 === 1) continue;
        if (extra.from && r.n < extra.from) continue;
        if (extra.to && r.n > extra.to) continue;
        // RC : le passage entier.
        if (r.passage) for (const m of passageMembers.get(r.passage) ?? [r.ref]) take(m, out);
        else take(r.ref, out);
      }
      return { item, all: out };
    }
    return { item, all: null };
  });
}

function buildSessions(resolved: Resolved[], ctx: PlanContext, excluded: Set<string>, catalog: CatalogQ[] | null): PlannedSession[] {
  const passageOf = new Map<string, string>();
  for (const q of catalog ?? []) for (const r of q.refs) if (r.passage) passageOf.set(r.ref, r.passage);
  const out: PlannedSession[] = [];

  for (const { item, all } of resolved) {
    const notionMin = item.timed === 'none' && (item.kind === 'range' || item.kind === 'filter') ? NOTION_MIN : 0;
    const firstRef = all?.[0];
    const diff: Diff | undefined =
      item.book && item.from ? rangeOf(item.book, item.from)?.diff : item.filter?.diff ?? (firstRef ? rangeOf(parseRef(firstRef).book, parseRef(firstRef).n)?.diff : undefined);
    const base = {
      diff,
      covers: item.covers,
      notionMin,
      blockSize: item.timed === 'none' ? 5 : 10,
      isBlock: false,
      itemId: item.id,
      week: item.week,
      kind: item.kind,
      protected: item.protected,
      timed: item.timed,
      type: item.type,
      fixedDate: item.date,
      remind: item.remind,
      date: null,
      carried: false,
    };
    if (item.kind === 'range' || (item.kind === 'filter' && all) || item.refs) {
      const refs = (all ?? []).filter((r) => !excluded.has(canonical(r)));
      const groups = item.type === 'RC' ? chunkPassages(refs, passageOf) : chunkBySize(refs);
      groups.forEach((g, i) => {
        const passages = item.type === 'RC' ? new Set(g.map((r) => passageOf.get(r) ?? r)).size : 0;
        out.push({
          ...base,
          id: `${item.id}#${i + 1}`,
          label: groups.length > 1 ? `${item.label} (${i + 1}/${groups.length})` : item.label,
          refs: g,
          count: g.length,
          minutes: sessionMinutes(g, g.length, item.type, ctx.settings, passages, notionMin),
          index: i + 1,
          of: groups.length,
        });
      });
      continue;
    }
    if (item.kind === 'filter' && item.filter) {
      if (ctx.state.cutItems.includes(item.id)) continue;
      const sizes = chunkSizes(item.filter.count);
      sizes.forEach((n, i) => {
        out.push({
          ...base,
          id: `${item.id}#${i + 1}`,
          label: sizes.length > 1 ? `${item.label} (${i + 1}/${sizes.length})` : item.label,
          refs: null,
          count: n,
          minutes: sessionMinutes(null, n, item.filter!.type, ctx.settings, 0, notionMin),
          index: i + 1,
          of: sizes.length,
        });
      });
      continue;
    }
    out.push({
      ...base,
      id: item.id,
      label: item.label,
      refs: null,
      count: item.gen?.count ?? 0,
      gen: item.gen,
      minutes: item.minutes ?? 0,
      index: 1,
      of: 1,
    });
  }
  return out;
}

function chunkBySize(refs: string[]): string[][] {
  const out: string[][] = [];
  let i = 0;
  for (const n of chunkSizes(refs.length)) {
    out.push(refs.slice(i, i + n));
    i += n;
  }
  return out;
}

/** RC : on regroupe des passages entiers, 15 questions au plus par séance (sauf passage plus long). */
function chunkPassages(refs: string[], passageOf: Map<string, string>): string[][] {
  if (!refs.some((r) => passageOf.has(r))) return chunkBySize(refs);
  const groups: string[][] = [];
  let cur: string[] = [];
  let i = 0;
  while (i < refs.length) {
    const p = passageOf.get(refs[i]!) ?? refs[i]!;
    const block: string[] = [];
    while (i < refs.length && (passageOf.get(refs[i]!) ?? refs[i]!) === p) block.push(refs[i++]!);
    if (cur.length && cur.length + block.length > SESSION_MAX) {
      groups.push(cur);
      cur = [];
    }
    cur.push(...block);
  }
  if (cur.length) groups.push(cur);
  return groups;
}

// ---------------------------------------------------------------------------
// Calendrier
// ---------------------------------------------------------------------------

/** Temps réservé aux révisions J+3/J+10 les jours de télétravail où des révisions sont dues. */
export const REVIEW_RESERVE_MIN = 15;

/**
 * Temps disponible pour le plan un jour donné : 0 les jours sans séance du plan (sur site, 24–25 déc.) ;
 * les jours de télétravail où des révisions sont dues, 15 min leur sont réservées (décision du 30/11).
 */
export function planCapacity(d: LocalDate, settings: Settings, reviewDays?: Set<LocalDate>): number {
  if (settings.blackout.includes(d)) return 0;
  const day = settings.week[isoWeekday(d) as 1];
  if (day.reviewsOnly) return 0;
  return day.kind === 'remote' && reviewDays?.has(d) ? Math.max(0, day.minutes - REVIEW_RESERVE_MIN) : day.minutes;
}

/** Avance maximale d'une séance avant le début de sa semaine (décision du 30/11). */
export const MAX_ADVANCE_DAYS = 7;

/**
 * Peut-on placer queue[i] maintenant, en sautant les séances qui la précèdent dans la file ?
 * Jamais devant : une séance de la même plage, un cours qui prépare ce type, ni aucune série du même
 * type (l'ordre du plan est gardé : Easy → Medium → Hard, et plages d'un même niveau dans l'ordre).
 */
function canJump(queue: PlannedSession[], i: number): boolean {
  const s = queue[i]!;
  for (let j = 0; j < i; j++) {
    const x = queue[j]!;
    if (x.itemId === s.itemId) return false;
    if (s.type && x.kind === 'course' && x.covers?.includes(s.type)) return false;
    if (s.type && x.type === s.type) return false;
  }
  return true;
}

/**
 * Détache le début d'une séance (un bloc de 5 ou 10 questions, passages RC entiers) s'il tient
 * dans `room` minutes. La séance d'origine garde le reste (et sa notion éventuelle).
 */
function takeBlock(s: PlannedSession, room: number, settings: Settings, passageOf: Map<string, string>): PlannedSession | null {
  if (!s.refs || s.refs.length <= 1 || s.fixedDate) return null;
  const size = Math.min(s.blockSize, s.refs.length - 1);
  const block: string[] = [];
  let i = 0;
  while (i < s.refs.length) {
    const p = passageOf.get(s.refs[i]!);
    const group: string[] = [];
    if (p) while (i < s.refs.length && passageOf.get(s.refs[i]!) === p) group.push(s.refs[i++]!);
    else group.push(s.refs[i++]!);
    if (block.length + group.length > size) break;
    block.push(...group);
  }
  if (!block.length || block.length >= s.refs.length) return null;
  const passages = s.type === 'RC' ? new Set(block.map((r) => passageOf.get(r) ?? r)).size : 0;
  const minutes = sessionMinutes(block, block.length, s.type, settings, passages, 0);
  if (minutes > room) return null;
  const rest = s.refs.slice(block.length);
  const restPassages = s.type === 'RC' ? new Set(rest.map((r) => passageOf.get(r) ?? r)).size : 0;
  const n = (blockCounter.get(s.id) ?? 0) + 1;
  blockCounter.set(s.id, n);
  const b: PlannedSession = {
    ...s,
    id: `${s.id}.b${n}`,
    label: `${s.label} — bloc de ${block.length}`,
    refs: block,
    count: block.length,
    minutes,
    notionMin: 0,
    isBlock: true,
  };
  s.refs = rest;
  s.count = rest.length;
  s.minutes = sessionMinutes(rest, rest.length, s.type, settings, restPassages, s.notionMin);
  return b;
}
const blockCounter = new Map<string, number>();

function scheduleSessions(
  sessions: PlannedSession[],
  weeks: WeekDef[],
  start: LocalDate,
  settings: Settings,
  passageOf: Map<string, string>,
  reviewDays?: Set<LocalDate>,
  settled: Set<PlannedSession> = new Set(),
): void {
  blockCounter.clear();
  const used = new Map<string, number>();
  for (const s of sessions) {
    if (!s.fixedDate) continue;
    // Éléments à date fixe : jamais déplacés.
    s.date = s.fixedDate;
    // Mock, test et analyse occupent la journée ; un jalon (sans durée) ne prend rien.
    const full = s.kind === 'mock' || s.kind === 'test' || s.kind === 'analysis';
    used.set(s.fixedDate, full ? Infinity : (used.get(s.fixedDate) ?? 0) + s.minutes);
  }
  if (!weeks.length) return;
  const weekOfId = new Map(weeks.map((w) => [w.id, w]));
  const queue: PlannedSession[] = [];
  let next = 0; // prochaine semaine à mettre dans la file
  const enqueue = () => {
    const w = weeks[next++]!;
    queue.push(...sessions.filter((s) => s.week === w.id && !s.fixedDate && !settled.has(s)));
  };
  const last = weeks[weeks.length - 1]!.end;
  for (let d = weeks[0]!.start; compareLocal(d, last) <= 0; d = addDays(d, 1)) {
    // Semaines commencées : leur contenu entre dans la file, dans l'ordre du plan.
    while (next < weeks.length && compareLocal(weeks[next]!.start, d) <= 0) enqueue();
    if (compareLocal(d, start) < 0) continue;
    const cap = planCapacity(d, settings, reviewDays);
    if (cap === 0) continue;
    let u = used.get(d) ?? 0;
    const place = (s: PlannedSession) => {
      const w = weekOfId.get(s.week)!;
      s.date = d;
      s.carried = compareLocal(d, w.end) > 0;
      s.advanced = compareLocal(d, w.start) < 0;
      u += s.minutes;
    };
    for (;;) {
      // On remplit la journée dans l'ordre du plan ; si la séance suivante ne rentre pas dans le
      // temps restant, on prend la 1re qui rentre sans enfreindre l'ordre (voir canJump).
      let i = 0;
      while (i < queue.length && u !== Infinity) {
        const s = queue[i]!;
        if ((u === 0 || u + s.minutes <= cap) && canJump(queue, i)) {
          place(s);
          queue.splice(i, 1);
          i = 0;
        } else {
          i++;
        }
      }
      // File vide et temps restant : on avance la semaine suivante (7 jours au plus).
      if (
        queue.length === 0 &&
        u !== Infinity &&
        u < cap &&
        next < weeks.length &&
        daysBetween(d, weeks[next]!.start) <= MAX_ADVANCE_DAYS
      ) {
        enqueue();
        continue;
      }
      break;
    }
    // Fin de créneau : un bloc de 5 (S1–S3) ou 10 (S4+) de la prochaine séance, s'il tient.
    if (u !== Infinity && u > 0) {
      for (let j = 0; j < queue.length && u < cap; j++) {
        if (!canJump(queue, j)) continue;
        const s = queue[j]!;
        const b = takeBlock(s, cap - u, settings, passageOf);
        if (!b) continue;
        place(b);
        sessions.splice(sessions.indexOf(s), 0, b);
        j = -1; // un autre bloc peut encore tenir
      }
    }
    used.set(d, u);
  }
}

// ---------------------------------------------------------------------------
// Plan complet
// ---------------------------------------------------------------------------

export function buildPlan(ctx: PlanContext): PlanResult {
  const { state, settings, today } = ctx;
  const weeks = weeksFor(state.scenario);
  const weekIds = new Set(weeks.map((w) => w.id));
  // Éléments ajoutés par la règle 70/50 : en tête de leur semaine.
  let items = [...(state.extraItems ?? []).filter((i) => weekIds.has(i.week)), ...itemsFor(state.scenario)];
  // Mock 3 arbitre (mock 2 sur une frontière) : avancé du 16 au mardi 5 janv. (décision du 30/11).
  if (state.arbiterMock3 && weekIds.has('S7-B')) {
    items = items.filter((i) => i.id !== 'S8-B-MOCK3');
    const idx = items.findIndex((i) => i.week === 'S7-B');
    items.splice(Math.max(0, idx), 0, {
      id: 'S7-B-MOCK3-ARBITRE',
      week: 'S7-B',
      kind: 'mock',
      label: 'Examen blanc n° 3 (arbitre)',
      minutes: 150,
      date: '2027-01-05',
      protected: true,
      timed: 'strict',
      note: 'Le mock 2 est tombé sur une frontière : ce mock décide, avec les seuils du mock 2.',
    });
  }
  // S7-B (S8 dans le plan du 13 févr.) : la section la plus faible d'abord.
  if (ctx.weakestSection) {
    const isReviews = (i: PlanItem) => (i.week === 'S7-B' || i.week === 'S8') && i.kind === 'range';
    const weak = SECTION_TYPES[ctx.weakestSection];
    const s7 = items.filter(isReviews);
    const sorted = [...s7].sort((a, b) => Number(!weak.includes(a.type!)) - Number(!weak.includes(b.type!)));
    let k = 0;
    items = items.map((i) => (isReviews(i) ? sorted[k++]! : i));
  }
  const resolved = resolveItems(items, ctx.catalog, ctx.weakestSection, { weakFamilies: ctx.weakFamilies, weakestType: ctx.weakestType });

  const cut = new Set(state.cutRefs);
  const reserve = new Set(state.reserveRefs ?? []);
  const doneBeforeRebase = new Set<string>();
  for (const [id, d] of ctx.done) if (compareLocal(d, state.rebaseOn) < 0) doneBeforeRebase.add(id);
  const excluded = new Set([...cut, ...reserve, ...doneBeforeRebase]);

  const sessions = buildSessions(resolved, ctx, excluded, ctx.catalog);
  const start = compareLocal(state.rebaseOn, PLAN_START) > 0 ? state.rebaseOn : PLAN_START;
  const passageOf = new Map<string, string>();
  for (const q of ctx.catalog ?? []) for (const r of q.refs) if (r.passage) passageOf.set(r.ref, r.passage);
  // Cours et séances sans questions listées, faits avant la reconstruction : gardés à leur date, sans reprendre
  // de temps dans le nouveau calendrier (comme les questions déjà faites, retirées par `excluded`).
  const settled = new Set<PlannedSession>();
  for (const s of sessions) {
    const d = s.refs || s.fixedDate ? undefined : (state.doneItems[s.id] ?? state.doneItems[s.itemId]);
    if (!d || compareLocal(d, state.rebaseOn) >= 0) continue;
    s.date = d;
    settled.add(s);
  }
  scheduleSessions(sessions, weeks, start, settings, passageOf, ctx.reviewDays, settled);

  const doneDate = (s: PlannedSession): LocalDate | null => {
    if (s.refs) {
      if (s.refs.length === 0) return null;
      let last: LocalDate | null = null;
      for (const r of s.refs) {
        const d = ctx.done.get(canonical(r));
        if (!d) return null;
        if (!last || compareLocal(d, last) > 0) last = d;
      }
      return last;
    }
    return state.doneItems[s.id] ?? state.doneItems[s.itemId] ?? null;
  };
  const isDone = (s: PlannedSession) => doneDate(s) !== null;

  const late = sessions.filter(
    (s) => s.date !== null && !s.fixedDate && compareLocal(s.date, today) < 0 && !isDone(s),
  );
  const lateIds = new Set(late.map((s) => s.id));

  const weekStatus: WeekStatus[] = weeks.map((w) => {
    const ws = sessions.filter((s) => s.week === w.id);
    let capacityMin = 0;
    for (let d = w.start; compareLocal(d, w.end) <= 0; d = addDays(d, 1)) capacityMin += planCapacity(d, settings, ctx.reviewDays);
    const itemStatus: ItemStatus[] = resolved
      .filter((r) => r.item.week === w.id)
      .map(({ item, all }) => {
        const its = ws.filter((s) => s.itemId === item.id);
        const isLate = its.some((s) => lateIds.has(s.id));
        let st: ItemStatus['state'];
        let total: number;
        let doneN: number;
        let cutN: number;
        let reserveN = 0;
        if (all) {
          // Élément de questions : l'état se lit sur les questions (une séance faite avant une
          // replanification disparaît du calendrier, ses questions restent comptées).
          total = all.length;
          doneN = all.filter((r) => ctx.done.has(canonical(r))).length;
          cutN = all.filter((r) => cut.has(canonical(r)) && !ctx.done.has(canonical(r))).length;
          reserveN = all.filter((r) => reserve.has(canonical(r)) && !cut.has(canonical(r)) && !ctx.done.has(canonical(r))).length;
          const rest = total - doneN - cutN - reserveN;
          if (total > 0 && rest <= 0) st = doneN > 0 ? 'faite' : reserveN > 0 ? 'en réserve' : 'coupée';
          else if (isLate) st = 'en retard';
          else if (doneN > 0) st = 'en cours';
          else st = 'à venir';
        } else {
          total = item.filter?.count ?? 0;
          doneN = its.filter(isDone).length;
          cutN = state.cutItems.includes(item.id) ? total : 0;
          const remaining = its.filter((s) => !isDone(s));
          if (cutN > 0) st = 'coupée';
          else if (its.length > 0 && remaining.length === 0) st = 'faite';
          else if (item.remind === 'until-done') st = 'à venir';
          else if (item.date && compareLocal(item.date, today) < 0) st = 'manquée';
          else if (isLate) st = 'en retard';
          else if (doneN > 0) st = 'en cours';
          else st = 'à venir';
        }
        const blocked: string[] = [];
        if (item.kind === 'range' && item.book && item.from && item.to) {
          for (let n = item.from; n <= item.to; n++) if (isBlocked(refId(item.book, n))) blocked.push(refId(item.book, n));
        }
        return { item, refs: all, total, done: doneN, cut: cutN, reserve: reserveN, blocked, state: st, sessions: its };
      });
    // Réalisé : questions faites (2 × cible : résolution + revue) + éléments sans question faits.
    let doneSec = 0;
    for (const st of itemStatus) {
      if (st.refs) {
        for (const r of st.refs) if (ctx.done.has(canonical(r))) doneSec += 2 * settings.targetSec[typeOfRef(r) ?? 'PS'];
      } else {
        doneSec += st.sessions.filter(isDone).reduce((s, x) => s + x.minutes * 60, 0);
      }
    }
    return {
      week: w,
      capacityMin,
      plannedMin: ws.reduce((s, x) => s + x.minutes, 0),
      doneMin: Math.round(doneSec / 60),
      items: itemStatus,
    };
  });

  return {
    scenario: state.scenario,
    weeks: weekStatus,
    sessions,
    overflow: sessions.filter((s) => s.date === null),
    late,
    isDone,
    doneDate,
  };
}

// ---------------------------------------------------------------------------
// Ordre de coupe
// ---------------------------------------------------------------------------

export const CUT_TIERS: Record<number, string> = {
  1: 'Easy des Reviews (hors notions faibles)',
  2: 'QR Easy pairs de l’OG',
  3: 'Medium des Reviews de la section la plus forte',
  3.5: 'Hard des Reviews de la section la plus forte',
  4: 'Hard OG pairs de la section la plus forte (on garde les impairs)',
};

/** Rang de coupe d'une question, ou null si elle n'est jamais coupée. */
export function cutTierOf(ref: string, ctx: Pick<PlanContext, 'strongestSection' | 'weakFamilies' | 'catalog'>, family?: string): number | null {
  const { book, n } = parseRef(ref);
  const range = rangeOf(book, n);
  if (!range) return null;
  const section = TYPES[range.type].section;
  // Jamais coupés : Data Insights et Critical Reasoning (et, ailleurs, mocks, analyses, révisions).
  if (section === 'DI' || range.type === 'CR') return null;
  const review = book === 'qr' || book === 'vr';
  if (review && range.diff === 'E' && !(family && ctx.weakFamilies?.has(family))) return 1;
  if (book === 'og' && range.type === 'PS' && range.diff === 'E' && n % 2 === 0) return 2;
  const strong = ctx.strongestSection ?? null;
  if (strong && section === strong) {
    if (review && range.diff === 'M') return 3;
    if (review && range.diff === 'H') return 3.5;
    // Décision du 30/11 : on garde les impairs, on coupe les pairs.
    if (book === 'og' && range.diff === 'H' && n % 2 === 0) return 4;
  }
  return null;
}

export interface CutGroup {
  tier: number;
  label: string;
  refs: string[];
  items: string[];
  minutes: number;
}

export interface CutProposal {
  /** Séances en retard prises en compte (0 si une seule : elle est rattrapée). */
  lateCount: number;
  lateMinutes: number;
  /** Séances qui ne tiennent plus avant la fin du plan. */
  overflowCount: number;
  overflowMinutes: number;
  needMinutes: number;
  freedMinutes: number;
  groups: CutGroup[];
  /** Rangs impossibles à appliquer aujourd'hui, avec la raison. */
  unavailable: Array<{ tier: number; label: string; reason: string }>;
  /** Le reste du retard sera absorbé en décalant (si la coupe ne suffit pas). */
  shortfallMinutes: number;
}

/**
 * Propose quoi couper, selon l'ordre de coupe, quand il y a plus d'une séance de retard ou quand
 * le plan déborde après la dernière date (décision du 30/11). Ne touche jamais aux éléments protégés.
 * Un débordement déjà refusé n'est reproposé que s'il augmente.
 */
export function proposeCuts(plan: PlanResult, ctx: PlanContext): CutProposal | null {
  const lateTrigger = plan.late.length > 1;
  const overflowMinutes = plan.overflow.reduce((s, x) => s + x.minutes, 0);
  const overflowTrigger = overflowMinutes > (ctx.state.overflowAck ?? 0);
  if (!lateTrigger && !overflowTrigger) return null;
  const lateMinutes = lateTrigger ? plan.late.reduce((s, x) => s + x.minutes, 0) : 0;
  const needMinutes = lateMinutes + overflowMinutes;
  const familyOf = new Map<string, string>();
  for (const q of ctx.catalog ?? []) for (const r of q.refs) familyOf.set(r.ref, r.family);

  type Cand = { tier: number; ref?: string; item?: string; minutes: number; order: number };
  const cands: Cand[] = [];
  const pending = plan.sessions.filter((s) => !plan.isDone(s) && !s.protected);
  pending.forEach((s, order) => {
    if (s.refs) {
      for (const r of s.refs) {
        if (ctx.done.has(canonical(r))) continue;
        const tier = cutTierOf(r, ctx, familyOf.get(r));
        if (tier === null) continue;
        const t = ctx.settings.targetSec[typeOfRef(r) ?? 'PS'];
        cands.push({ tier, ref: r, minutes: (2 * t) / 60, order });
      }
    } else if (s.kind === 'filter') {
      const item = itemsFor(ctx.state.scenario).find((i) => i.id === s.itemId);
      if (item?.cutTier) cands.push({ tier: item.cutTier, item: s.id, minutes: s.minutes, order });
    }
  });
  // Ordre de coupe, puis de la fin du plan vers aujourd'hui.
  cands.sort((a, b) => a.tier - b.tier || b.order - a.order);

  const groups = new Map<number, CutGroup>();
  let freed = 0;
  for (const c of cands) {
    if (freed >= needMinutes) break;
    const g = groups.get(c.tier) ?? { tier: c.tier, label: CUT_TIERS[c.tier]!, refs: [], items: [], minutes: 0 };
    if (c.ref) g.refs.push(c.ref);
    if (c.item) g.items.push(c.item);
    g.minutes += c.minutes;
    freed += c.minutes;
    groups.set(c.tier, g);
  }
  for (const g of groups.values()) {
    g.minutes = Math.round(g.minutes);
    g.refs.sort((a, b) => parseRef(a).book.localeCompare(parseRef(b).book) || parseRef(a).n - parseRef(b).n);
  }

  const unavailable: CutProposal['unavailable'] = [];
  if (!ctx.strongestSection) {
    for (const t of [3, 3.5, 4]) {
      unavailable.push({ tier: t, label: CUT_TIERS[t]!, reason: 'section la plus forte inconnue avant le mock 1' });
    }
  }
  const freedMinutes = Math.round(freed);
  return {
    lateCount: lateTrigger ? plan.late.length : 0,
    lateMinutes,
    overflowCount: plan.overflow.length,
    overflowMinutes,
    needMinutes,
    freedMinutes,
    groups: [...groups.values()].sort((a, b) => a.tier - b.tier),
    unavailable,
    shortfallMinutes: Math.max(0, needMinutes - freedMinutes),
  };
}

/** Accepter : couper la proposition et replanifier à partir d'aujourd'hui. */
export function acceptCuts(state: PlanState, p: CutProposal, today: LocalDate, now: Date = new Date()): PlanState {
  const refs = p.groups.flatMap((g) => g.refs).map(canonical);
  const items = p.groups.flatMap((g) => g.items).map((id) => id.split('#')[0]!);
  return {
    ...state,
    cutRefs: [...new Set([...state.cutRefs, ...refs])],
    cutItems: [...new Set([...state.cutItems, ...items])],
    rebaseOn: today,
    log: [
      ...state.log,
      { at: now.toISOString(), on: today, action: 'cut', detail: `${refs.length} question(s) et ${items.length} élément(s) coupés ; plan replanifié` },
    ],
    updatedAt: now.toISOString(),
  };
}

/** Refuser : rien n'est coupé ; un retard est rattrapé en décalant la suite du plan. */
export function refuseCuts(state: PlanState, today: LocalDate, now: Date = new Date(), rebase = true): PlanState {
  return {
    ...state,
    rebaseOn: rebase ? today : state.rebaseOn,
    log: [...state.log, { at: now.toISOString(), on: today, action: 'refuse', detail: 'Coupe refusée ; plan décalé' }],
    updatedAt: now.toISOString(),
  };
}

/** Changement de scénario (toujours validé par l'utilisateur) : S7–S11 reconstruits sans les questions faites. */
export function switchScenario(state: PlanState, scenario: Scenario, today: LocalDate, now: Date = new Date()): PlanState {
  return {
    ...state,
    scenario,
    rebaseOn: today,
    log: [...state.log, { at: now.toISOString(), on: today, action: 'scenario', detail: `Scénario ${state.scenario} → ${scenario}` }],
    updatedAt: now.toISOString(),
  };
}

export function markItemDone(state: PlanState, id: string, today: LocalDate, done: boolean, now: Date = new Date()): PlanState {
  const doneItems = { ...state.doneItems };
  if (done) doneItems[id] = today;
  else delete doneItems[id];
  return {
    ...state,
    doneItems,
    log: [...state.log, { at: now.toISOString(), on: today, action: done ? 'done' : 'undone', detail: id }],
    updatedAt: now.toISOString(),
  };
}

/**
 * Applique la décision (accepter ou refuser la proposition), puis note le débordement qui reste :
 * il est signalé dans le Plan mais n'est plus reproposé tant qu'il n'augmente pas.
 */
export function decideCuts(ctx: PlanContext, p: CutProposal, accept: boolean, now: Date = new Date()): PlanState {
  const next = accept
    ? acceptCuts(ctx.state, p, ctx.today, now)
    : refuseCuts(ctx.state, ctx.today, now, p.lateCount > 1);
  const after = buildPlan({ ...ctx, state: next });
  return { ...next, overflowAck: after.overflow.reduce((s, x) => s + x.minutes, 0) };
}

// ---------------------------------------------------------------------------
// Règle 70/50 appliquée au plan (toujours après validation par l'utilisateur)
// ---------------------------------------------------------------------------

/** Semaine qui contient `d` (ou la dernière semaine du scénario si le plan est terminé). */
export function weekOf(d: LocalDate, scenario: Scenario): WeekDef {
  const ws = weeksFor(scenario);
  return ws.find((w) => compareLocal(d, w.start) >= 0 && compareLocal(d, w.end) <= 0) ?? ws[ws.length - 1]!;
}

/** ≥ 70 % sur 2 séances : le reste des plages de ce type et de ce niveau part en réserve. */
export function applyLevelUp(ctx: PlanContext, plan: PlanResult, type: QType, diff: Diff, now: Date = new Date()): PlanState {
  const rest: string[] = [];
  for (const w of plan.weeks) {
    for (const it of w.items) {
      for (const r of it.refs ?? []) {
        const c = canonical(r);
        const range = rangeOf(parseRef(r).book, parseRef(r).n);
        if (range?.type !== type || range.diff !== diff) continue;
        if (ctx.done.has(c) || ctx.state.cutRefs.includes(c)) continue;
        rest.push(c);
      }
    }
  }
  const state = ctx.state;
  return {
    ...state,
    reserveRefs: [...new Set([...(state.reserveRefs ?? []), ...rest])],
    rebaseOn: ctx.today,
    log: [...state.log, { at: now.toISOString(), on: ctx.today, action: 'level-up', detail: `${type} ${diff} : ${rest.length} question(s) en réserve` }],
    updatedAt: now.toISOString(),
  };
}

/**
 * < 50 % : retour au cours puis 10 questions du niveau inférieur sur la notion, insérés en tête
 * de la semaine en cours. Les 10 questions (non faites, hors coupe et réserve) sont choisies maintenant.
 */
export function applyBackToCourse(
  ctx: PlanContext,
  type: QType,
  diff: Diff,
  family: string | undefined,
  course: string,
  now: Date = new Date(),
): PlanState {
  const lower: Diff = diff === 'H' ? 'M' : 'E';
  const blocked = new Set([...ctx.state.cutRefs, ...(ctx.state.reserveRefs ?? [])]);
  const picked: string[] = [];
  const passageOf = new Map<string, string>();
  for (const q of ctx.catalog ?? []) for (const r of q.refs) if (r.passage) passageOf.set(r.ref, r.passage);
  for (const q of ctx.catalog ?? []) {
    if (picked.length >= 10) break;
    if (q.type !== type || q.diff !== lower) continue;
    const r = q.refs[0]!;
    if (family && r.family !== family) continue;
    if (ctx.done.has(q.id) || blocked.has(q.id) || q.id in BLOCKED) continue;
    picked.push(r.ref);
  }
  // RC : on complète les passages entamés plutôt que de les couper.
  if (type === 'RC') {
    const ps = new Set(picked.map((r) => passageOf.get(r)).filter(Boolean));
    for (const q of ctx.catalog ?? []) {
      const r = q.refs[0]!;
      if (r.passage && ps.has(r.passage) && !picked.includes(r.ref) && !ctx.done.has(q.id)) picked.push(r.ref);
    }
    picked.sort((a, b) => parseRef(a).n - parseRef(b).n);
  }
  const week = weekOf(ctx.today, ctx.state.scenario).id;
  const stamp = `${ctx.today}-${type}-${diff}`;
  const label = family ? ` — ${family}` : '';
  const extra: PlanItem[] = [
    { id: `R-${stamp}-COURS`, week, kind: 'course', label: `Retour au cours : ${course}${label}`, minutes: 30, protected: false, timed: 'none' },
  ];
  if (picked.length) {
    extra.push({
      id: `R-${stamp}-${picked.length}Q`,
      week,
      kind: 'filter',
      label: `${picked.length} questions ${DIFF_LABEL[lower]} ${type}${label}`,
      type,
      refs: picked,
      protected: false,
      timed: 'none',
    });
  }
  const state = ctx.state;
  return {
    ...state,
    extraItems: [...extra, ...(state.extraItems ?? []).filter((i) => !extra.some((e) => e.id === i.id))],
    rebaseOn: ctx.today,
    log: [...state.log, { at: now.toISOString(), on: ctx.today, action: 'back-to-course', detail: `${type} ${diff} : cours + ${picked.length} question(s) ${lower}` }],
    updatedAt: now.toISOString(),
  };
}

const DIFF_LABEL: Record<Diff, string> = { E: 'Easy', M: 'Medium', H: 'Hard' };

/**
 * Validation d'une décision de mock (jamais automatique) : change le scénario si la proposition
 * en porte un, verrouille B (mock 1 < 585) ou programme le mock 3 arbitre au 5 janv.
 */
export function applyDecision(
  state: PlanState,
  p: { kind: string; scenario?: Scenario },
  today: LocalDate,
  now: Date = new Date(),
): PlanState {
  let next: PlanState = { ...state };
  if (p.kind === 'arbiter-mock3') next = { ...next, arbiterMock3: true };
  if (p.kind === 'B-locked') next = { ...next, scenarioLocked: true };
  if (p.scenario && p.scenario !== state.scenario) next = switchScenario(next, p.scenario, today, now);
  return { ...next, updatedAt: now.toISOString() };
}
