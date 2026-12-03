// Moteur de recommandation (V2.3). Module pur (sans DOM), testé dans tests/weakness.test.ts.
// Paramètres de CLAUDE.md et décisions du 4/12 (tous réglables, affichés dans Réglages) :
//  - faiblesse = taux d'erreur pondéré, demi-vie 14 jours ; « juste au hasard » 0,75 ; « juste mais lent »
//    0,5 ; au-delà de 1,4 × la cible : +0,25 (plafond 1) ;
//  - unité : la notion d'index dès 5 tentatives, sinon la famille ; aucune conclusion avant 5 tentatives ;
//  - faible si le taux ≥ 40 % OU ≥ 10 points au-dessus de ma moyenne au même niveau de difficulté ;
//  - renfort : au plus 30 % de la séance du jour, sur le temps libre (jamais sur le plan) ; d'abord les
//    questions officielles non faites de la notion au niveau courant, puis les Reviews, puis les générateurs.
//  - questions douteuses exclues ; calcul mental (entraîneur) à part.

import { BOOK_TYPES, DIFFS, TYPES, type Diff, type QType } from './books.ts';
import { daysBetween, type LocalDate } from './dates.ts';
import { familyLabel, VARIANT_MODULES } from './learning.ts';
import { canonical, isBlocked, type CatalogQ } from './schedule.ts';
import type { Attempt } from './session.ts';
import type { DrillModule } from '../gen/drill.ts';

export interface RecoSettings {
  halfLifeDays: number;
  guessWeight: number;
  slowWeight: number;
  slowFactor: number;
  slowPenalty: number;
  minAttempts: number;
  /** Taux d'erreur pondéré à partir duquel une notion est faible. */
  threshold: number;
  /** Écart (en points de taux) au-dessus de ma moyenne au même niveau qui suffit aussi. */
  aboveAverage: number;
  /** Part maximale de la séance du jour pour le renfort. */
  renfortShare: number;
  /** En dessous, pas de renfort (trop court pour être utile). */
  minRenfortMinutes: number;
}

export const DEFAULT_RECO: RecoSettings = {
  halfLifeDays: 14,
  guessWeight: 0.75,
  slowWeight: 0.5,
  slowFactor: 1.4,
  slowPenalty: 0.25,
  minAttempts: 5,
  threshold: 0.4,
  aboveAverage: 0.1,
  renfortShare: 0.3,
  minRenfortMinutes: 5,
};

/** Valeur d'erreur d'une tentative (0 à 1). */
export function errorValue(a: Pick<Attempt, 'correct' | 'guessed' | 'seconds' | 'targetSec'>, s: RecoSettings): number {
  let e = !a.correct ? 1 : a.guessed ? s.guessWeight : a.seconds > a.targetSec ? s.slowWeight : 0;
  if (a.seconds > s.slowFactor * a.targetSec) e += s.slowPenalty;
  return Math.min(1, e);
}

/** Poids d'une tentative selon son âge (demi-vie). */
export const ageWeight = (date: LocalDate, today: LocalDate, s: RecoSettings) => Math.pow(0.5, Math.max(0, daysBetween(date, today)) / s.halfLifeDays);

export interface NotionInfo {
  notion: string;
  family: string;
}

export interface Unit {
  /** « notion:<famille>|<notion> », « family:<famille> » ou « gen:<type> ». */
  key: string;
  level: 'notion' | 'family' | 'generated';
  label: string;
  family: string;
  notion: string | null;
  types: QType[];
  n: number;
  rate: number;
  /** Ma moyenne pondérée aux mêmes niveaux de difficulté (même répartition). */
  baseline: number;
  guesses: number;
  slow: number;
  /** Niveau courant : difficulté de la tentative la plus récente. */
  currentDiff: Diff;
  weak: boolean;
  /** « seuil » (≥ 40 %), « écart » (≥ 10 points au-dessus de la moyenne), ou les deux. */
  reasons: Array<'threshold' | 'above'>;
  /** Tentatives les plus récentes (pour l'explication). */
  lastDate: LocalDate;
}

export interface Weakness {
  units: Unit[];
  weak: Unit[];
  /** Notions ou familles qui ont des erreurs mais moins de 5 tentatives (« données insuffisantes »). */
  insufficient: Array<{ label: string; n: number }>;
  baseline: Record<Diff, number | null>;
}

type Item = { a: Attempt; w: number; e: number; info: NotionInfo | null };

