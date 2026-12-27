// Multi-Source Reasoning calculable (V2.1b). Contenu en anglais.
//
// Un ensemble = 2 ou 3 onglets (Table, Email, Policy) et 3 questions. Hypothèse signalée : les pages
// officielles accessibles (GMAC 2025) ne donnent ni le nombre d'onglets ni le nombre de questions par
// ensemble ; on retient 2–3 onglets et 3 questions (décision du 3/12).
//
// Exactitude : tout part d'un « monde » structuré (lignes, paramètres du courriel et de la règle). Le texte
// des onglets est rédigé depuis ce monde, et chaque réponse est calculée sur le monde, jamais sur le texte.
// Chaque question est validée : options distinctes, une seule option égale à la valeur calculée, affirmations
// mélangées (au moins une vraie et une fausse), au moins 2 questions sur 3 qui exigent un 2e onglet, et une
// correction par courriel (niveaux 4–5) qui change au moins une réponse.
// « Can / Cannot be determined » (niveaux 4–5) : l'inconnue a un domaine fini déclaré dans l'énoncé ; on
// énumère toutes ses valeurs (comme en DS) : déterminé si et seulement si toutes donnent le même résultat.

import { checkMSRSet } from './msr-check.ts';
import { derive, rng, type Rng } from './rng.ts';
import type { MSRFormat, MSRItem, MSRQuestion, MSRStatement, MSRTab, MSRTabId, NamedError } from './types.ts';

/**
 * v2 (27/12) : moins de lignes aux niveaux 4–5, quatre scénarios et neuf familles de questions en plus
 * (comparer, écart de coût, quantité modifiée, condition assouplie, remplaçant…).
 * Les identifiants v1 restent rejouables à l'identique.
 */
export const MSR_VERSION = 2;
export const MSR_SUPPORTED_VERSIONS = [1, 2];
/** Version en cours de génération. */
let modelVersion = MSR_VERSION;
export const MSR_SET_SIZE = 3;

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

const money = (cents: number) =>
  '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (x: number) => x.toLocaleString('en-US');
const tenths = (x: number) => (x / 10).toFixed(1);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Question construite + sa fonction de résolution sous une variante (erreur nommée, ablation). */
interface Built<O> {
  item: MSRItem;
  /** Clé de la réponse sous une variante du monde (valeur, ligne, ou vecteur d'affirmations). */
  solve: (o: O) => string;
  /** Choix multiple : clé de chaque option (comparée à solve(base) par la validation). */
  optionKeys?: string[];
}

interface Opt {
  label: string;
  key: string;
  sort: number;
  err: NamedError | null;
}

function mcItem(kind: string, prompt: string, opts: Opt[], explanation: string): { item: MSRItem; optionKeys: string[] } {
  const sorted = [...opts].sort((a, b) => a.sort - b.sort);
  return {
    item: {
      kind,
      format: 'mc',
      prompt,
      options: sorted.map((o) => o.label),
      answer: sorted.findIndex((o) => o.err === null),
      errors: sorted.map((o) => o.err),
      statements: [],
      explanation,
      sources: [],
    },
    optionKeys: sorted.map((o) => o.key),
  };
}

function stItem(kind: string, format: Exclude<MSRFormat, 'mc'>, prompt: string, statements: MSRStatement[], explanation: string): MSRItem {
  return { kind, format, prompt, options: [], answer: -1, errors: [], statements, explanation, sources: [] };
}

const vec = (b: boolean[]) => b.map((x) => (x ? '1' : '0')).join('');

/** Valeurs distinctes en conservant l'ordre de priorité. */
function pushUnique(list: Array<[number, NamedError]>, v: number, e: NamedError, correct: number): void {
  if (!Number.isFinite(v) || v < 0 || v === correct || list.some((x) => x[0] === v)) return;
  list.push([v, e]);
}

// ---------------------------------------------------------------------------
// Moteur 1 : offres (achats) — contextes économie, santé, éducation, environnement, sciences
// ---------------------------------------------------------------------------

interface OfferSkin {
  key: string;
  context: string;
  vendor: string;
  vendors: string;
  item: string;
  thing: string;
  price: [number, number];
  table: string;
  priceLabel: string;
  minLabel: string;
  daysLabel: string;
  daysName: string;
  ratingLabel: string;
  ratingName: string;
  from: string;
  to: string;
  subject: string;
  policyTitle: string;
  approver: string;
  names: string[];
  need: (q: number, t: number) => string;
}

const OFFER_SKINS: OfferSkin[] = [
  {
    key: 'supplies',
    context: 'Office supplies purchasing',
    vendor: 'supplier',
    vendors: 'suppliers',
    item: 'units',
    thing: 'printer cartridges',
    price: [4, 14],
    table: 'Supplier quotes',
    priceLabel: 'Unit price',
    minLabel: 'Minimum order (units)',
    daysLabel: 'Delivery time (days)',
    daysName: 'delivery time',
    ratingLabel: 'Quality rating (1–5)',
    ratingName: 'quality rating',
    from: 'Dana Reyes, Office Manager',
    to: 'Purchasing team',
    subject: 'Printer cartridge order',
    policyTitle: 'Purchasing policy',
    approver: 'the finance director',
    names: ['Apex Supply', 'Brightline', 'Cobalt Office', 'Dunmore', 'Everton', 'Fairway', 'Granite Co.', 'Harbor Goods', 'Ironwood', 'Juniper'],
    need: (q, t) => `We need ${num(q)} printer cartridges, delivered within ${t} days of placing the order.`,
  },
  {
    key: 'lab',
    context: 'Hospital laboratory outsourcing',
    vendor: 'laboratory',
    vendors: 'laboratories',
    item: 'tests',
    thing: 'blood panel tests',
    price: [18, 60],
    table: 'Laboratory quotes',
    priceLabel: 'Price per test',
    minLabel: 'Minimum batch (tests)',
    daysLabel: 'Turnaround time (days)',
    daysName: 'turnaround time',
    ratingLabel: 'Accreditation score (1–5)',
    ratingName: 'accreditation score',
    from: 'Dr. Amara Singh, Clinical Director',
    to: 'Procurement office',
    subject: 'Outsourced blood panels',
    policyTitle: 'Procurement rules',
    approver: 'the hospital board',
    names: ['Bayside Labs', 'Clearview Labs', 'Lakeshore Labs', 'Meridian', 'Northgate Labs', 'Oakridge', 'Pinecrest', 'Redwood Testing', 'Summit Pathology', 'Westfield Labs'],
    need: (q, t) => `We must send out ${num(q)} blood panel tests, with all results returned within ${t} days.`,
  },
  {
    key: 'coach',
    context: 'School trip transport',
    vendor: 'coach company',
    vendors: 'coach companies',
    item: 'seats',
    thing: 'seats',
    price: [12, 40],
    table: 'Coach company quotes',
    priceLabel: 'Price per seat',
    minLabel: 'Minimum booking (seats)',
    daysLabel: 'Confirmation time (days)',
    daysName: 'confirmation time',
    ratingLabel: 'Safety rating (1–5)',
    ratingName: 'safety rating',
    from: 'Tom Hale, Head of Year 9',
    to: 'School business office',
    subject: 'Museum trip transport',
    policyTitle: 'School travel policy',
    approver: 'the head teacher',
    names: ['Arrow Coaches', 'Bluebird Travel', 'Citylink', 'Daybreak Tours', 'Eastway', 'Firefly Coaches', 'Greenline', 'Highway Express', 'Islander', 'Jetstream'],
    need: (q, t) => `We need ${num(q)} seats for the museum trip, and the booking must be confirmed within ${t} days.`,
  },
  {
    key: 'recycling',
    context: 'Municipal recycling contract',
    vendor: 'contractor',
    vendors: 'contractors',
    item: 'tons',
    thing: 'tons of mixed recyclables',
    price: [30, 95],
    table: 'Contractor quotes',
    priceLabel: 'Price per ton',
    minLabel: 'Minimum load (tons)',
    daysLabel: 'Pickup lead time (days)',
    daysName: 'pickup lead time',
    ratingLabel: 'Environmental score (1–5)',
    ratingName: 'environmental score',
    from: 'Lena Ortiz, Sustainability Officer',
    to: 'City procurement',
    subject: 'Recycling collection',
    policyTitle: 'City contracting rules',
    approver: 'the city council',
    names: ['Ecocycle', 'GreenHaul', 'Loop Partners', 'Northern Reclaim', 'Pure Earth', 'ReNew Co.', 'Sierra Waste', 'Terra Recovery', 'Urban Salvage', 'Verdant'],
    need: (q, t) => `We need ${num(q)} tons of mixed recyclables collected, with pickup starting within ${t} days.`,
  },
  {
    key: 'sequencing',
    context: 'Research sequencing services',
    vendor: 'facility',
    vendors: 'facilities',
    item: 'samples',
    thing: 'DNA samples',
    price: [25, 90],
    table: 'Sequencing quotes',
    priceLabel: 'Price per sample',
    minLabel: 'Minimum batch (samples)',
    daysLabel: 'Turnaround time (days)',
    daysName: 'turnaround time',
    ratingLabel: 'Data quality score (1–5)',
    ratingName: 'data quality score',
    from: 'Prof. Ines Varga, Principal Investigator',
    to: 'Research office',
    subject: 'Sequencing for the field study',
    policyTitle: 'Grant spending rules',
    approver: 'the research dean',
    names: ['Atlas Genomics', 'BaseLine Bio', 'Cortex Seq', 'Delta Genome', 'Equinox Labs', 'Fathom Bio', 'Genova', 'Helix Point', 'Isotope', 'Juno Sequencing'],
    need: (q, t) => `We have ${num(q)} DNA samples to sequence, with all data returned within ${t} days.`,
  },
];
/** Scénarios ajoutés en v2. */
const OFFER_SKINS_V2: OfferSkin[] = [
  ...OFFER_SKINS,
  {
    key: 'catering',
    context: 'Conference catering',
    vendor: 'caterer',
    vendors: 'caterers',
    item: 'meals',
    thing: 'meals',
    price: [14, 45],
    table: 'Caterer quotes',
    priceLabel: 'Price per meal',
    minLabel: 'Minimum order (meals)',
    daysLabel: 'Advance notice (days)',
    daysName: 'advance notice',
    ratingLabel: 'Hygiene score (1–5)',
    ratingName: 'hygiene score',
    from: 'Nora Lind, Event Coordinator',
    to: 'Operations team',
    subject: 'Lunch for the annual conference',
    policyTitle: 'Event spending rules',
    approver: 'the operations director',
    names: ['Aroma', 'Basil & Co.', 'Copper Pot', 'Dill House', 'Ember Kitchen', 'Fennel', 'Garden Table', 'Hearth', 'Olive Grove', 'Saffron'],
    need: (q, t) => `We need ${num(q)} meals for the conference, from a caterer that can confirm within ${t} days.`,
  },
  {
    key: 'seedlings',
    context: 'Reforestation seedlings',
    vendor: 'nursery',
    vendors: 'nurseries',
    item: 'seedlings',
    thing: 'oak seedlings',
    price: [3, 12],
    table: 'Nursery quotes',
    priceLabel: 'Price per seedling',
    minLabel: 'Minimum order (seedlings)',
    daysLabel: 'Shipping time (days)',
    daysName: 'shipping time',
    ratingLabel: 'Survival score (1–5)',
    ratingName: 'survival score',
    from: 'Marco Silva, Forest Manager',
    to: 'Supply office',
    subject: 'Oak seedlings for the north slope',
    policyTitle: 'Planting program rules',
    approver: 'the regional director',
    names: ['Acorn Farm', 'Birchwood', 'Cedar Hill', 'Deep Root', 'Evergreen', 'Fern Valley', 'Greenwood', 'Hillside', 'Leafline', 'Mossy Oak'],
    need: (q, t) => `We need ${num(q)} oak seedlings, delivered within ${t} days of placing the order.`,
  },
];

/** Ligne d'offre (unités internes : cents, dixièmes de note). */
interface Offer {
  name: string;
  price: number;
  min: number;
  days: number;
  rating: number;
}
type OfferField = 'price' | 'days' | 'rating';

interface OffersWorld {
  skin: OfferSkin;
  level: number;
  rows: Offer[];
  q: number;
  deadline: number;
  minRating: number;
  tiers: Array<{ at: number; pct: number }>;
  fee: { below: number; amount: number } | null;
  approval: number | null;
  correction: { row: number; field: OfferField; value: number; old: number } | null;
  policyTab: boolean;
}

type Cond3 = 'days' | 'rating' | 'min';

