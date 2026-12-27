// « Aujourd'hui » : ce qu'il faut faire maintenant, dans l'ordre, avec le pourquoi.
// Priorité (CLAUDE.md) : révisions dues → jalon du jour → séance du plan → renfort sur la notion la plus
// faible (V2.3, sur le temps libre, ≤ 30 % de la séance) → 5–10 min de calcul mental les jours de télétravail.

import { BOOKS, refLabel, TYPES, type QType } from './books.ts';
import { planRenfort, renfortMinutes, type NotionInfo, type Renfort, type RecoSettings, type Weakness } from './weakness.ts';
import { canonical, type CatalogQ } from './schedule.ts';
import { compareLocal, daysBetween, formatFr, isoWeekday, type LocalDate } from './dates.ts';
import { F13_FROM, F13_TEST_DATE, weeksFor, SCENARIO_LABEL, type Scenario, type Timed } from './plan.ts';
import { REVIEW_RESERVE_MIN, planCapacity, parseRef, proposeCuts, type CutProposal, type PlanContext, type PlanResult, type PlannedSession } from './schedule.ts';
import { entryLabel, fitReviews, type DueReview } from './log.ts';

export type TodayKind = 'reviews' | 'milestone' | 'catchup' | 'session' | 'renfort' | 'calc' | 'gen' | 'free' | 'info';

export interface TodayItem {
  key: string;
  kind: TodayKind;
  title: string;
  detail: string;
  minutes: number;
  why: string[];
  /** Lien vers une séance (démarrable en V1.3). */
  session?: PlannedSession;
  /** Révisions : ce qui tient aujourd'hui et ce qui est reporté. */
  reviews?: { fit: DueReview[]; carried: DueReview[]; budget: number };
  /** Renfort (V2.3) sur la notion la plus faible. */
  renfort?: Renfort;
  /** Peut être coché « Fait » à la main (cours, analyse, jalon, relecture). */
  manualDone: boolean;
  done: boolean;
}

export interface TodayView {
  date: LocalDate;
  dateLabel: string;
  /** 'noplan' : mode « Sans plan » (aucun emploi du temps, aucun élément ni jalon du plan). */
  dayKind: 'remote' | 'onsite' | 'weekend' | 'blackout' | 'noplan';
  dayLabel: string;
  availableMinutes: number;
  slots: string[];
  weekId: string | null;
  scenarioLabel: string;
  items: TodayItem[];
  late: PlannedSession[];
  proposal: CutProposal | null;
  /** Avertissements globaux (pack absent, séances hors délai…). */
  notices: string[];
}

const TIMED: Record<Timed, string> = {
  none: 'sans chrono',
  blocks: 'chrono par blocs de 10',
  strict: 'chrono strict',
};

const DAY_LABEL = { remote: 'Télétravail', onsite: 'Sur site', weekend: 'Week-end', blackout: 'Pas de GMAT', noplan: 'Sans plan' } as const;

/** Renfort du mode « Sans plan » : durée fixe (pas de séance du plan dont prendre 30 %). Hypothèse réglable plus tard. */
export const FREE_RENFORT_MIN = 15;

/**
 * Aujourd'hui en mode « Sans plan » (9/12) : révisions dues (toutes, aucun budget du plan), puis renfort et
 * calcul mental (withRecommendations, option free), puis les générateurs. Aucun élément ni jalon du plan,
 * aucun emploi du temps. Pur : testé.
 */
export function buildFreeToday(today: LocalDate, due: DueReview[], hasCatalog: boolean): TodayView {
  const items: TodayItem[] = [];
  const notices: string[] = [];
  if (!hasCatalog) notices.push('Pack privé non importé : seules les questions générées et l’entraîneur sont proposés (onglet Plus pour l’importer).');
  if (due.length > 0) {
    const fitted = fitReviews(due, Infinity);
    const late = due.filter((d) => d.late > 0).length;
    items.push({
      key: 'reviews',
      kind: 'reviews',
      title: `Révisions J+3 / J+10 : ${due.length} due${due.length > 1 ? 's' : ''}`,
      detail: `≈ ${hm(fitted.fitMinutes)}`,
      minutes: fitted.fitMinutes,
      why: [
        'Les révisions J+3 et J+10 passent en premier.',
        'Sans plan : toutes les révisions dues sont proposées, sans budget de temps.',
        `Ordre : de la plus ancienne à la plus récente${late ? ` (${late} en retard)` : ''}. Rien n’est jamais supprimé.`,
      ],
      reviews: { ...fitted, budget: fitted.fitMinutes },
      manualDone: false,
      done: false,
    });
  }
  items.push({
    key: 'gen',
    kind: 'gen',
    title: 'Générateurs',
    detail: 'Entraîneur de calcul (9 modules, niveaux 1 à 5) ou questions Data Insights générées (TA, GI, MSR), sans limite.',
    minutes: 0,
    why: ['Sans plan : entraîne-toi librement ; chaque erreur va au carnet et revient en révision J+3 / J+10.'],
    manualDone: false,
    done: false,
  });
  return {
    date: today,
    dateLabel: formatFr(today),
    dayKind: 'noplan',
    dayLabel: DAY_LABEL.noplan,
    availableMinutes: 0,
    slots: [],
    weekId: null,
    scenarioLabel: '',
    items,
    late: [],
    proposal: null,
    notices,
  };
}