export function weakness(attempts: Attempt[], excluded: Set<string>, infoOf: (ref: string) => NotionInfo | undefined, today: LocalDate, s: RecoSettings): Weakness {
  const items: Item[] = attempts
    .filter((a) => !excluded.has(a.id) && daysBetween(a.localDate, today) >= 0)
    .map((a) => ({ a, w: ageWeight(a.localDate, today, s), e: errorValue(a, s), info: a.source === 'generated' || a.ref.startsWith('gen:') ? null : (infoOf(a.ref) ?? null) }));
  // Moyenne pondérée par difficulté (toutes mes tentatives).
  const baseline = {} as Record<Diff, number | null>;
  for (const d of Object.keys(DIFFS) as Diff[]) {
    const l = items.filter((x) => x.a.diff === d);
    const sw = l.reduce((t, x) => t + x.w, 0);
    baseline[d] = sw ? l.reduce((t, x) => t + x.w * x.e, 0) / sw : null;
  }
  const unitOf = (key: string, level: Unit['level'], label: string, family: string, notion: string | null, list: Item[]): Unit => {
    const sw = list.reduce((t, x) => t + x.w, 0);
    const rate = list.reduce((t, x) => t + x.w * x.e, 0) / sw;
    const base = list.reduce((t, x) => t + x.w * (baseline[x.a.diff] ?? 0), 0) / sw;
    const last = [...list].sort((x, y) => y.a.at.localeCompare(x.a.at))[0]!.a;
    const reasons: Unit['reasons'] = [];
    if (rate >= s.threshold) reasons.push('threshold');
    if (rate - base >= s.aboveAverage) reasons.push('above');
    return {
      key,
      level,
      label,
      family,
      notion,
      types: [...new Set(list.map((x) => x.a.type))],
      n: list.length,
      rate,
      baseline: base,
      guesses: list.filter((x) => x.a.correct && x.a.guessed).length,
      slow: list.filter((x) => x.a.seconds > x.a.targetSec).length,
      currentDiff: last.diff,
      weak: reasons.length > 0,
      reasons,
      lastDate: last.localDate,
    };
  };
  const units: Unit[] = [];
  const insufficient: Weakness['insufficient'] = [];
  // Questions générées : une unité par générateur.
  const gen = new Map<QType, Item[]>();
  for (const x of items) if (!x.info) gen.set(x.a.type, [...(gen.get(x.a.type) ?? []), x]);
  for (const [t, l] of gen) {
    if (l.length >= s.minAttempts) units.push(unitOf(`gen:${t}`, 'generated', `${TYPES[t].label} (généré)`, t, null, l));
    else if (l.some((x) => x.e > 0)) insufficient.push({ label: `${TYPES[t].label} (généré)`, n: l.length });
  }
  // Questions officielles : notion d'index dès 5 tentatives, sinon la famille (avec le reste).
  const byNotion = new Map<string, Item[]>();
  for (const x of items) if (x.info) byNotion.set(`${x.info.family}|${x.info.notion}`, [...(byNotion.get(`${x.info.family}|${x.info.notion}`) ?? []), x]);
  const leftovers = new Map<string, Item[]>();
  for (const [k, l] of byNotion) {
    const { family, notion } = l[0]!.info!;
    if (l.length >= s.minAttempts) units.push(unitOf(`notion:${k}`, 'notion', `${notion} (${familyLabel(family)})`, family, notion, l));
    else leftovers.set(family, [...(leftovers.get(family) ?? []), ...l]);
  }
  for (const [family, l] of leftovers) {
    if (l.length >= s.minAttempts) units.push(unitOf(`family:${family}`, 'family', familyLabel(family), family, null, l));
    else if (l.some((x) => x.e > 0)) insufficient.push({ label: familyLabel(family), n: l.length });
  }
  units.sort((x, y) => y.rate - x.rate || y.rate - y.baseline - (x.rate - x.baseline) || y.n - x.n || x.key.localeCompare(y.key));
  return { units, weak: units.filter((u) => u.weak), insufficient, baseline };
}

/** Familles faibles (officielles) : pour S3 « pairs sur notions faibles » et la coupe n° 1. */
export const weakFamiliesOf = (w: Weakness): Set<string> => new Set(w.weak.filter((u) => u.level !== 'generated').map((u) => u.family));