/** Variantes : chacune reproduit une erreur nommée, ou ignore un onglet (ablation). */
interface OfferOpts {
  uncorrected?: boolean;
  noDiscount?: boolean;
  strictTier?: boolean;
  tierShift?: -1 | 1;
  noFee?: boolean;
  feeToggle?: boolean;
  feeDiscounted?: boolean;
  noApproval?: boolean;
  qty?: number;
  ignore?: Cond3[];
  strict?: boolean;
  rowShift?: boolean;
  /** v2 : délai modifié par l'énoncé. */
  deadline?: number;
}

function offerRows(w: OffersWorld, o: OfferOpts): Offer[] {
  const c = w.correction;
  if (!c || o.uncorrected) return w.rows;
  return w.rows.map((r, i) => (i === c.row ? { ...r, [c.field]: c.value } : r));
}

/** Indice du palier de remise (−1 : aucun ; NaN : palier inexistant demandé par une variante). */
function tierIndex(w: OffersWorld, q: number, o: OfferOpts): number {
  if (o.noDiscount) return -1;
  let idx = -1;
  w.tiers.forEach((t, i) => {
    if (o.strictTier ? q > t.at : q >= t.at) idx = i;
  });
  if (o.tierShift) {
    idx += o.tierShift;
    if (idx < -1 || idx >= w.tiers.length) return Number.NaN;
  }
  return idx;
}

/** Montants en cents, exacts : prix multiples de 10 cents, quantités multiples de 10, remises entières. */
function offerCost(w: OffersWorld, i: number, o: OfferOpts = {}): number {
  const r = offerRows(w, o)[i]!;
  const q = o.qty ?? w.q;
  const ti = tierIndex(w, q, o);
  if (Number.isNaN(ti)) return Number.NaN;
  const d = ti < 0 ? 0 : w.tiers[ti]!.pct;
  const sub = r.price * q;
  const after = sub - (sub * d) / 100;
  let fee = w.fee && !o.noFee && after < w.fee.below ? w.fee.amount : 0;
  if (o.feeToggle && w.fee) fee = fee ? 0 : w.fee.amount;
  if (o.feeDiscounted) return fee ? after + fee - (fee * d) / 100 : Number.NaN;
  return after + fee;
}

function offerOk(w: OffersWorld, i: number, o: OfferOpts = {}): boolean {
  const r = offerRows(w, o)[i]!;
  const q = o.qty ?? w.q;
  const ig = o.ignore ?? [];
  const le = (a: number, b: number) => (o.strict ? a < b : a <= b);
  return (ig.includes('days') || le(r.days, o.deadline ?? w.deadline)) && (ig.includes('rating') || le(w.minRating, r.rating)) && (ig.includes('min') || le(r.min, q));
}

const needsApproval = (w: OffersWorld, i: number, o: OfferOpts = {}) =>
  w.approval !== null && !o.noApproval && offerCost(w, i, o) > w.approval;

/** Ablations : ce que contient chaque onglet (le courriel garde toujours la quantité, sans laquelle rien n'a de sens). */
function offerAblations(w: OffersWorld): Array<{ tab: MSRTabId; o: OfferOpts }> {
  const rules: OfferOpts = { noDiscount: true, noFee: true, noApproval: true, ignore: ['rating', 'min'] };
  const email: OfferOpts = { uncorrected: true, ignore: ['days'] };
  return w.policyTab
    ? [
        { tab: 'email', o: email },
        { tab: 'policy', o: rules },
      ]
    : [{ tab: 'email', o: { ...rules, uncorrected: true, ignore: ['days', 'rating', 'min'] } }];
}

function makeOffers(r: Rng, level: number): OffersWorld | null {
  const skin = r.pick(modelVersion >= 2 ? OFFER_SKINS_V2 : OFFER_SKINS);
  const n = modelVersion >= 2 ? [0, 5, 6, 6, r.int(6, 7), r.int(7, 8)][level]! : [0, 5, 6, r.int(6, 7), r.int(7, 8), r.int(8, 10)][level]!;
  const names = r.sample(skin.names, n).sort();
  const deadline = r.int(5, 12);
  const minRating = r.int(30, 42);
  const tiers: OffersWorld['tiers'] = [];
  const at1 = 50 * r.int(2, 7);
  if (level <= 2) tiers.push({ at: at1, pct: r.pick([5, 10]) });
  else {
    const p1 = r.pick([5, 8, 10]);
    tiers.push({ at: at1, pct: p1 }, { at: at1 + 50 * r.int(2, 4), pct: p1 + r.pick([2, 4, 5]) });
  }
  // Quantité : parfois exactement sur un palier (piège « at least »).
  const q = r.chance(0.3) ? r.pick(tiers).at : 10 * r.int(10, 50);
  const mins = [50, 100, 150, 200, 250, 300, 400];
  const rows: Offer[] = names.map((name) => {
    const good = r.chance(0.55);
    const okMins = mins.filter((m) => m <= q);
    return {
      name,
      price: 10 * r.int(skin.price[0] * 10, skin.price[1] * 10),
      min: good && okMins.length ? r.pick(okMins) : r.pick(mins),
      days: good ? r.int(2, deadline) : r.int(2, 18),
      rating: good ? r.int(minRating, 50) : r.int(25, 50),
    };
  });
  // Cas limites inclusifs (« within », « at least ») sur une ligne, parfois.
  if (r.chance(0.35)) rows[r.int(0, n - 1)]!.days = deadline;
  if (r.chance(0.25)) rows[r.int(0, n - 1)]!.rating = minRating;
  const w: OffersWorld = { skin, level, rows, q, deadline, minRating, tiers, fee: null, approval: null, correction: null, policyTab: level >= 3 };
  if (level >= 4 && (level === 5 || r.chance(0.85))) {
    const row = r.int(0, n - 1);
    const field = r.pick<OfferField>(['price', 'days', 'days', 'rating']);
    const old = rows[row]![field];
    let value: number;
    if (field === 'price') value = old + 10 * r.pick([-1, 1]) * r.int(Math.ceil(old / 100), Math.ceil(old / 40));
    else if (field === 'days') value = old <= deadline ? r.int(deadline + 1, deadline + 6) : r.int(2, deadline);
    else value = old >= minRating ? r.int(Math.max(20, minRating - 8), minRating - 1) : r.int(minRating, 50);
    if (value <= 0 || value === old) return null;
    w.correction = { row, field, value, old };
  }
  if (level >= 3 && r.chance(0.8)) {
    // Frais de dossier : seuil arrondi à 100 $ près de la médiane des montants après remise.
    const afters = range(n)
      .map((i) => offerCost(w, i))
      .sort((a, b) => a - b);
    const below = Math.max(10_000, Math.round(afters[Math.floor(n / 2)]! / 10_000) * 10_000);
    if (afters.some((a) => Math.abs(a - below) < 100)) return null;
    w.fee = { below, amount: 500 * r.int(5, 30) };
  }
  if (level >= 4) {
    const totals = range(n)
      .map((i) => offerCost(w, i))
      .sort((a, b) => a - b);
    let a = Math.round(totals[Math.floor(n / 2)]! / 10_000) * 10_000 + 5_000;
    for (let k = 0; k < 6 && totals.some((t) => Math.abs(t - a) < 100); k++) a += 2_500;
    if (totals.some((t) => Math.abs(t - a) < 100)) return null;
    w.approval = a;
  }
  const ok = range(n).filter((i) => offerOk(w, i));
  if (!ok.length || ok.length === n) return null;
  return w;
}

function offerTabs(w: OffersWorld): MSRTab[] {
  const s = w.skin;
  const table: MSRTab = {
    id: 'table',
    title: s.table,
    paragraphs: [`Quotes received from ${w.rows.length} ${s.vendors}.`],
    table: {
      rowHeader: cap(s.vendor),
      columns: [{ label: s.priceLabel, decimals: 2, prefix: '$' }, { label: s.minLabel, decimals: 0 }, { label: s.daysLabel, decimals: 0 }, { label: s.ratingLabel, decimals: 1 }],
      rowLabels: w.rows.map((x) => x.name),
      rows: w.rows.map((x) => [x.price / 100, x.min, x.days, x.rating / 10]),
    },
  };
  const ratingRule = `Only ${s.vendors} with ${/^[aeiou]/i.test(s.ratingName) ? 'an' : 'a'} ${s.ratingName} of at least ${tenths(w.minRating)} may be used.`;
  const minRule = `An order must meet the ${s.vendor}'s minimum (see the table).`;
  const tierRule =
    w.tiers.length === 1
      ? `Orders of at least ${num(w.tiers[0]!.at)} ${s.item} receive a ${w.tiers[0]!.pct}% discount on the entire order.`
      : `Volume discounts apply to the entire order: ${w.tiers[0]!.pct}% for orders of at least ${num(w.tiers[0]!.at)} ${s.item}, or ${w.tiers[1]!.pct}% for orders of at least ${num(w.tiers[1]!.at)} ${s.item}. Only one discount applies.`;
  const email: string[] = [s.need(w.q, w.deadline)];
  if (!w.policyTab) email.push(`Please remember our rules: ${ratingRule.charAt(0).toLowerCase()}${ratingRule.slice(1)} ${minRule} ${tierRule}`);
  const c = w.correction;
  if (c) {
    const row = w.rows[c.row]!;
    const label = c.field === 'price' ? s.priceLabel.toLowerCase() : c.field === 'days' ? s.daysName : s.ratingName;
    const f = (v: number) => (c.field === 'price' ? money(v) : c.field === 'days' ? `${v} days` : tenths(v));
    email.push(`Correction: the table lists ${row.name}'s ${label} as ${f(c.old)}, but the correct figure is ${f(c.value)}.`);
  }
  const tabs: MSRTab[] = [table, { id: 'email', title: 'Email', meta: [`From: ${s.from}`, `To: ${s.to}`, `Subject: ${s.subject}`], paragraphs: email }];
  if (w.policyTab) {
    const rules = [ratingRule, minRule, tierRule];
    if (w.fee) rules.push(`If the total after any discount is less than ${money(w.fee.below)}, a handling fee of ${money(w.fee.amount)} is added.`);
    if (w.approval !== null) rules.push(`Orders with a total of more than ${money(w.approval)}, including any fee, must be approved by ${s.approver}.`);
    tabs.push({ id: 'policy', title: s.policyTitle, paragraphs: rules.map((x, i) => `${i + 1}. ${x}`) });
  }
  return tabs;
}

/** Nombres que le texte des onglets doit contenir (test d'aller-retour texte ↔ données). */
function offerFacts(w: OffersWorld): string[] {
  const f = [num(w.q), `${w.deadline} days`, tenths(w.minRating), ...w.tiers.flatMap((t) => [num(t.at), `${t.pct}%`])];
  if (w.fee) f.push(money(w.fee.below), money(w.fee.amount));
  if (w.approval !== null) f.push(money(w.approval));
  return f;
}

function offerExplainCost(w: OffersWorld, i: number, q = w.q): string {
  const s = w.skin;
  const r = offerRows(w, {})[i]!;
  const sub = r.price * q;
  const ti = tierIndex(w, q, {});
  const d = ti < 0 ? 0 : w.tiers[ti]!.pct;
  const after = sub - (sub * d) / 100;
  const parts = [`${r.name}: ${money(r.price)} × ${num(q)} = ${money(sub)}.`];
  if (w.correction?.row === i && w.correction.field === 'price') parts.unshift(`The email corrects ${r.name}'s price to ${money(r.price)}.`);
  parts.push(
    d ? `Discount ${d}% (${num(q)} ${s.item} is at least ${num(w.tiers[ti]!.at)}): ${money(after)}.` : `No volume discount (${num(q)} is below ${num(w.tiers[0]!.at)}).`,
  );
  if (w.fee) parts.push(after < w.fee.below ? `${money(after)} is below ${money(w.fee.below)}: fee +${money(w.fee.amount)}.` : `No handling fee (${money(after)} is not below ${money(w.fee.below)}).`);
  parts.push(`Total: ${money(offerCost(w, i, { qty: q }))}.`);
  return parts.join(' ');
}

function offerExplainOk(w: OffersWorld, i: number, deadline = w.deadline): string {
  const r = offerRows(w, {})[i]!;
  const s = w.skin;
  const m = (b: boolean) => (b ? '✓' : '✗');
  return `${r.name}: ${s.daysName} ${r.days} days (limit ${deadline}) ${m(r.days <= deadline)}; ${s.ratingName} ${tenths(r.rating)} (minimum ${tenths(w.minRating)}) ${m(r.rating >= w.minRating)}; minimum ${num(r.min)} (order ${num(w.q)}) ${m(r.min <= w.q)}.`;
}

/** Erreur la plus probable d'un « non » / « oui » d'affirmation de conformité. */
function offerOkTrap(w: OffersWorld, i: number): NamedError {
  if (w.correction?.row === i && offerOk(w, i) !== offerOk(w, i, { uncorrected: true })) return 'override-missed';
  if (offerOk(w, i) !== offerOk(w, i, { strict: true })) return 'strict-vs-inclusive';
  return offerOk(w, i) ? 'wrong-row' : 'missed-requirement';
}