export function hm(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

function refsSummary(refs: string[]): string {
  if (!refs.length) return '';
  const { book } = parseRef(refs[0]!);
  // Références hors livre (questions générées, entraîneur) : libellé de chaque référence, sans plantage.
  if (!BOOKS[book] || refs.some((r) => parseRef(r).book !== book)) return `${refs.slice(0, 6).map(refLabel).join(', ')}${refs.length > 6 ? '…' : ''}`;
  const nums = refs.map((r) => parseRef(r).n);
  const contiguous = nums.every((n, i) => i === 0 || n === nums[i - 1]! + 1);
  const short = BOOKS[book].short;
  if (contiguous) return `${short} ${nums[0]}${nums.length > 1 ? `–${nums.at(-1)}` : ''}`;
  return `${short} ${nums.slice(0, 6).join(', ')}${nums.length > 6 ? '…' : ''}`;
}

function sessionDetail(s: PlannedSession): string {
  const parts: string[] = [];
  if (s.refs) parts.push(`${s.count} question${s.count > 1 ? 's' : ''} · ${refsSummary(s.refs)}`);
  else if (s.gen) parts.push(`${s.gen.count} questions générées · ${s.gen.types.map((t) => TYPES[t].label).join(' / ')}`);
  else if (s.count) parts.push(`${s.count} questions (choisies au démarrage)`);
  if (s.type) parts.push(TYPES[s.type].label);
  parts.push(TIMED[s.timed]);
  return parts.join(' · ');
}

/** Le plan du 13 févr. est proposé tant qu'il n'est pas choisi, jusqu'au jour du test. L'appli ne bascule jamais seule. */
export const offerF13 = (scenario: Scenario, today: LocalDate): boolean =>
  scenario !== 'F13' && compareLocal(today, F13_FROM) >= 0 && compareLocal(today, F13_TEST_DATE) < 0;

export function buildToday(plan: PlanResult, ctx: PlanContext, due: DueReview[] = []): TodayView {
  const { today, settings, state } = ctx;
  const wd = isoWeekday(today) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
  const day = settings.week[wd];
  const blackout = settings.blackout.includes(today);
  const dayKind = blackout ? 'blackout' : day.kind;
  const week = weeksFor(state.scenario).find((w) => compareLocal(today, w.start) >= 0 && compareLocal(today, w.end) <= 0);
  const items: TodayItem[] = [];
  const notices: string[] = [];

  if (!ctx.catalog) notices.push('Pack privé non importé : les filtres par notion ne sont pas résolus (onglet Plus).');

  // 1. Révisions J+3 / J+10 : en premier, jamais coupées. Budget : la journée entière les jours
  //    sur site (lun., mer.), sinon le temps laissé libre par les séances du plan (fin de créneau).
  const capacityToday = blackout ? 0 : planCapacity(today, settings, ctx.reviewDays);
  const plannedToday = plan.sessions.filter((s) => s.date === today && !s.fixedDate).reduce((sum, s) => sum + s.minutes, 0);
  // Jours de télétravail avec des révisions dues : 15 min réservées (le plan en tient compte).
  const reserve = !blackout && day.kind === 'remote' && due.length > 0 ? REVIEW_RESERVE_MIN : 0;
  const reviewBudget = blackout ? 0 : day.reviewsOnly ? day.minutes : reserve + Math.max(0, capacityToday - plannedToday);
  const fitted = fitReviews(due, reviewBudget);
  if (due.length > 0) {
    const late = due.filter((d) => d.late > 0).length;
    const why = [
      'Les révisions J+3 et J+10 passent en premier et ne sont jamais coupées.',
      day.reviewsOnly
        ? `Jour sur site : ${hm(day.minutes)} réservées aux révisions.`
        : reserve
          ? `Télétravail : ${REVIEW_RESERVE_MIN} min réservées aux révisions${reviewBudget > reserve ? `, plus ${hm(reviewBudget - reserve)} laissées libres par le plan` : ''}.`
          : `Temps laissé libre par les séances du plan aujourd’hui : ${hm(reviewBudget)}.`,
      `Ordre : de la plus ancienne à la plus récente${late ? ` (${late} en retard)` : ''}. Rien n’est jamais supprimé.`,
    ];
    if (fitted.carried.length) {
      why.push(
        // entryLabel : une ligne de l'entraîneur n'a pas de référence de livre (« Entraîneur · notion »).
        `Reportées : ${fitted.carried.map((d) => `${entryLabel(d.entry)} (${d.step}, due le ${formatFr(d.due, false)})`).join(' ; ')}.`,
      );
    }
    items.push({
      key: 'reviews',
      kind: 'reviews',
      title: `Révisions J+3 / J+10 : ${due.length} due${due.length > 1 ? 's' : ''}`,
      detail: `${fitted.fit.length} tiennent aujourd’hui (≈ ${hm(fitted.fitMinutes)})${fitted.carried.length ? ` · ${fitted.carried.length} reportée${fitted.carried.length > 1 ? 's' : ''}` : ''}`,
      minutes: fitted.fitMinutes,
      why,
      reviews: { ...fitted, budget: reviewBudget },
      manualDone: false,
      done: false,
    });
  }

  // 2. Jalons du jour (mock, analyse, test, relecture), puis échéances proches.
  const dated = plan.sessions
    .filter((s) => s.fixedDate)
    .sort((a, b) => Number(a.fixedDate !== today) - Number(b.fixedDate !== today));
  for (const s of dated) {
    if (!s.fixedDate) continue;
    const isMilestone = s.kind === 'milestone';
    const d = plan.doneDate(s);
    // Un rappel reste affiché jusqu'à ce qu'il soit coché (et encore le jour où il l'est).
    const pending = d === null || d === today;
    const reminder =
      isMilestone &&
      pending &&
      ((s.remind === 'until-done' && compareLocal(today, s.fixedDate) >= 0) ||
        (s.remind === 'before-deadline' && compareLocal(today, s.fixedDate) <= 0));
    if (isMilestone ? !reminder : s.fixedDate !== today) continue;
    if (s.kind === 'filter' || s.kind === 'generated') continue; // séance à date fixe : traitée avec les séances
    const why: string[] = [];
    if (s.remind === 'until-done') {
      why.push('Rappel affiché chaque jour jusqu’à ce que tu le coches.');
    } else if (isMilestone) {
      const left = daysBetween(today, s.fixedDate);
      why.push(`Plan ${s.week} : à faire au plus tard le ${formatFr(s.fixedDate, false)}.`);
      why.push(left === 0 ? 'Échéance aujourd’hui.' : `Échéance dans ${left} jour${left > 1 ? 's' : ''}.`);
    } else {
      why.push(`Plan ${s.week} : jalon prévu le ${formatFr(s.fixedDate, false)}.`);
    }
    if (s.protected && !isMilestone) why.push('Élément protégé : jamais coupé.');
    const item = itemNote(s);
    if (item) why.push(item);
    items.push({
      key: s.id,
      kind: 'milestone',
      title: s.label,
      detail: s.kind === 'mock' || s.kind === 'test' ? 'Saisie des scores en V1.5' : s.minutes ? hm(s.minutes) : 'À cocher une fois fait',
      minutes: s.minutes,
      why,
      session: s,
      manualDone: s.kind !== 'mock' && s.kind !== 'test',
      done: d !== null,
    });
  }

  // 3. Rattrapage (une seule séance en retard) puis séances du plan du jour.
  const proposal = proposeCuts(plan, ctx);
  if (plan.late.length === 1) {
    const s = plan.late[0]!;
    items.push({
      key: `late-${s.id}`,
      kind: 'catchup',
      title: `Rattrapage : ${s.label}`,
      detail: sessionDetail(s),
      minutes: s.minutes,
      why: [
        `Séance prévue le ${formatFr(s.date!, false)} et pas encore faite.`,
        'Une seule séance de retard : on la rattrape avant la séance du jour, sans couper.',
      ],
      session: s,
      manualDone: !s.refs,
      done: false,
    });
  }
  const capacity = capacityToday;
  for (const s of plan.sessions) {
    if (s.date !== today || s.kind === 'mock' || s.kind === 'test' || s.kind === 'analysis' || s.kind === 'milestone') continue;
    if (s.fixedDate && s.kind === 'review') continue; // déjà listé avec les jalons
    const why = [
      `Plan ${s.week}${week && week.id !== s.week ? ' (reportée)' : ''} : ${s.label}${s.of > 1 ? `, séance ${s.index}/${s.of}` : ''}.`,
      s.gen && day.reviewsOnly
        ? `${DAY_LABEL[dayKind]} : ≈ ${hm(s.minutes)} en plus de tes révisions, pour arriver à 30 questions Data Insights par semaine sans réduire le reste.`
        : `${DAY_LABEL[dayKind]} : ${hm(capacity)} prévues pour le plan aujourd’hui ; cette séance ≈ ${hm(s.minutes)} (20 min de notion + résolution + revue au moins aussi longue).`,
      `Phase : ${TIMED[s.timed]}.`,
    ];
    if (s.carried) why.push('Séance décalée depuis sa semaine d’origine (capacité dépassée ou rattrapage).');
    if (s.gen) why.push('Questions Data Insights générées par le code (TA, GI, MSR : absentes de tes livres) ; jamais coupées.');
    else if (s.protected) why.push(`${s.type ? TYPES[s.type].section === 'DI' ? 'Data Insights' : 'Critical Reasoning' : 'Élément'} : jamais coupé.`);
    const note = itemNote(s);
    if (note) why.push(note);
    items.push({
      key: s.id,
      kind: 'session',
      title: s.label,
      detail: sessionDetail(s),
      minutes: s.minutes,
      why,
      session: s,
      // Séance générée : faite en la jouant (pas de case à cocher).
      manualDone: !s.refs && !s.gen,
      done: plan.isDone(s),
    });
  }

  // Fin de créneau : le temps qui reste sert aux révisions J+3/J+10 ou au calcul mental.
  const planned = plan.sessions
    .filter((s) => s.date === today && !s.fixedDate)
    .reduce((sum, s) => sum + s.minutes, 0);
  // Ce que les révisions prennent au-delà des 15 min réservées sort du temps laissé libre.
  const free = capacity - planned - (day.reviewsOnly ? 0 : Math.max(0, fitted.fitMinutes - reserve));
  if (capacity > 0 && planned > 0 && free >= 10) {
    items.push({
      key: 'free',
      kind: 'free',
      title: `Fin de créneau : ${hm(free)}`,
      detail: due.length ? 'Calcul mental (générateurs, V2)' : 'Révisions J+3 / J+10 (aucune due) ou calcul mental (générateurs, V2)',
      minutes: free,
      why: [`${hm(capacity)} prévues pour le plan aujourd’hui, ${hm(planned)} de séances : il reste ${hm(free)}.`],
      manualDone: false,
      done: false,
    });
  }

  // Message du jour s'il n'y a aucun travail prévu (les rappels de réservation ne comptent pas).
  const hasWork = items.some((i) => i.kind !== 'milestone' || !i.session?.remind);
  if (!hasWork) {
    const msg = blackout
      ? 'Pas de GMAT aujourd’hui (24–25 déc.).'
      : day.reviewsOnly
        ? 'Jour sur site : 45 min maximum, réservées aux révisions J+3 / J+10. Aucune révision due aujourd’hui.'
        : 'Rien de prévu aujourd’hui.';
    items.push({ key: 'info', kind: 'info', title: msg, detail: '', minutes: 0, why: [], manualDone: false, done: false });
  }

  if (plan.overflow.length) {
    const min = plan.overflow.reduce((s, x) => s + x.minutes, 0);
    notices.push(`${plan.overflow.length} séance(s) (${hm(min)}) ne tiennent plus avant la fin du plan : voir l’onglet Plan.`);
  }

  return {
    date: today,
    dateLabel: formatFr(today),
    dayKind,
    dayLabel: DAY_LABEL[dayKind],
    availableMinutes: blackout ? 0 : day.minutes,
    slots: blackout ? [] : day.slots,
    weekId: week?.id ?? null,
    scenarioLabel: SCENARIO_LABEL[state.scenario],
    items,
    late: plan.late,
    proposal,
    notices,
  };
}

/** Calcul mental (V2.3) : 5 à 10 min les jours de télétravail ; fait dès 5 min de calcul ce jour-là. */
export const CALC_MIN = 5;
export const CALC_MAX = 10;

/**
 * Ajoute le renfort et le calcul mental à la vue du jour, pris sur le temps libre (élément « free »), jamais
 * sur la séance du plan. Pur : testé.
 */
export function withRecommendations(
  view: TodayView,
  reco: {
    weakness: Weakness;
    catalog: CatalogQ[] | null;
    infoOf: (ref: string) => NotionInfo | undefined;
    done: Set<string>;
    targetSec: (t: QType) => number;
    settings: RecoSettings;
    /** Renfort déjà fait aujourd'hui (séance « Renfort » terminée). */
    renfortDone: boolean;
    /** Secondes de calcul mental déjà faites aujourd'hui (entraîneur et mode Minute). */
    calcSeconds: number;
  },
): TodayView {
  if (view.dayKind === 'blackout') return view;
  const items = [...view.items];
  const freeIdx = items.findIndex((i) => i.kind === 'free');
  let free = freeIdx >= 0 ? items[freeIdx]!.minutes : 0;
  const sessions = items.filter((i) => i.kind === 'session' && i.session);
  const sessionMinutes = sessions.reduce((t, i) => t + i.minutes, 0);
  const planned = new Set(sessions.flatMap((i) => i.session!.refs ?? []).map(canonical));
  const added: TodayItem[] = [];
  // Sans plan : renfort de durée fixe, même sans pack (questions générées ou entraîneur) ; calcul mental chaque jour.
  const noPlan = view.dayKind === 'noplan';
  const minutes = noPlan ? FREE_RENFORT_MIN : renfortMinutes(sessionMinutes, free, reco.settings);
  const catalog = reco.catalog ?? (noPlan ? [] : null);
  if (minutes > 0 && catalog) {
    const r0 = planRenfort(reco.weakness, { catalog, infoOf: reco.infoOf, done: reco.done, planned, targetSec: reco.targetSec }, minutes, sessionMinutes, reco.settings);
    const r = r0 && noPlan ? { ...r0, why: r0.why.map((w) => (w.startsWith(`Renfort de ${minutes} min`) ? `Renfort de ${minutes} min (sans plan : durée fixe), pris sur ton temps libre.` : w)) } : r0;
    if (r) {
      const detail =
        r.source === 'generator'
          ? `${r.gen!.count} question${r.gen!.count > 1 ? 's' : ''} générée${r.gen!.count > 1 ? 's' : ''} · ${TYPES[r.gen!.type].label}`
          : r.source === 'drill'
            ? `Entraîneur : ${r.drillModules!.join(', ')}`
            : `${r.refs.length} question${r.refs.length > 1 ? 's' : ''} · ${r.refs.slice(0, 6).map((x) => `${BOOKS[parseRef(x).book]?.short ?? ''} ${parseRef(x).n}`).join(', ')}${r.refs.length > 6 ? '…' : ''}`;
      added.push({ key: 'renfort', kind: 'renfort', title: `Renfort : ${r.unit.label}`, detail, minutes, why: r.why, renfort: r, manualDone: false, done: reco.renfortDone });
      free -= minutes;
    }
  }
  if (view.dayKind === 'remote' || noPlan) {
    const m = noPlan ? CALC_MAX : Math.max(CALC_MIN, Math.min(CALC_MAX, free));
    added.push({
      key: 'calc',
      kind: 'calc',
      title: `Calcul mental · ${CALC_MIN} à ${CALC_MAX} min`,
      detail: 'Mode Minute : module de l’entraîneur le plus faible, ou celui de la notion à renforcer.',
      minutes: m,
      why: [
        noPlan
          ? 'Chaque jour : 5 à 10 min de calcul mental entretiennent la vitesse du Quant (sans calculatrice au test).'
          : 'Jour de télétravail : 5 à 10 min de calcul mental entretiennent la vitesse du Quant (sans calculatrice au test).',
        `Coché dès ${CALC_MIN} min de calcul aujourd’hui (${Math.floor(reco.calcSeconds / 60)} min faites) ; compté dans les minutes grappillées, hors heures du plan.`,
      ],
      manualDone: false,
      done: reco.calcSeconds >= CALC_MIN * 60,
    });
    free = Math.max(0, free - m);
  }
  if (!added.length) return view;
  // Insérés avant le temps libre restant (ordre de priorité de CLAUDE.md).
  if (freeIdx >= 0) {
    const f = items[freeIdx]!;
    items.splice(freeIdx, 1, ...added, ...(free > 0 ? [{ ...f, minutes: free, title: `Fin de créneau : ${hm(free)}` }] : []));
  } else {
    // Sans plan : avant les générateurs (révisions → renfort → calcul → générateurs).
    const genIdx = items.findIndex((i) => i.kind === 'gen');
    if (genIdx >= 0) items.splice(genIdx, 0, ...added);
    else items.push(...added);
  }
  return { ...view, items };
}

function itemNote(s: PlannedSession): string | null {
  return s.kind === 'filter' && !s.refs ? 'Contenu choisi au démarrage de la séance, selon tes résultats.' : null;
}