/** Type officiel le plus faible (au moins 5 tentatives) : pour S7-A « 20 Hard du type le plus faible ». */
export function weakestType(attempts: Attempt[], excluded: Set<string>, today: LocalDate, s: RecoSettings): { type: QType; rate: number; n: number } | null {
  let best: { type: QType; rate: number; n: number } | null = null;
  for (const t of BOOK_TYPES) {
    const l = attempts.filter((a) => a.type === t && a.source !== 'generated' && !a.ref.startsWith('gen:') && !excluded.has(a.id));
    if (l.length < s.minAttempts) continue;
    let sw = 0;
    let se = 0;
    for (const a of l) {
      const w = ageWeight(a.localDate, today, s);
      sw += w;
      se += w * errorValue(a, s);
    }
    const rate = se / sw;
    if (!best || rate > best.rate) best = { type: t, rate, n: l.length };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Renfort
// ---------------------------------------------------------------------------

export interface Renfort {
  unit: Unit;
  minutes: number;
  /** Questions officielles (livre puis Reviews), ou séance générée, ou modules de l'entraîneur. */
  refs: string[];
  source: 'official' | 'reviews' | 'mixed' | 'generator' | 'drill';
  gen?: { type: QType; count: number };
  drillModules?: DrillModule[];
  why: string[];
}

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** Minutes de renfort : au plus 30 % de la séance du jour, sur le temps libre ; 0 si trop court. */
export function renfortMinutes(sessionMinutes: number, freeMinutes: number, s: RecoSettings): number {
  const m = Math.floor(Math.min(sessionMinutes * s.renfortShare, freeMinutes));
  return m >= s.minRenfortMinutes ? m : 0;
}

export function planRenfort(
  w: Weakness,
  ctx: {
    catalog: CatalogQ[];
    infoOf: (ref: string) => NotionInfo | undefined;
    done: Set<string>;
    /** Questions déjà prévues aujourd'hui (séance du plan) : jamais reprises. */
    planned: Set<string>;
    targetSec: (t: QType) => number;
  },
  minutes: number,
  sessionMinutes: number,
  s: RecoSettings,
): Renfort | null {
  const unit = w.weak[0];
  if (!unit || minutes <= 0) return null;
  const why = [
    `${unit.label} : ${pct(unit.rate)} d’erreurs pondérées sur ${unit.n} tentatives (demi-vie ${s.halfLifeDays} j${unit.guesses ? `, ${unit.guesses} au hasard` : ''}${unit.slow ? `, ${unit.slow} lente${unit.slow > 1 ? 's' : ''}` : ''}).`,
    unit.reasons.includes('threshold') && unit.reasons.includes('above')
      ? `Au-dessus du seuil de ${pct(s.threshold)} et de ${Math.round((unit.rate - unit.baseline) * 100)} points au-dessus de ta moyenne au même niveau (${pct(unit.baseline)}).`
      : unit.reasons.includes('threshold')
        ? `Au-dessus du seuil de ${pct(s.threshold)}.`
        : `${Math.round((unit.rate - unit.baseline) * 100)} points au-dessus de ta moyenne au même niveau (${pct(unit.baseline)}), seuil ${Math.round(s.aboveAverage * 100)} points.`,
    `Renfort de ${minutes} min = au plus ${pct(s.renfortShare)} de la séance du jour (${sessionMinutes} min), pris sur ton temps libre : le plan n’est pas touché.`,
  ];
  if (unit.level === 'generated') {
    const t = unit.family as QType;
    const per = ctx.targetSec(t);
    const count = Math.max(1, Math.floor((minutes * 60) / per));
    return { unit, minutes, refs: [], source: 'generator', gen: { type: t, count }, why: [...why, `Questions générées ${TYPES[t].label} (au niveau courant).`] };
  }
  const matches = (ref: string) => {
    const i = ctx.infoOf(ref);
    if (!i || i.family !== unit.family) return false;
    return unit.level === 'family' || i.notion === unit.notion;
  };
  const pickFrom = (books: string[]): string[] => {
    const out: string[] = [];
    for (const q of ctx.catalog) {
      if (!unit.types.includes(q.type) || q.diff !== unit.currentDiff) continue;
      if (ctx.done.has(q.id) || ctx.planned.has(q.id)) continue;
      const r = q.refs.find((x) => books.includes(x.book) && matches(x.ref));
      if (!r || isBlocked(r.ref)) continue;
      out.push(r.ref);
    }
    return out;
  };
  const per = Math.max(...unit.types.map((t) => ctx.targetSec(t)));
  const count = Math.max(1, Math.floor((minutes * 60) / per));
  const og = pickFrom(['og']);
  const reviews = pickFrom(['qr', 'vr']);
  const refs = [...og, ...reviews].slice(0, count).filter((r, i, l) => l.findIndex((x) => canonical(x) === canonical(r)) === i);
  if (refs.length) {
    const fromOg = refs.filter((r) => r.startsWith('og:')).length;
    const source: Renfort['source'] = fromOg === refs.length ? 'official' : fromOg === 0 ? 'reviews' : 'mixed';
    return {
      unit,
      minutes,
      refs,
      source,
      why: [...why, `${refs.length} question${refs.length > 1 ? 's' : ''} non faite${refs.length > 1 ? 's' : ''} de cette notion, niveau ${DIFFS[unit.currentDiff]} (${fromOg} OG, ${refs.length - fromOg} Reviews).`],
    };
  }
  const mods = VARIANT_MODULES[unit.family];
  if (mods)
    return { unit, minutes, refs: [], source: 'drill', drillModules: mods, why: [...why, 'Plus de question officielle non faite sur cette notion : entraîneur sur les modules correspondants.'] };
  return null;
}