function offerItems(w: OffersWorld, r: Rng): Record<string, () => Built<OfferOpts> | null> {
  const s = w.skin;
  const n = w.rows.length;
  const idx = range(n);
  const reqs = w.policyTab ? 'the email and the policy' : 'the email';

  const cost = (): Built<OfferOpts> | null => {
    const c = w.correction;
    const i = c?.field === 'price' && r.chance(0.7) ? c.row : r.int(0, n - 1);
    const correct = offerCost(w, i);
    const cands: Array<[number, NamedError]> = [];
    if (c?.row === i && c.field === 'price') pushUnique(cands, offerCost(w, i, { uncorrected: true }), 'override-missed', correct);
    if (w.tiers.some((t) => t.at === w.q)) pushUnique(cands, offerCost(w, i, { strictTier: true }), 'strict-vs-inclusive', correct);
    pushUnique(cands, offerCost(w, i, { noDiscount: true }), 'rule-ignored', correct);
    // Palier voisin (y compris une remise appliquée alors que le seuil n'est pas atteint).
    pushUnique(cands, offerCost(w, i, { tierShift: 1 }), 'wrong-tier', correct);
    if (w.tiers.length > 1) pushUnique(cands, offerCost(w, i, { tierShift: -1 }), 'wrong-tier', correct);
    if (w.fee) {
      pushUnique(cands, offerCost(w, i, { feeToggle: true }), 'fee-misapplied', correct);
      pushUnique(cands, offerCost(w, i, { feeDiscounted: true }), 'fee-misapplied', correct);
    }
    const row = offerRows(w, {})[i]!;
    if (row.min !== w.q) pushUnique(cands, offerCost(w, i, { qty: row.min }), 'min-order', correct);
    if (i > 0) pushUnique(cands, offerCost(w, i - 1), 'wrong-row', correct);
    if (i < n - 1) pushUnique(cands, offerCost(w, i + 1), 'wrong-row', correct);
    if (cands.length < 4) return null;
    const opts: Opt[] = [[correct, null] as [number, NamedError | null], ...cands.slice(0, 4)].map(([v, e]) => ({ label: money(v), key: String(v), sort: v, err: e }));
    const { item, optionKeys } = mcItem('cost', `If the order of ${num(w.q)} ${s.item} is placed with ${row.name}, what will be its total cost?`, opts, offerExplainCost(w, i));
    return { item, optionKeys, solve: (o) => String(offerCost(w, i, o)) };
  };

  const best = (o: OfferOpts): number => {
    const ok = idx.filter((i) => offerOk(w, i, o));
    if (!ok.length) return -1;
    const costs = ok.map((i) => offerCost(w, i, o));
    const min = Math.min(...costs);
    const at = ok.filter((_, k) => costs[k] === min);
    return at.length === 1 ? at[0]! : -2;
  };

  const bestItem = (): Built<OfferOpts> | null => {
    const ok = idx.filter((i) => offerOk(w, i));
    const sorted = ok.map((i) => offerCost(w, i)).sort((a, b) => a - b);
    if (ok.length > 1 && sorted[1]! - sorted[0]! < 100) return null; // au moins 1 $ d'écart : aucune égalité
    const correct = best({});
    if (correct < 0 || n < 5) return null;
    const errs = new Map<number, NamedError>();
    const add = (i: number, e: NamedError) => {
      if (i >= 0 && i !== correct && !errs.has(i)) errs.set(i, e);
    };
    if (w.correction) add(best({ uncorrected: true }), 'override-missed');
    for (const c of ['days', 'rating', 'min'] as Cond3[]) {
      const fail = idx.filter((i) => !offerOk(w, i) && offerOk(w, i, { ignore: [c] }));
      if (fail.length) add(fail.reduce((a, b) => (offerCost(w, b) < offerCost(w, a) ? b : a)), 'missed-requirement');
    }
    if (w.fee) {
      // Comparer les prix unitaires en oubliant les frais.
      add(ok.reduce((a, b) => (offerRows(w, {})[b]!.price < offerRows(w, {})[a]!.price ? b : a)), 'fee-misapplied');
    }
    for (const i of r.shuffle(idx)) add(i, offerOk(w, i) ? 'not-best' : 'failed-requirement');
    const picked = [...errs.entries()].slice(0, 4);
    const opts: Opt[] = [[correct, null] as [number, NamedError | null], ...picked].map(([i, e]) => ({ label: w.rows[i]!.name, key: String(i), sort: i, err: e }));
    const lines = ok.map((i) => `${w.rows[i]!.name} ${money(offerCost(w, i))}`).join('; ');
    const { item, optionKeys } = mcItem(
      'best',
      `Which ${s.vendor} meets all of the requirements in ${reqs} at the lowest total cost for this order?`,
      opts,
      `${cap(s.vendors)} that meet every requirement, with their totals: ${lines}. The lowest is ${w.rows[correct]!.name}.`,
    );
    return { item, optionKeys, solve: (o) => String(best(o)) };
  };

  const count = (o: OfferOpts) => idx.filter((i) => offerOk(w, i, o)).length;
  const countItem = (): Built<OfferOpts> | null => {
    const correct = count({});
    const cands: Array<[number, NamedError]> = [];
    if (w.correction) pushUnique(cands, count({ uncorrected: true }), 'override-missed', correct);
    pushUnique(cands, count({ strict: true }), 'strict-vs-inclusive', correct);
    for (const c of ['days', 'rating', 'min'] as Cond3[]) pushUnique(cands, count({ ignore: [c] }), 'missed-requirement', correct);
    for (const d of [1, -1, 2, -2, 3]) if (correct + d <= n) pushUnique(cands, correct + d, 'miscount', correct);
    if (cands.length < 4) return null;
    const opts: Opt[] = [[correct, null] as [number, NamedError | null], ...cands.slice(0, 4)].map(([v, e]) => ({ label: String(v), key: String(v), sort: v, err: e }));
    const { item, optionKeys } = mcItem(
      'count',
      `How many of the ${n} ${s.vendors} in the table meet all of the requirements in ${reqs} for this order?`,
      opts,
      idx.map((i) => offerExplainOk(w, i)).join(' ') + ` Total: ${correct}.`,
    );
    return { item, optionKeys, solve: (o) => String(count(o)) };
  };

  const pick3 = (truth: (i: number) => boolean, pool: number[]): number[] | null => {
    const yes = r.shuffle(pool.filter(truth));
    const no = r.shuffle(pool.filter((i) => !truth(i)));
    if (!yes.length || !no.length) return null;
    // Priorité aux lignes piégées : ligne corrigée, puis cas limite (« within », « at least »).
    const pri = (i: number) => (w.correction?.row === i ? 0 : offerOk(w, i) !== offerOk(w, i, { strict: true }) ? 1 : 2);
    const third = r.shuffle([...yes.slice(1), ...no.slice(1)]).sort((a, b) => pri(a) - pri(b))[0];
    return third === undefined ? null : [yes[0]!, no[0]!, third];
  };

  const comply = (): Built<OfferOpts> | null => {
    const rows = pick3((i) => offerOk(w, i), idx);
    if (!rows) return null;
    const order = r.shuffle(rows);
    const statements = order.map((i) => ({
      text: `${w.rows[i]!.name} meets all of the requirements for this order.`,
      answer: offerOk(w, i),
      trap: offerOkTrap(w, i),
      explanation: offerExplainOk(w, i),
    }));
    return {
      item: stItem('comply', 'yes-no', `For each of the following statements, select Yes if it is true based on the information in the tabs. Otherwise, select No.`, statements, 'Requirements: ' + statements.map((x) => x.explanation).join(' ')),
      solve: (o) => vec(order.map((i) => offerOk(w, i, o))),
    };
  };

  const approval = (): Built<OfferOpts> | null => {
    const A = w.approval;
    if (A === null) return null;
    const pool = idx.filter((i) => Math.abs(offerCost(w, i) - A) >= 100);
    const rows = pick3((i) => needsApproval(w, i), pool);
    if (!rows) return null;
    const order = r.shuffle(rows);
    const trap = (i: number): NamedError => {
      const v = needsApproval(w, i);
      if (w.correction?.row === i && needsApproval(w, i, { uncorrected: true }) !== v) return 'override-missed';
      if (w.fee && needsApproval(w, i, { feeToggle: true }) !== v) return 'fee-misapplied';
      if (needsApproval(w, i, { noDiscount: true }) !== v) return 'rule-ignored';
      return 'wrong-row';
    };
    const statements = order.map((i) => ({
      text: `An order of ${num(w.q)} ${s.item} placed with ${w.rows[i]!.name} would need approval from ${s.approver}.`,
      answer: needsApproval(w, i),
      trap: trap(i),
      explanation: `${w.rows[i]!.name}: total ${money(offerCost(w, i))}, which ${needsApproval(w, i) ? 'is' : 'is not'} more than ${money(A)}.`,
    }));
    return {
      item: stItem('approval', 'true-false', 'For each of the following statements, select True if it is true based on the information in the tabs. Otherwise, select False.', statements, statements.map((x) => x.explanation).join(' ')),
      solve: (o) => vec(order.map((i) => needsApproval(w, i, o))),
    };
  };

  const determined = (): Built<OfferOpts> | null => {
    // Inconnue : la quantité, multiple de 10 dans [v0, v1] (domaine fini déclaré), autour d'un seuil.
    const anchors = [...w.tiers.map((t) => t.at), ...w.rows.map((x) => x.min)];
    const a = r.pick(anchors);
    const size = r.int(3, 5);
    const v0 = Math.max(50, a - 10 * r.int(0, size - 1));
    const dom = range(size).map((k) => v0 + 10 * k);
    type Cand = { text: string; val: (o: OfferOpts, v: number) => string; show: (v: number) => string };
    const X = r.int(0, n - 1);
    const xn = w.rows[X]!.name;
    const cands: Cand[] = [
      { text: 'The percent discount that will apply to the order', val: (o, v) => String(tierIndex(w, v, o)), show: (v) => { const t = tierIndex(w, v, {}); return t < 0 ? 'none' : `${w.tiers[t]!.pct}%`; } },
      { text: `Whether the order will meet ${xn}'s minimum`, val: (o, v) => String(offerRows(w, o)[X]!.min <= v), show: (v) => (offerRows(w, {})[X]!.min <= v ? 'yes' : 'no') },
      { text: `Whether ${xn} will meet all of the requirements for the order`, val: (o, v) => String(offerOk(w, X, { ...o, qty: v })), show: (v) => (offerOk(w, X, { qty: v }) ? 'yes' : 'no') },
      { text: `The total cost if the order is placed with ${xn}`, val: (o, v) => String(offerCost(w, X, { ...o, qty: v })), show: (v) => money(offerCost(w, X, { qty: v })) },
    ];
    if (w.approval !== null && dom.every((v) => Math.abs(offerCost(w, X, { qty: v }) - w.approval!) >= 100))
      cands.push({ text: `Whether an order placed with ${xn} will need approval from ${s.approver}`, val: (o, v) => String(needsApproval(w, X, { ...o, qty: v })), show: (v) => (needsApproval(w, X, { qty: v }) ? 'yes' : 'no') });
    if (w.fee) {
      const after = (v: number) => offerCost(w, X, { qty: v, noFee: true });
      if (dom.every((v) => Math.abs(after(v) - w.fee!.below) >= 100))
        cands.push({ text: `Whether a handling fee will be added if the order is placed with ${xn}`, val: (o, v) => String(!o.noFee && offerCost(w, X, { ...o, qty: v, noFee: true }) < w.fee!.below), show: (v) => (after(v) < w.fee!.below ? 'yes' : 'no') });
    }
    const det = (c: Cand, o: OfferOpts) => new Set(dom.map((v) => c.val(o, v))).size === 1;
    const can = r.shuffle(cands.filter((c) => det(c, {})));
    const cannot = r.shuffle(cands.filter((c) => !det(c, {})));
    if (!can.length || !cannot.length) return null;
    const chosen = r.shuffle([can[0]!, cannot[0]!, ...r.shuffle([...can.slice(1), ...cannot.slice(1)]).slice(0, 1)]);
    if (chosen.length < 3) return null;
    const statements = chosen.map((c) => {
      const d = det(c, {});
      return {
        text: c.text,
        answer: d,
        trap: (d ? 'overlooked-invariance' : 'assumed-value') as NamedError,
        explanation: `${dom.map((v) => `${num(v)} ${s.item}: ${c.show(v)}`).join('; ')} → ${d ? 'always the same, so it can be determined' : 'not always the same, so it cannot be determined'}.`,
      };
    });
    return {
      item: stItem(
        'determined',
        'determined',
        `Suppose instead that the quantity has not been fixed: it will be a multiple of 10 from ${num(dom[0]!)} to ${num(dom.at(-1)!)} ${s.item}, inclusive, and all other information is unchanged. For each of the following, select Can be determined if it can be determined from the information provided. Otherwise, select Cannot be determined.`,
        statements,
        statements.map((x, k) => `${k + 1}. ${x.explanation}`).join(' '),
      ),
      solve: (o) => vec(chosen.map((c) => det(c, o))),
    };
  };

  // --- v2 -----------------------------------------------------------------
  const yesNo = 'For each of the following statements, select Yes if it is true based on the information in the tabs. Otherwise, select No.';
  const trueFalse = 'For each of the following statements, select True if it is true based on the information in the tabs. Otherwise, select False.';

  const cheaper = (a: number, b: number, o: OfferOpts = {}) => offerCost(w, a, o) < offerCost(w, b, o);
  /** Deux offres à comparer : de préférence là où un oubli (correction, frais) inverse l'ordre. */
  const compare = (): Built<OfferOpts> | null => {
    const pairs = r.shuffle(idx.flatMap((a) => idx.filter((b) => b !== a && Math.abs(offerCost(w, a) - offerCost(w, b)) >= 100).map((b) => [a, b] as const)));
    const trap = (a: number, b: number): NamedError => {
      const v = cheaper(a, b);
      if (w.correction && cheaper(a, b, { uncorrected: true }) !== v) return 'override-missed';
      if (w.fee && cheaper(a, b, { noFee: true }) !== v) return 'fee-misapplied';
      return 'wrong-row';
    };
    const rank = (p: readonly [number, number]) => ({ 'override-missed': 0, 'fee-misapplied': 1 })[trap(...p) as string] ?? 2;
    pairs.sort((x, y) => rank(x) - rank(y));
    const chosen: Array<readonly [number, number]> = [];
    for (const want of r.shuffle([true, false, r.chance(0.5)])) {
      const p = pairs.find(([a, b]) => cheaper(a, b) === want && !chosen.some(([c, d]) => (a === c && b === d) || (a === d && b === c)));
      if (!p) return null;
      chosen.push(p);
    }
    const statements = chosen.map(([a, b]) => ({
      text: `This order would cost less with ${w.rows[a]!.name} than with ${w.rows[b]!.name}.`,
      answer: cheaper(a, b),
      trap: trap(a, b),
      explanation: `${w.rows[a]!.name}: ${money(offerCost(w, a))}; ${w.rows[b]!.name}: ${money(offerCost(w, b))}.`,
    }));
    return { item: stItem('compare', 'true-false', trueFalse, statements, statements.map((x) => x.explanation).join(' ')), solve: (o) => vec(chosen.map(([a, b]) => cheaper(a, b, o))) };
  };

  const failures = (i: number, o: OfferOpts = {}) => (['days', 'rating', 'min'] as Cond3[]).filter((c) => !offerOk(w, i, { ...o, ignore: [...(['days', 'rating', 'min'] as Cond3[]).filter((x) => x !== c), ...(o.ignore ?? [])] })).length;
  const fails = (): Built<OfferOpts> | null => {
    const rows = pick3((i) => failures(i) === 1, idx);
    if (!rows) return null;
    const order = r.shuffle(rows);
    const statements = order.map((i) => ({
      text: `${w.rows[i]!.name} fails exactly one of the requirements for this order.`,
      answer: failures(i) === 1,
      trap: (w.correction?.row === i && failures(i, { uncorrected: true }) !== failures(i) ? 'override-missed' : failures(i, { strict: true }) !== failures(i) ? 'strict-vs-inclusive' : 'miscount') as NamedError,
      explanation: `${offerExplainOk(w, i)} Requirements not met: ${failures(i)}.`,
    }));
    return { item: stItem('fails', 'yes-no', yesNo, statements, statements.map((x) => x.explanation).join(' ')), solve: (o) => vec(order.map((i) => failures(i, o) === 1)) };
  };

  const gap = (): Built<OfferOpts> | null => {
    const c = w.correction;
    const a = c?.field === 'price' ? c.row : r.int(0, n - 1);
    const b = r.pick(idx.filter((i) => i !== a));
    const [x, y] = offerCost(w, a) > offerCost(w, b) ? [a, b] : [b, a];
    const diff = (o: OfferOpts) => Math.abs(offerCost(w, x, o) - offerCost(w, y, o));
    const correct = diff({});
    if (correct < 1000) return null;
    const cands: Array<[number, NamedError]> = [];
    if (c) pushUnique(cands, diff({ uncorrected: true }), 'override-missed', correct);
    if (w.fee) pushUnique(cands, diff({ noFee: true }), 'fee-misapplied', correct);
    pushUnique(cands, diff({ noDiscount: true }), 'rule-ignored', correct);
    if (w.fee) pushUnique(cands, correct + w.fee.amount, 'fee-misapplied', correct);
    pushUnique(cands, diff({ tierShift: 1 }), 'wrong-tier', correct);
    pushUnique(cands, diff({ tierShift: -1 }), 'wrong-tier', correct);
    for (const i of idx.filter((i) => i !== x && i !== y)) pushUnique(cands, Math.abs(offerCost(w, x) - offerCost(w, i)), 'wrong-row', correct);
    if (cands.length < 4) return null;
    const opts: Opt[] = [[correct, null] as [number, NamedError | null], ...cands.slice(0, 4)].map(([v, e]) => ({ label: money(v), key: String(v), sort: v, err: e }));
    const { item, optionKeys } = mcItem('gap', `How much more would this order cost with ${w.rows[x]!.name} than with ${w.rows[y]!.name}?`, opts, `${offerExplainCost(w, x)} ${offerExplainCost(w, y)} Difference: ${money(correct)}.`);
    return { item, optionKeys, solve: (o) => String(diff(o)) };
  };

  const bigger = (): Built<OfferOpts> | null => {
    const next = w.tiers.map((t) => t.at).find((t) => t > w.q);
    // De préférence, une quantité qui change de palier de remise.
    const q2 = next !== undefined && r.chance(0.7) ? next + 10 * r.int(0, 3) : w.q + 10 * r.int(2, 12);
    const c = w.correction;
    const i = c?.field === 'price' && r.chance(0.7) ? c.row : r.int(0, n - 1);
    const at = (o: OfferOpts) => offerCost(w, i, { ...o, qty: q2 });
    const correct = at({});
    const row = offerRows(w, {})[i]!;
    const ti = tierIndex(w, w.q, {});
    const t2 = tierIndex(w, q2, {});
    const cands: Array<[number, NamedError]> = [];
    if (c) pushUnique(cands, at({ uncorrected: true }), 'override-missed', correct);
    if (ti !== t2) pushUnique(cands, at({ tierShift: -1 }), 'wrong-tier', correct);
    pushUnique(cands, at({ noDiscount: true }), 'rule-ignored', correct);
    if (w.fee) pushUnique(cands, at({ feeToggle: true }), 'fee-misapplied', correct);
    pushUnique(cands, offerCost(w, i) + row.price * (q2 - w.q), 'wrong-tier', correct);
    pushUnique(cands, offerCost(w, i), 'rule-ignored', correct);
    pushUnique(cands, at({ tierShift: 1 }), 'wrong-tier', correct);
    for (const k of idx) if (k !== i) pushUnique(cands, offerCost(w, k, { qty: q2 }), 'wrong-row', correct);
    if (cands.length < 4) return null;
    const opts: Opt[] = [[correct, null] as [number, NamedError | null], ...cands.slice(0, 4)].map(([v, e]) => ({ label: money(v), key: String(v), sort: v, err: e }));
    const { item, optionKeys } = mcItem('bigger', `If the order were increased to ${num(q2)} ${s.item} and placed with ${row.name}, what would be its total cost?`, opts, offerExplainCost(w, i, q2));
    return { item, optionKeys, solve: (o) => String(at(o)) };
  };

  const relax = (): Built<OfferOpts> | null => {
    const later = [...new Set(offerRows(w, {}).map((x) => x.days))].filter((d) => d > w.deadline);
    const d2 = later.length && r.chance(0.8) ? r.pick(later) : w.deadline + r.int(1, 4);
    const at = (o: OfferOpts) => count({ ...o, deadline: d2 });
    const correct = at({});
    const cands: Array<[number, NamedError]> = [];
    if (w.correction) pushUnique(cands, at({ uncorrected: true }), 'override-missed', correct);
    pushUnique(cands, count({}), 'rule-ignored', correct);
    pushUnique(cands, at({ strict: true }), 'strict-vs-inclusive', correct);
    for (const c of ['rating', 'min', 'days'] as Cond3[]) pushUnique(cands, at({ ignore: [c] }), 'missed-requirement', correct);
    for (const d of [1, -1, 2, -2, 3]) if (correct + d <= n) pushUnique(cands, correct + d, 'miscount', correct);
    if (cands.length < 4) return null;
    const opts: Opt[] = [[correct, null] as [number, NamedError | null], ...cands.slice(0, 4)].map(([v, e]) => ({ label: String(v), key: String(v), sort: v, err: e }));
    const { item, optionKeys } = mcItem(
      'relax',
      `If the time limit in the email were ${d2} days instead of ${w.deadline} and nothing else changed, how many of the ${n} ${s.vendors} would meet all of the requirements for this order?`,
      opts,
      `${idx.map((i) => offerExplainOk(w, i, d2)).join(' ')} Total: ${correct}.`,
    );
    return { item, optionKeys, solve: (o) => String(at(o)) };
  };

  return { cost, best: bestItem, count: countItem, comply, approval, determined, compare, fails, gap, bigger, relax };
}

// ---------------------------------------------------------------------------
// Moteur 2 : sélection (subventions, planning du personnel, contrôle qualité)
// ---------------------------------------------------------------------------

/** Condition d'admissibilité sur une ligne (unités internes, comparaisons exactes en entiers). */
interface Cond {
  id: string;
  attr: number;
  cmp: '<=' | '>=';
  t: number;
  /** Ajoute la durée du créneau (planning) avant comparaison. */
  addShift?: boolean;
  /** Ratio : a[attr] × scale comparé à t × a[den] (taux de défauts). */
  den?: number;
  scale?: number;
  home: 'email' | 'policy';
  /** Rappel pour l'explication. */
  show: (row: number[], shift: number) => string;
}

interface ScreenSkin {
  key: string;
  context: string;
  entity: string;
  entities: string;
  table: string;
  rowHeader: string;
  columns: Array<{ label: string; decimals: number; prefix?: string; div?: number }>;
  eligible: string;
  selected: string;
  valueName: string;
  from: string;
  to: string;
  subject: string;
  policyTitle: string;
  names: string[];
  /** v2 : « If … were accepted » (condition du courriel assouplie au seuil t). */
  relax: (t: number) => string;
}

interface ScreenWorld {
  skin: ScreenSkin;
  level: number;
  names: string[];
  rows: number[][];
  conds: Cond[];
  rankAttr: number;
  rankDesc: boolean;
  select: { kind: 'budget'; attr: number; limit: number } | { kind: 'count'; n: number };
  shift: number;
  correction: { row: number; attr: number; value: number; old: number } | null;
  policyTab: boolean;
  email: string[];
  policy: string[];
  /** Règle de sélection (rédigée dans la règle, ou dans le courriel à 2 onglets). */
  rankRule: string;
  valueOf: (row: number[], shift: number) => number;
  fmtValue: (v: number) => string;
  /** Inconnue de « Can / Cannot be determined ». */
  unknown: 'limit' | 'shift' | 'n';
}

interface ScreenOpts {
  uncorrected?: boolean;
  ignore?: string[];
  strict?: boolean;
  reverseRank?: boolean;
  stopRule?: boolean;
  nShift?: -1 | 1;
  limit?: number;
  n?: number;
  shift?: number;
  noRank?: boolean;
  /** v2 : seuil de la condition du courriel modifié par l'énoncé ; ligne retirée. */
  relaxed?: number;
  drop?: number;
}

type ScreenKey = 'grants' | 'staffing' | 'quality' | 'scholarships' | 'venues';
const SCREEN_SKINS: Record<ScreenKey, ScreenSkin> = {
  grants: {
    key: 'grants',
    context: 'Community environment grants',
    entity: 'project',
    entities: 'projects',
    table: 'Grant applications',
    rowHeader: 'Project',
    columns: [
      { label: 'Request ($ thousands)', decimals: 0 },
      { label: 'Cost share (%)', decimals: 0 },
      { label: 'Duration (months)', decimals: 0 },
      { label: 'Review score', decimals: 0 },
    ],
    eligible: 'is eligible for funding',
    selected: 'receives funding',
    valueName: 'total amount awarded',
    from: 'Maya Chen, Program Officer',
    to: 'Review committee',
    subject: 'Budget for this funding round',
    policyTitle: 'Funding rules',
    names: ['Air Monitors', 'Bike Lanes', 'Coastal Dunes', 'Compost Hub', 'Pollinator Park', 'Rain Barrels', 'River Cleanup', 'School Gardens', 'Solar Classrooms', 'Tree Corridor', 'Water Testing', 'Wetland Survey'],
    relax: (t) => `projects lasting up to ${t} months`,
  },
  staffing: {
    key: 'staffing',
    context: 'Hospital shift staffing',
    entity: 'nurse',
    entities: 'nurses',
    table: 'Nursing roster (this week)',
    rowHeader: 'Nurse',
    columns: [
      { label: 'Hours already scheduled', decimals: 0 },
      { label: 'Certification level', decimals: 0 },
      { label: 'Hourly rate', decimals: 0, prefix: '$' },
      { label: 'Years of experience', decimals: 0 },
    ],
    eligible: 'is eligible for the shift',
    selected: 'is assigned to the shift',
    valueName: 'total pay for the shift',
    from: 'Grace Owusu, Charge Nurse',
    to: 'Staffing office',
    subject: 'Saturday ICU shift',
    policyTitle: 'Staffing policy',
    names: ['Alvarez', 'Brooks', 'Chen', 'Dubois', 'Evans', 'Fischer', 'Garcia', 'Hughes', 'Ito', 'Jensen', 'Kowalski', 'Larsen'],
    relax: (t) => `nurses with certification level ${t} or higher`,
  },
  quality: {
    key: 'quality',
    context: 'Vaccine production quality control',
    entity: 'lot',
    entities: 'lots',
    table: 'Lot inspection results',
    rowHeader: 'Lot',
    columns: [
      { label: 'Units in lot', decimals: 0 },
      { label: 'Defective units', decimals: 0 },
      { label: 'Purity (%)', decimals: 1, div: 10 },
      { label: 'Age (days)', decimals: 0 },
    ],
    eligible: 'meets the release standards',
    selected: 'is shipped this week',
    valueName: 'total number of units shipped',
    from: 'Dr. Paul Nkemelu, Quality Manager',
    to: 'Shipping',
    subject: "This week's shipment",
    policyTitle: 'Release standards',
    names: ['Lot 101', 'Lot 102', 'Lot 103', 'Lot 104', 'Lot 105', 'Lot 106', 'Lot 107', 'Lot 108', 'Lot 109', 'Lot 110', 'Lot 111', 'Lot 112'],
    relax: (t) => `lots produced within the last ${t} days`,
  },
  scholarships: {
    key: 'scholarships',
    context: 'Student scholarship fund',
    entity: 'applicant',
    entities: 'applicants',
    table: 'Scholarship applications',
    rowHeader: 'Applicant',
    columns: [
      { label: 'Award requested ($ hundreds)', decimals: 0 },
      { label: 'Grade average (0–4)', decimals: 1, div: 10 },
      { label: 'Volunteer hours', decimals: 0 },
      { label: 'Essay score', decimals: 0 },
    ],
    eligible: 'qualifies for a scholarship',
    selected: 'receives a scholarship',
    valueName: 'total amount granted',
    from: 'Helen Osei, Fund Administrator',
    to: 'Selection panel',
    subject: 'This year\'s scholarships',
    policyTitle: 'Fund rules',
    names: ['Abbott', 'Bianchi', 'Castro', 'Dahl', 'Eriksen', 'Fontaine', 'Gupta', 'Haddad', 'Iwata', 'Jones', 'Keller', 'Lopes'],
    relax: (t) => `applicants with at least ${t} volunteer hours`,
  },
  venues: {
    key: 'venues',
    context: 'Conference venue rental',
    entity: 'venue',
    entities: 'venues',
    table: 'Available venues',
    rowHeader: 'Venue',
    columns: [
      { label: 'Seats', decimals: 0 },
      { label: 'Distance from station (km)', decimals: 1, div: 10 },
      { label: 'Daily rate', decimals: 0, prefix: '$' },
      { label: 'Visitor score (0–100)', decimals: 0 },
    ],
    eligible: 'meets all of the venue requirements',
    selected: 'is rented for the conference',
    valueName: 'total rent for the conference',
    from: 'Aiko Mori, Conference Director',
    to: 'Logistics team',
    subject: 'Venues for the spring conference',
    policyTitle: 'Rental guidelines',
    names: ['Arcadia Hall', 'Beacon Center', 'Civic Forum', 'Dockside', 'Elm Theater', 'Foundry', 'Grand Pavilion', 'Harbor House', 'Inkwell', 'Jubilee Hall', 'Kingsway', 'Lantern Room'],
    relax: (t) => `venues with at least ${t} seats`,
  },
};

function sRows(w: ScreenWorld, o: ScreenOpts): number[][] {
  const c = w.correction;
  if (!c || o.uncorrected) return w.rows;
  return w.rows.map((row, i) => (i === c.row ? row.map((v, k) => (k === c.attr ? c.value : v)) : row));
}

const shiftOf = (w: ScreenWorld, o: ScreenOpts) => o.shift ?? w.shift;

function condOk(cond: Cond, row: number[], shift: number, strict: boolean, relaxed?: number): boolean {
  const c = relaxed !== undefined && cond.home === 'email' ? { ...cond, t: relaxed } : cond;
  const lhs = c.den !== undefined ? row[c.attr]! * c.scale! : row[c.attr]! + (c.addShift ? shift : 0);
  const rhs = c.den !== undefined ? c.t * row[c.den]! : c.t;
  if (c.cmp === '<=') return strict ? lhs < rhs : lhs <= rhs;
  return strict ? lhs > rhs : lhs >= rhs;
}

function sOk(w: ScreenWorld, i: number, o: ScreenOpts = {}): boolean {
  const row = sRows(w, o)[i]!;
  return w.conds.every((c) => (o.ignore ?? []).includes(c.id) || condOk(c, row, shiftOf(w, o), !!o.strict, o.relaxed));
}

function selected(w: ScreenWorld, o: ScreenOpts = {}): number[] {
  const rows = sRows(w, o);
  const el = range(w.rows.length).filter((i) => i !== o.drop && sOk(w, i, o));
  if (!o.noRank) {
    const desc = w.rankDesc !== !!o.reverseRank;
    el.sort((a, b) => (rows[a]![w.rankAttr]! - rows[b]![w.rankAttr]!) * (desc ? -1 : 1));
  }
  if (w.select.kind === 'budget') {
    let left = o.limit ?? w.select.limit;
    const out: number[] = [];
    for (const i of el) {
      const c = rows[i]![w.select.attr]!;
      if (c <= left) {
        out.push(i);
        left -= c;
      } else if (o.stopRule) break;
    }
    return out;
  }
  const n = (o.n ?? w.select.n) + (o.nShift ?? 0);
  return el.slice(0, Math.max(0, n));
}

const sValue = (w: ScreenWorld, o: ScreenOpts = {}) => selected(w, o).reduce((s, i) => s + w.valueOf(sRows(w, o)[i]!, shiftOf(w, o)), 0);

function screenAblations(w: ScreenWorld): Array<{ tab: MSRTabId; o: ScreenOpts }> {
  const homeIds = (h: Cond['home']) => w.conds.filter((c) => c.home === h).map((c) => c.id);
  const email: ScreenOpts = { uncorrected: true, ignore: homeIds('email') };
  const policy: ScreenOpts = { ignore: homeIds('policy'), noRank: true };
  return w.policyTab
    ? [
        { tab: 'email', o: email },
        { tab: 'policy', o: policy },
      ]
    : [{ tab: 'email', o: { ...email, ignore: w.conds.map((c) => c.id), noRank: true } }];
}

function makeScreen(r: Rng, level: number): ScreenWorld | null {
  const key: ScreenKey = r.pick(modelVersion >= 2 ? (['grants', 'staffing', 'quality', 'scholarships', 'venues'] as const) : (['grants', 'staffing', 'quality'] as const));
  const skin = SCREEN_SKINS[key];
  const n = modelVersion >= 2 ? [0, 5, 6, r.int(6, 7), 7, r.int(7, 8)][level]! : [0, 5, 6, r.int(7, 8), r.int(8, 10), r.int(10, 12)][level]!;
  const names = key === 'quality' ? skin.names.slice(0, n) : r.sample(skin.names, n).sort();
  let rows: number[][];
  let conds: Cond[];
  let select: ScreenWorld['select'];
  let shift = 0;
  let rankAttr: number;
  let rankDesc: boolean;
  let email: string[];
  let policy: string[];
  let rankRule: string;
  let valueOf: ScreenWorld['valueOf'];
  let fmtValue: ScreenWorld['fmtValue'];
  let unknown: ScreenWorld['unknown'];

  if (key === 'grants') {
    const cap_ = 10 * r.int(7, 12);
    const share = 5 * r.int(2, 5);
    const months = 6 * r.int(2, 5);
    const scores = r.sample(range(49).map((k) => 50 + k), n);
    rows = range(n).map((k) => {
      const good = r.chance(0.6);
      return [
        5 * (good ? r.int(4, cap_ / 5) : r.int(4, 30)),
        5 * (good ? r.int(share / 5, 8) : r.int(0, 8)),
        3 * (good ? r.int(2, months / 3) : r.int(2, 12)),
        scores[k]!,
      ];
    });
    conds = [
      { id: 'cap', attr: 0, cmp: '<=', t: cap_, home: 'policy', show: (row) => `request $${row[0]}k (maximum $${cap_}k) ${row[0]! <= cap_ ? '✓' : '✗'}` },
      { id: 'share', attr: 1, cmp: '>=', t: share, home: 'policy', show: (row) => `cost share ${row[1]}% (minimum ${share}%) ${row[1]! >= share ? '✓' : '✗'}` },
      { id: 'months', attr: 2, cmp: '<=', t: months, home: 'email', show: (row) => `duration ${row[2]} months (limit ${months}) ${row[2]! <= months ? '✓' : '✗'}` },
    ];
    rankAttr = 3;
    rankDesc = true;
    const elig = range(n).filter((i) => conds.every((c) => condOk(c, rows[i]!, 0, false)));
    const total = elig.reduce((s, i) => s + rows[i]![0]!, 0);
    const limit = 10 * Math.max(3, Math.round((total * (0.45 + 0.3 * r.next())) / 10));
    select = { kind: 'budget', attr: 0, limit };
    email = [`This round has a total budget of $${num(limit)} thousand.`, `Because of the new reporting schedule, projects must be completed within ${months} months.`];
    policy = [`A project may request at most $${cap_} thousand.`, `The applicant must cover at least ${share}% of the project cost (cost share).`];
    rankRule = `Eligible projects are funded in order of review score, highest first. A project is funded only if its full request fits within the remaining budget; if it does not fit, it is skipped and the next project is considered.`;
    valueOf = (row) => row[0]!;
    fmtValue = (v) => `$${num(v)} thousand`;
    unknown = 'limit';
  } else if (key === 'staffing') {
    shift = r.pick([6, 8, 10, 12]);
    const maxH = r.pick([44, 48, 50]);
    const certK = r.pick([2, 3]);
    const years = r.pick([2, 3, 5]);
    const hours = r.sample(range(33).map((k) => 12 + k), n);
    rows = range(n).map((k) => {
      const good = r.chance(0.6);
      return [hours[k]!, good ? r.int(certK, 4) : r.int(1, 4), r.int(38, 72), good ? r.int(years, 25) : r.int(1, 25)];
    });
    conds = [
      { id: 'max', attr: 0, cmp: '<=', t: maxH, addShift: true, home: 'policy', show: (row, s) => `${row[0]} + ${s} = ${row[0]! + s} hours (maximum ${maxH}) ${row[0]! + s <= maxH ? '✓' : '✗'}` },
      { id: 'cert', attr: 1, cmp: '>=', t: certK, home: 'email', show: (row) => `certification ${row[1]} (minimum ${certK}) ${row[1]! >= certK ? '✓' : '✗'}` },
      { id: 'years', attr: 3, cmp: '>=', t: years, home: 'policy', show: (row) => `experience ${row[3]} years (minimum ${years}) ${row[3]! >= years ? '✓' : '✗'}` },
    ];
    rankAttr = 0;
    rankDesc = false;
    const need = r.int(2, Math.max(2, Math.min(4, n - 3)));
    select = { kind: 'count', n: need };
    email = [`We need ${need} nurses for ${shift === 8 ? 'an' : 'a'} ${shift}-hour shift in intensive care on Saturday.`, `Because the shift is in intensive care, each nurse must hold certification level ${certK} or higher.`];
    policy = [`No nurse may be scheduled for more than ${maxH} hours in a week, including any extra shift.`, `Intensive care shifts require at least ${years} years of experience.`];
    rankRule = `When more nurses are eligible than needed, the shift goes to those with the fewest hours already scheduled this week.`;
    valueOf = (row, s) => row[2]! * s;
    fmtValue = (v) => `$${num(v)}`;
    unknown = 'shift';
  } else if (key === 'scholarships') {
    const cap_ = 5 * r.int(6, 12);
    const grade = r.int(27, 34);
    const hours = 10 * r.int(2, 6);
    const scores = r.sample(range(45).map((k) => 54 + k), n);
    rows = range(n).map((k) => {
      const good = r.chance(0.6);
      return [5 * (good ? r.int(3, cap_ / 5) : r.int(3, 16)), good ? r.int(grade, 40) : r.int(20, 40), 5 * (good ? r.int(hours / 5, 20) : r.int(1, 20)), scores[k]!];
    });
    conds = [
      { id: 'cap', attr: 0, cmp: '<=', t: cap_, home: 'policy', show: (row) => `request $${row[0]} hundred (maximum $${cap_} hundred) ${row[0]! <= cap_ ? '✓' : '✗'}` },
      { id: 'grade', attr: 1, cmp: '>=', t: grade, home: 'policy', show: (row) => `grade average ${tenths(row[1]!)} (minimum ${tenths(grade)}) ${row[1]! >= grade ? '✓' : '✗'}` },
      { id: 'hours', attr: 2, cmp: '>=', t: hours, home: 'email', show: (row) => `${row[2]} volunteer hours (minimum ${hours}) ${row[2]! >= hours ? '✓' : '✗'}` },
    ];
    rankAttr = 3;
    rankDesc = true;
    const elig = range(n).filter((i) => conds.every((c) => condOk(c, rows[i]!, 0, false)));
    const total = elig.reduce((s, i) => s + rows[i]![0]!, 0);
    const limit = 10 * Math.max(3, Math.round((total * (0.45 + 0.3 * r.next())) / 10));
    select = { kind: 'budget', attr: 0, limit };
    email = [`The fund can grant a total of $${num(limit)} hundred this year.`, `Our donors ask that every recipient have at least ${hours} volunteer hours.`];
    policy = [`An applicant may request at most $${cap_} hundred.`, `Applicants need a grade average of at least ${tenths(grade)}.`];
    rankRule = `Scholarships are granted in order of essay score, highest first. A scholarship is granted only if the full request fits within the remaining funds; if it does not fit, it is skipped and the next applicant is considered.`;
    valueOf = (row) => row[0]!;
    fmtValue = (v) => `$${num(v)} hundred`;
    unknown = 'limit';
  } else if (key === 'venues') {
    shift = r.int(2, 5);
    const seats = 50 * r.int(4, 10);
    const km = 5 * r.int(3, 8);
    const score = 5 * r.int(12, 16);
    const rates = r.sample(range(40).map((k) => 600 + 50 * k), n);
    rows = range(n).map((k) => {
      const good = r.chance(0.6);
      return [10 * (good ? r.int(seats / 10, 70) : r.int(15, 70)), good ? r.int(3, km) : r.int(3, 70), rates[k]!, good ? r.int(score, 98) : r.int(45, 98)];
    });
    conds = [
      { id: 'seats', attr: 0, cmp: '>=', t: seats, home: 'email', show: (row) => `${row[0]} seats (minimum ${seats}) ${row[0]! >= seats ? '✓' : '✗'}` },
      { id: 'km', attr: 1, cmp: '<=', t: km, home: 'policy', show: (row) => `${tenths(row[1]!)} km (maximum ${tenths(km)}) ${row[1]! <= km ? '✓' : '✗'}` },
      { id: 'score', attr: 3, cmp: '>=', t: score, home: 'policy', show: (row) => `visitor score ${row[3]} (minimum ${score}) ${row[3]! >= score ? '✓' : '✗'}` },
    ];
    rankAttr = 2;
    rankDesc = false;
    const need = r.int(2, Math.max(2, Math.min(3, n - 3)));
    select = { kind: 'count', n: need };
    email = [`We need ${need} venues for a ${shift}-day conference in the spring.`, `Because of the number of participants, each venue must have at least ${seats} seats.`];
    policy = [`A venue must be at most ${tenths(km)} km from the station.`, `Only venues with a visitor score of at least ${score} may be rented.`];
    rankRule = `When more venues qualify than are needed, those with the lowest daily rates are rented.`;
    valueOf = (row, s) => row[2]! * s;
    fmtValue = (v) => `$${num(v)}`;
    unknown = 'shift';
  } else {
    const rateT = r.pick([10, 15, 20, 25]); // dixièmes de pour cent
    const purity = r.int(975, 990);
    const age = r.int(10, 25);
    const ages = r.sample(range(35).map((k) => 1 + k), n);
    rows = range(n).map((k) => {
      const good = r.chance(0.6);
      const units = 50 * r.int(4, 40);
      const maxDef = Math.floor((rateT * units) / 1000);
      return [units, good ? r.int(0, maxDef) : r.int(0, maxDef * 2 + 3), good ? r.int(purity, 999) : r.int(950, 999), good ? r.int(1, age) : ages[k]!];
    });
    // Âges distincts (rang sans égalité).
    const distinct = r.sample(range(35).map((k) => 1 + k), n).sort((a, b) => a - b);
    const byAge = range(n).sort((a, b) => rows[a]![3]! - rows[b]![3]!);
    byAge.forEach((i, k) => (rows[i]![3] = distinct[k]!));
    conds = [
      { id: 'defect', attr: 1, cmp: '<=', t: rateT, den: 0, scale: 1000, home: 'policy', show: (row) => `defect rate ${row[1]}/${row[0]} = ${((row[1]! / row[0]!) * 100).toFixed(2)}% (maximum ${tenths(rateT)}%) ${row[1]! * 1000 <= rateT * row[0]! ? '✓' : '✗'}` },
      { id: 'purity', attr: 2, cmp: '>=', t: purity, home: 'policy', show: (row) => `purity ${tenths(row[2]!)}% (minimum ${tenths(purity)}%) ${row[2]! >= purity ? '✓' : '✗'}` },
      { id: 'age', attr: 3, cmp: '<=', t: age, home: 'email', show: (row) => `age ${row[3]} days (limit ${age}) ${row[3]! <= age ? '✓' : '✗'}` },
    ];
    rankAttr = 3;
    rankDesc = true;
    const cap_ = r.int(2, Math.max(2, Math.min(4, n - 3)));
    select = { kind: 'count', n: cap_ };
    email = [`The refrigerated truck can carry ${cap_} lots this week.`, `Only lots produced within the last ${age} days may be shipped.`];
    policy = [`A lot may be released only if its defect rate (defective units ÷ units in lot) is at most ${tenths(rateT)}%.`, `A lot may be released only if its purity is at least ${tenths(purity)}%.`];
    rankRule = `When more lots qualify than the truck can carry, the oldest lots are shipped first.`;
    valueOf = (row) => row[0]!;
    fmtValue = (v) => num(v);
    unknown = 'n';
  }

  const w: ScreenWorld = {
    skin,
    level,
    names,
    rows,
    conds,
    rankAttr,
    rankDesc,
    select,
    shift,
    correction: null,
    policyTab: level >= 3,
    email,
    policy,
    rankRule,
    valueOf,
    fmtValue,
    unknown,
  };
  // Rang sans égalité (toutes les lignes).
  if (new Set(rows.map((x) => x[rankAttr])).size !== n) return null;
  if (level >= 4 && (level === 5 || r.chance(0.85))) {
    // Correction : une valeur qui fait basculer une condition pour une ligne.
    // (jamais sur la colonne de classement : le rang reste sans égalité).
    const c = r.pick(conds.filter((x) => x.den === undefined && x.attr !== rankAttr));
    const row = r.int(0, n - 1);
    const old = rows[row]![c.attr]!;
    const base = c.t - (c.addShift ? shift : 0);
    const passes = condOk(c, rows[row]!, shift, false);
    // Pas de la colonne : multiples de 5 (montants, %), de 3 (mois), dixièmes (pureté), unités ailleurs.
    const unit = key === 'grants' ? (c.attr === 2 ? 3 : 5) : key === 'scholarships' ? (c.attr === 1 ? 1 : 5) : key === 'venues' ? (c.attr === 0 ? 10 : 1) : 1;
    const step = unit * (key === 'quality' ? r.int(2, 12) : r.int(1, 3));
    const value = c.cmp === '<=' ? (passes ? base + step : base - step) : passes ? base - step : base + step;
    if (value <= 0 || value === old || (key === 'scholarships' && c.attr === 1 && value > 40)) return null;
    w.correction = { row, attr: c.attr, value, old };
  }
  const el = range(n).filter((i) => sOk(w, i));
  if (el.length < 2 || el.length === n) return null;
  if (selected(w).length === 0 || selected(w).length === el.length) return null;
  return w;
}

const colText = (w: ScreenWorld, attr: number, v: number) => {
  const c = w.skin.columns[attr]!;
  return (c.prefix ?? '') + (v / (c.div ?? 1)).toLocaleString('en-US', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals });
};

function screenTabs(w: ScreenWorld): MSRTab[] {
  const s = w.skin;
  const table: MSRTab = {
    id: 'table',
    title: s.table,
    paragraphs: [],
    table: {
      rowHeader: s.rowHeader,
      columns: s.columns.map((c) => ({ label: c.label, decimals: c.decimals, prefix: c.prefix })),
      rowLabels: w.names,
      rows: w.rows.map((row) => row.map((v, k) => v / (s.columns[k]!.div ?? 1))),
    },
  };
  const email = [...w.email];
  if (!w.policyTab) email.push(`Please apply our rules: ${w.policy.join(' ')} ${w.rankRule}`);
  const c = w.correction;
  if (c) {
    const label = s.columns[c.attr]!.label.replace(/ \(.*\)$/, '').toLowerCase();
    email.push(`Correction: the table lists ${w.names[c.row]}'s ${label} as ${colText(w, c.attr, c.old)}, but the correct figure is ${colText(w, c.attr, c.value)}.`);
  }
  const tabs: MSRTab[] = [table, { id: 'email', title: 'Email', meta: [`From: ${s.from}`, `To: ${s.to}`, `Subject: ${s.subject}`], paragraphs: email }];
  if (w.policyTab) tabs.push({ id: 'policy', title: s.policyTitle, paragraphs: [...w.policy, w.rankRule].map((x, i) => `${i + 1}. ${x}`) });
  return tabs;
}

function screenFacts(w: ScreenWorld): string[] {
  const f: string[] = [];
  for (const c of w.conds) {
    if (c.den !== undefined) f.push(`${tenths(c.t)}%`);
    else if (c.attr === 2 && w.skin.key === 'quality') f.push(`${tenths(c.t)}%`);
    else if (w.skin.columns[c.attr]!.div) f.push(tenths(c.t));
    else f.push(String(c.t));
  }
  if (w.select.kind === 'budget') f.push(num(w.select.limit));
  else f.push(String(w.select.n));
  if (w.skin.key === 'staffing') f.push(`${w.shift}-hour`);
  if (w.skin.key === 'venues') f.push(`${w.shift}-day`);
  return f;
}

function screenExplainOk(w: ScreenWorld, i: number): string {
  const row = sRows(w, {})[i]!;
  return `${w.names[i]}: ${w.conds.map((c) => c.show(row, w.shift)).join('; ')}.`;
}

function screenExplainSel(w: ScreenWorld): string {
  const sel = selected(w);
  const rows = sRows(w, {});
  const el = range(w.rows.length).filter((i) => sOk(w, i));
  el.sort((a, b) => (rows[a]![w.rankAttr]! - rows[b]![w.rankAttr]!) * (w.rankDesc ? -1 : 1));
  const s = w.skin;
  const lines = el.map((i) => `${w.names[i]} (${s.columns[w.rankAttr]!.label.toLowerCase()} ${colText(w, w.rankAttr, rows[i]![w.rankAttr]!)})${sel.includes(i) ? ' ✓' : ' —'}`);
  const tail = w.select.kind === 'budget' ? ` Budget ${w.fmtValue(w.select.limit)}: a request that does not fit is skipped.` : ` Only the first ${w.select.n} are selected.`;
  return `Eligible ${s.entities} in ranking order: ${lines.join(', ')}.${tail}`;
}

function screenItems(w: ScreenWorld, r: Rng): Record<string, () => Built<ScreenOpts> | null> {
  const s = w.skin;
  const n = w.rows.length;
  const idx = range(n);
  const reqs = w.policyTab ? 'the email and the policy' : 'the email';

  const pick3 = (truth: (i: number) => boolean): number[] | null => {
    const yes = r.shuffle(idx.filter(truth));
    const no = r.shuffle(idx.filter((i) => !truth(i)));
    if (!yes.length || !no.length) return null;
    const pri = (i: number) => (w.correction?.row === i ? 0 : sOk(w, i) !== sOk(w, i, { strict: true }) ? 1 : 2);
    const third = r.shuffle([...yes.slice(1), ...no.slice(1)]).sort((a, b) => pri(a) - pri(b))[0];
    return third === undefined ? null : r.shuffle([yes[0]!, no[0]!, third]);
  };

  const count = (o: ScreenOpts) => idx.filter((i) => sOk(w, i, o)).length;
  const countItem = (): Built<ScreenOpts> | null => {
    const correct = count({});
    const cands: Array<[number, NamedError]> = [];
    if (w.correction) pushUnique(cands, count({ uncorrected: true }), 'override-missed', correct);
    pushUnique(cands, count({ strict: true }), 'strict-vs-inclusive', correct);
    for (const c of w.conds) pushUnique(cands, count({ ignore: [c.id] }), 'missed-requirement', correct);
    for (const d of [1, -1, 2, -2, 3]) if (correct + d <= n) pushUnique(cands, correct + d, 'miscount', correct);
    if (cands.length < 4) return null;
    const opts: Opt[] = [[correct, null] as [number, NamedError | null], ...cands.slice(0, 4)].map(([v, e]) => ({ label: String(v), key: String(v), sort: v, err: e }));
    const { item, optionKeys } = mcItem('count', `How many of the ${n} ${s.entities} in the table meet all of the requirements in ${reqs}?`, opts, idx.map((i) => screenExplainOk(w, i)).join(' ') + ` Total: ${correct}.`);
    return { item, optionKeys, solve: (o) => String(count(o)) };
  };

  const eligible = (): Built<ScreenOpts> | null => {
    const rows = pick3((i) => sOk(w, i));
    if (!rows) return null;
    const trap = (i: number): NamedError => {
      if (w.correction?.row === i && sOk(w, i) !== sOk(w, i, { uncorrected: true })) return 'override-missed';
      if (sOk(w, i) !== sOk(w, i, { strict: true })) return 'strict-vs-inclusive';
      return sOk(w, i) ? 'wrong-row' : 'missed-requirement';
    };
    const statements = rows.map((i) => ({ text: `${w.names[i]} ${s.eligible}.`, answer: sOk(w, i), trap: trap(i), explanation: screenExplainOk(w, i) }));
    return {
      item: stItem('eligible', 'yes-no', 'For each of the following statements, select Yes if it is true based on the information in the tabs. Otherwise, select No.', statements, statements.map((x) => x.explanation).join(' ')),
      solve: (o) => vec(rows.map((i) => sOk(w, i, o))),
    };
  };

  const isSel = (i: number, o: ScreenOpts) => selected(w, o).includes(i);
  const selectedItem = (): Built<ScreenOpts> | null => {
    const rows = pick3((i) => isSel(i, {}));
    if (!rows) return null;
    const trap = (i: number): NamedError => {
      const v = isSel(i, {});
      if (w.correction?.row === i && isSel(i, { uncorrected: true }) !== v) return 'override-missed';
      if (w.select.kind === 'budget' && isSel(i, { stopRule: true }) !== v) return 'skip-rule';
      if (isSel(i, { reverseRank: true }) !== v) return 'rank-order';
      if (w.conds.some((c) => isSel(i, { ignore: [c.id] }) !== v)) return 'missed-requirement';
      return 'wrong-row';
    };
    const statements = rows.map((i) => ({
      text: `${w.names[i]} ${s.selected}.`,
      answer: isSel(i, {}),
      trap: trap(i),
      explanation: isSel(i, {}) ? `${w.names[i]} is selected.` : sOk(w, i) ? `${w.names[i]} is eligible but not selected.` : `${w.names[i]} is not eligible.`,
    }));
    return {
      item: stItem('selected', 'true-false', 'For each of the following statements, select True if it is true based on the information in the tabs. Otherwise, select False.', statements, screenExplainSel(w)),
      solve: (o) => vec(rows.map((i) => isSel(i, o))),
    };
  };

  const total = (): Built<ScreenOpts> | null => {
    const correct = sValue(w);
    const cands: Array<[number, NamedError]> = [];
    if (w.correction) pushUnique(cands, sValue(w, { uncorrected: true }), 'override-missed', correct);
    if (w.select.kind === 'budget') pushUnique(cands, sValue(w, { stopRule: true }), 'skip-rule', correct);
    pushUnique(cands, sValue(w, { reverseRank: true }), 'rank-order', correct);
    for (const c of w.conds) pushUnique(cands, sValue(w, { ignore: [c.id] }), 'missed-requirement', correct);
    if (w.select.kind === 'count') {
      pushUnique(cands, sValue(w, { nShift: 1 }), 'off-by-one', correct);
      pushUnique(cands, sValue(w, { nShift: -1 }), 'off-by-one', correct);
    }
    pushUnique(cands, sValue(w, { strict: true }), 'strict-vs-inclusive', correct);
    if (cands.length < 4) return null;
    const opts: Opt[] = [[correct, null] as [number, NamedError | null], ...cands.slice(0, 4)].map(([v, e]) => ({ label: w.fmtValue(v), key: String(v), sort: v, err: e }));
    const sel = selected(w);
    const detail = sel.map((i) => `${w.names[i]} ${w.fmtValue(w.valueOf(sRows(w, {})[i]!, w.shift))}`).join(' + ');
    const { item, optionKeys } = mcItem('total', `Based on the information in the tabs, what is the ${s.valueName}?`, opts, `${screenExplainSel(w)} ${detail} = ${w.fmtValue(correct)}.`);
    return { item, optionKeys, solve: (o) => String(sValue(w, o)) };
  };

  const determined = (): Built<ScreenOpts> | null => {
    let dom: number[];
    let text: string;
    let at: (v: number) => ScreenOpts;
    let showV: (v: number) => string;
    if (w.unknown === 'limit' && w.select.kind === 'budget') {
      const b = w.select.limit;
      dom = [...new Set([b - 10 * r.int(2, 6), b, b + 10 * r.int(2, 6)])].filter((x) => x > 0).sort((a, b2) => a - b2);
      const money_ = s.key === 'scholarships' ? 'hundred' : 'thousand';
      text = `Suppose instead that the budget has not been confirmed: it will be ${dom.slice(0, -1).map((v) => `$${num(v)}`).join(', ')} or $${num(dom.at(-1)!)} ${money_}, and all other information is unchanged.`;
      at = (v) => ({ limit: v });
      showV = (v) => (s.key === 'scholarships' ? `$${num(v)} hundred` : `$${num(v)}k`);
    } else if (s.key === 'venues') {
      dom = r.sample([2, 3, 4, 5, 6], r.int(2, 3)).sort((a, b) => a - b);
      text = `Suppose instead that the length of the conference has not been fixed: it will be ${dom.slice(0, -1).join(', ')} or ${dom.at(-1)} days, and all other information is unchanged.`;
      at = (v) => ({ shift: v });
      showV = (v) => `${v} days`;
    } else if (w.unknown === 'shift') {
      dom = r.sample([4, 6, 8, 10, 12], r.int(2, 3)).sort((a, b) => a - b);
      text = `Suppose instead that the length of the shift has not been fixed: it will be ${dom.slice(0, -1).join(', ')} or ${dom.at(-1)} hours, and all other information is unchanged.`;
      at = (v) => ({ shift: v });
      showV = (v) => `${v} h`;
    } else {
      const k = w.select.kind === 'count' ? w.select.n : 2;
      dom = [k, k + 1, k + 2];
      text = `Suppose instead that the truck's capacity has not been confirmed: it will be ${dom[0]}, ${dom[1]} or ${dom[2]} lots, and all other information is unchanged.`;
      at = (v) => ({ n: v });
      showV = (v) => `${v} lots`;
    }
    if (dom.length < 2) return null;
    type Cand = { text: string; val: (o: ScreenOpts) => string; show: (o: ScreenOpts) => string };
    const X = r.pick(idx.filter((i) => sOk(w, i)));
    const Y = r.int(0, n - 1);
    const cands: Cand[] = [
      { text: `Whether ${w.names[X]} ${s.selected}`, val: (o) => String(isSel(X, o)), show: (o) => (isSel(X, o) ? 'yes' : 'no') },
      { text: `Whether ${w.names[Y]} ${s.eligible}`, val: (o) => String(sOk(w, Y, o)), show: (o) => (sOk(w, Y, o) ? 'yes' : 'no') },
      { text: `The number of ${s.entities} selected`, val: (o) => String(selected(w, o).length), show: (o) => String(selected(w, o).length) },
      { text: `The ${s.valueName}`, val: (o) => String(sValue(w, o)), show: (o) => w.fmtValue(sValue(w, o)) },
      { text: `The number of eligible ${s.entities}`, val: (o) => String(count(o)), show: (o) => String(count(o)) },
    ];
    const det = (c: Cand, o: ScreenOpts) => new Set(dom.map((v) => c.val({ ...o, ...at(v) }))).size === 1;
    const can = r.shuffle(cands.filter((c) => det(c, {})));
    const cannot = r.shuffle(cands.filter((c) => !det(c, {})));
    if (!can.length || !cannot.length) return null;
    const third = r.shuffle([...can.slice(1), ...cannot.slice(1)])[0];
    if (!third) return null;
    const chosen = r.shuffle([can[0]!, cannot[0]!, third]);
    const statements = chosen.map((c) => {
      const d = det(c, {});
      return {
        text: c.text,
        answer: d,
        trap: (d ? 'overlooked-invariance' : 'assumed-value') as NamedError,
        explanation: `${dom.map((v) => `${showV(v)}: ${c.show(at(v))}`).join('; ')} → ${d ? 'always the same, so it can be determined' : 'not always the same, so it cannot be determined'}.`,
      };
    });
    return {
      item: stItem(
        'determined',
        'determined',
        `${text} For each of the following, select Can be determined if it can be determined from the information provided. Otherwise, select Cannot be determined.`,
        statements,
        statements.map((x, k) => `${k + 1}. ${x.explanation}`).join(' '),
      ),
      solve: (o) => vec(chosen.map((c) => det(c, o))),
    };
  };

  // --- v2 -----------------------------------------------------------------
  const failures = (i: number, o: ScreenOpts = {}) => w.conds.filter((c) => !sOk(w, i, { ...o, ignore: [...w.conds.filter((x) => x !== c).map((x) => x.id), ...(o.ignore ?? [])] })).length;
  const fails = (): Built<ScreenOpts> | null => {
    const rows = pick3((i) => failures(i) === 1);
    if (!rows) return null;
    const statements = rows.map((i) => ({
      text: `${w.names[i]} fails exactly one of the requirements.`,
      answer: failures(i) === 1,
      trap: (w.correction?.row === i && failures(i, { uncorrected: true }) !== failures(i) ? 'override-missed' : failures(i, { strict: true }) !== failures(i) ? 'strict-vs-inclusive' : 'miscount') as NamedError,
      explanation: `${screenExplainOk(w, i)} Requirements not met: ${failures(i)}.`,
    }));
    return {
      item: stItem('fails', 'yes-no', 'For each of the following statements, select Yes if it is true based on the information in the tabs. Otherwise, select No.', statements, statements.map((x) => x.explanation).join(' ')),
      solve: (o) => vec(rows.map((i) => failures(i, o) === 1)),
    };
  };

  /** Compte parmi 5 options : bonne valeur, étapes ratées, puis valeurs voisines. */
  const countOptions = (correct: number, cands: Array<[number, NamedError]>): Opt[] | null => {
    for (const d of [1, -1, 2, -2, 3, 4]) if (correct + d <= n) pushUnique(cands, correct + d, 'miscount', correct);
    return cands.length < 4 ? null : [[correct, null] as [number, NamedError | null], ...cands.slice(0, 4)].map(([v, e]) => ({ label: String(v), key: String(v), sort: v, err: e }));
  };

  const leftOut = (): Built<ScreenOpts> | null => {
    const at = (o: ScreenOpts) => count(o) - selected(w, o).length;
    const correct = at({});
    const cands: Array<[number, NamedError]> = [];
    if (w.correction) pushUnique(cands, at({ uncorrected: true }), 'override-missed', correct);
    if (w.select.kind === 'budget') pushUnique(cands, at({ stopRule: true }), 'skip-rule', correct);
    pushUnique(cands, n - selected(w).length, 'failed-requirement', correct);
    pushUnique(cands, at({ strict: true }), 'strict-vs-inclusive', correct);
    for (const c of w.conds) pushUnique(cands, at({ ignore: [c.id] }), 'missed-requirement', correct);
    const opts = countOptions(correct, cands);
    if (!opts) return null;
    const { item, optionKeys } = mcItem('left-out', `How many of the ${n} ${s.entities} meet all of the requirements but are not selected?`, opts, `${screenExplainSel(w)} Not selected: ${correct}.`);
    return { item, optionKeys, solve: (o) => String(at(o)) };
  };

  const relax = (): Built<ScreenOpts> | null => {
    const c = w.conds.find((x) => x.home === 'email')!;
    const vals = sRows(w, {}).map((row) => row[c.attr]!);
    const beyond = [...new Set(vals)].filter((v) => v > 0 && (c.cmp === '<=' ? v > c.t : v < c.t));
    if (!beyond.length) return null;
    const t = r.pick(beyond);
    const at = (o: ScreenOpts) => count({ ...o, relaxed: t });
    const correct = at({});
    const cands: Array<[number, NamedError]> = [];
    if (w.correction) pushUnique(cands, at({ uncorrected: true }), 'override-missed', correct);
    pushUnique(cands, count({}), 'rule-ignored', correct);
    pushUnique(cands, at({ strict: true }), 'strict-vs-inclusive', correct);
    for (const x of w.conds) pushUnique(cands, at({ ignore: [x.id] }), 'missed-requirement', correct);
    const opts = countOptions(correct, cands);
    if (!opts) return null;
    const others = w.conds.filter((x) => x !== c);
    const lines = idx.map((i) => {
      const row = sRows(w, {})[i]!;
      return `${w.names[i]}: ${s.columns[c.attr]!.label.replace(/ \(.*\)$/, '').toLowerCase()} ${colText(w, c.attr, row[c.attr]!)} ${condOk(c, row, w.shift, false, t) ? '✓' : '✗'}; ${others.map((x) => x.show(row, w.shift)).join('; ')}.`;
    });
    const { item, optionKeys } = mcItem('relax', `If ${s.relax(t)} were accepted and nothing else changed, how many of the ${n} ${s.entities} would meet all of the requirements?`, opts, `${lines.join(' ')} Total: ${correct}.`);
    return { item, optionKeys, solve: (o) => String(at(o)) };
  };

  const replace = (): Built<ScreenOpts> | null => {
    const out = r.pick(selected(w));
    /** Seule nouvelle ligne retenue quand `out` se retire ; −1 si ce n'est pas un remplacement un pour un. */
    const at = (o: ScreenOpts): number => {
      const before = selected(w, o);
      const after = selected(w, { ...o, drop: out });
      const fresh = after.filter((i) => !before.includes(i));
      return fresh.length === 1 && before.every((i) => i === out || after.includes(i)) ? fresh[0]! : -1;
    };
    const correct = at({});
    if (correct < 0) return null;
    const errs = new Map<number, NamedError>();
    const add = (i: number, e: NamedError) => {
      if (i >= 0 && i !== correct && i !== out && !errs.has(i)) errs.set(i, e);
    };
    if (w.correction) add(at({ uncorrected: true }), 'override-missed');
    add(at({ reverseRank: true }), 'rank-order');
    for (const c of w.conds) add(at({ ignore: [c.id] }), 'missed-requirement');
    add(at({ strict: true }), 'strict-vs-inclusive');
    for (const i of r.shuffle(idx)) if (!selected(w).includes(i)) add(i, sOk(w, i) ? 'rank-order' : 'failed-requirement');
    for (const i of r.shuffle(idx)) add(i, 'wrong-row');
    if (errs.size < 4) return null;
    const opts: Opt[] = [[correct, null] as [number, NamedError | null], ...[...errs.entries()].slice(0, 4)].map(([i, e]) => ({ label: w.names[i]!, key: String(i), sort: i, err: e }));
    const { item, optionKeys } = mcItem('replace', `If ${w.names[out]} withdrew and nothing else changed, which ${s.entity} would be selected in its place?`, opts, `${screenExplainSel(w)} Without ${w.names[out]}, the next one that can be selected is ${w.names[correct]}.`);
    return { item, optionKeys, solve: (o) => String(at(o)) };
  };

  return { count: countItem, eligible, selected: selectedItem, total, determined, fails, 'left-out': leftOut, relax, replace };
}

// ---------------------------------------------------------------------------
// Assemblage, validation, génération
// ---------------------------------------------------------------------------

const PLANS: Record<'offers' | 'screen', Record<number, { must: string[]; pool: string[] }>> = {
  offers: {
    1: { must: [], pool: ['count', 'cost', 'comply'] },
    2: { must: [], pool: ['best', 'cost', 'comply', 'count'] },
    3: { must: [], pool: ['best', 'cost', 'comply', 'count'] },
    4: { must: ['determined'], pool: ['best', 'cost', 'approval', 'comply'] },
    5: { must: ['determined'], pool: ['cost', 'best', 'approval', 'comply'] },
  },
  screen: {
    1: { must: [], pool: ['count', 'eligible', 'selected'] },
    2: { must: [], pool: ['count', 'eligible', 'selected', 'total'] },
    3: { must: [], pool: ['total', 'selected', 'eligible', 'count'] },
    4: { must: ['determined'], pool: ['total', 'selected', 'eligible', 'count'] },
    5: { must: ['determined'], pool: ['total', 'selected', 'eligible', 'count'] },
  },
};

/** v2 : au moins 5 familles par niveau ; l'enchaînement s'allonge avec le niveau. */
export const MSR_PLANS_V2: typeof PLANS = {
  offers: {
    1: { must: [], pool: ['count', 'cost', 'comply', 'fails', 'compare'] },
    2: { must: [], pool: ['best', 'cost', 'comply', 'count', 'fails', 'compare'] },
    3: { must: [], pool: ['best', 'cost', 'compare', 'gap', 'bigger', 'relax', 'fails'] },
    4: { must: ['determined'], pool: ['best', 'approval', 'gap', 'bigger', 'relax', 'compare'] },
    5: { must: ['determined'], pool: ['best', 'approval', 'gap', 'bigger', 'relax'] },
  },
  screen: {
    1: { must: [], pool: ['count', 'eligible', 'selected', 'fails', 'left-out'] },
    2: { must: [], pool: ['count', 'eligible', 'selected', 'fails', 'left-out', 'total'] },
    3: { must: [], pool: ['total', 'selected', 'fails', 'left-out', 'relax', 'replace'] },
    4: { must: ['determined'], pool: ['total', 'selected', 'left-out', 'relax', 'replace'] },
    5: { must: ['determined'], pool: ['total', 'selected', 'relax', 'replace'] },
  },
};

/** Contrôle structurel d'une question (indépendant de son mode de construction). */
export function checkItem(item: MSRItem): string | null {
  if (item.format === 'mc') {
    if (item.options.length !== 5) return '5 options attendues';
    if (new Set(item.options).size !== 5) return 'options en double';
    if (item.answer < 0 || item.errors[item.answer] !== null) return 'bonne réponse mal marquée';
    if (item.errors.filter((e) => e === null).length !== 1) return 'plusieurs bonnes réponses marquées';
    if (item.statements.length) return 'affirmations inattendues';
  } else {
    if (item.statements.length !== 3) return '3 affirmations attendues';
    if (!item.statements.some((s) => s.answer) || !item.statements.some((s) => !s.answer)) return 'affirmations toutes identiques';
    if (new Set(item.statements.map((s) => s.text)).size !== 3) return 'affirmations en double';
  }
  if (!item.prompt || !item.explanation) return 'texte manquant';
  return null;
}

function validateBuilt<O>(built: Built<O>[], base: O, ablations: Array<{ tab: MSRTabId; o: O }>, uncorrected: O | null): string | null {
  for (const b of built) {
    const e = checkItem(b.item);
    if (e) return e;
    const key = b.solve(base);
    if (b.item.format === 'mc') {
      const keys = b.optionKeys!;
      if (new Set(keys).size !== keys.length) return 'clés d’options en double';
      if (keys.filter((k) => k === key).length !== 1 || keys[b.item.answer] !== key) return 'la valeur calculée ne désigne pas une seule option';
    } else if (vec(b.item.statements.map((s) => s.answer)) !== key) return 'affirmations incohérentes avec le calcul';
  }
  // Croisement : au moins 2 questions sur 3 changent quand on ignore un onglet autre que le tableau.
  for (const b of built) b.item.sources = ['table', ...ablations.filter((a) => b.solve(a.o) !== b.solve(base)).map((a) => a.tab)];
  if (built.filter((b) => b.item.sources.length >= 2).length < 2) return 'moins de 2 questions exigent un 2e onglet';
  // Correction du courriel : elle doit compter.
  if (uncorrected && !built.some((b) => b.solve(uncorrected) !== b.solve(base))) return 'correction du courriel sans effet';
  return null;
}

function pickItems<O>(r: Rng, makers: Record<string, () => Built<O> | null>, plan: { must: string[]; pool: string[] }): Built<O>[] | null {
  const out: Built<O>[] = [];
  for (const k of plan.must) {
    const b = makers[k]!();
    if (!b) return null;
    out.push(b);
  }
  for (const k of r.shuffle(plan.pool)) {
    if (out.length >= MSR_SET_SIZE) break;
    const b = makers[k]!();
    if (b) out.push(b);
  }
  return out.length === MSR_SET_SIZE ? r.shuffle(out) : null;
}

export interface MSRSet {
  level: number;
  seed: number;
  context: string;
  family: 'offers' | 'screen';
  tabs: MSRTab[];
  items: MSRItem[];
  /** Nombres que le texte doit contenir (contrôle d'aller-retour). */
  facts: string[];
  /** Valeurs du tableau (unités d'affichage), pour le contrôle d'aller-retour. */
  hasCorrection: boolean;
  version: number;
}

const DIAG: Record<string, number> = {};
const reject = (why: string): null => {
  DIAG[why] = (DIAG[why] ?? 0) + 1;
  return null;
};
export const msrDiagnostics = () => ({ ...DIAG });

export interface MSRGenOptions {
  /** Contrôle par le résolveur indépendant (défaut : oui). Désactivé seulement pour mesurer les désaccords. */
  independent?: boolean;
}

function buildMSRSet(level: number, seed: number): MSRSet | null {
  const r = rng(seed);
  if (r.chance(0.5)) {
    const w = makeOffers(r, level);
    if (!w) return reject('offres : monde');
    const built = pickItems(r, offerItems(w, r), (modelVersion >= 2 ? MSR_PLANS_V2 : PLANS).offers[level]!);
    if (!built) return reject('offres : questions');
    const why = validateBuilt(built, {}, offerAblations(w), w.correction ? { uncorrected: true } : null);
    if (why) return reject(`offres : ${why}`);
    return { level, seed, context: w.skin.context, family: 'offers', tabs: offerTabs(w), items: built.map((b) => b.item), facts: offerFacts(w), hasCorrection: !!w.correction, version: modelVersion };
  }
  const w = makeScreen(r, level);
  if (!w) return reject('sélection : monde');
  const built = pickItems(r, screenItems(w, r), (modelVersion >= 2 ? MSR_PLANS_V2 : PLANS).screen[level]!);
  if (!built) return reject('sélection : questions');
  const why = validateBuilt(built, {}, screenAblations(w), w.correction ? { uncorrected: true } : null);
  if (why) return reject(`sélection : ${why}`);
  return { level, seed, context: w.skin.context, family: 'screen', tabs: screenTabs(w), items: built.map((b) => b.item), facts: screenFacts(w), hasCorrection: !!w.correction, version: modelVersion };
}

/**
 * Un ensemble n'est retenu que si le résolveur indépendant (msr-check.ts), qui relit le texte et les
 * tableaux affichés, retrouve exactement les mêmes réponses aux 3 questions.
 */
export function generateMSRSetOnce(level: number, seed: number, opts: MSRGenOptions = {}): MSRSet | null {
  const set = buildMSRSet(level, seed);
  if (!set || opts.independent === false) return set;
  return checkMSRSet(set.tabs, set.items).ok ? set : reject(`${set.family === 'offers' ? 'offres' : 'sélection'} : désaccord du résolveur indépendant`);
}

/** Ensemble valide à partir d'une graine (essais dérivés si une contrainte échoue) ; `version` 1 pour rejouer une ancienne question. */
export function generateMSRSet(level: number, seed: number, maxTries = 80, opts: MSRGenOptions = {}, version: number = MSR_VERSION): { set: MSRSet; tries: number } | null {
  const before = modelVersion;
  modelVersion = version;
  try {
    for (let k = 0; k < maxTries; k++) {
      const set = generateMSRSetOnce(level, derive(seed, k), opts);
      if (set) return { set, tries: k + 1 };
    }
    return null;
  } finally {
    modelVersion = before;
  }
}

const msrId = (version: number, level: number, seed: number, index: number) => `gen:msr:${version}:${level}:${seed}:${index}`;

export function msrQuestion(set: MSRSet, index: number): MSRQuestion {
  return { kind: 'MSR', id: msrId(set.version, set.level, set.seed, index), level: set.level, seed: set.seed, index, context: set.context, tabs: set.tabs, item: set.items[index]! };
}

/** Libellés des deux réponses d'une affirmation. */
export function msrLabels(format: MSRFormat): [string, string] {
  if (format === 'yes-no') return ['Yes', 'No'];
  if (format === 'true-false') return ['True', 'False'];
  return ['Can be determined', 'Cannot be determined'];
}
