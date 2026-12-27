// Résolveur indépendant MSR (V2.1b, décision du 3/12).
//
// Il ne connaît que ce que voit l'utilisateur : les tableaux et le texte des onglets, l'énoncé, les options
// et les affirmations. Il relit ce texte (phrases-types), reconstruit les règles, recalcule chaque réponse
// avec son propre code, et la compare à celle du générateur. Il n'importe AUCUNE fonction de calcul du
// générateur (seulement des types). Une question n'est montrée que si les deux concordent.

import type { MSRItem, MSRTab, MSRTable } from './types.ts';

export interface CheckResult {
  ok: boolean;
  /** Désaccords ou textes illisibles, un par question concernée. */
  issues: string[];
}

class Unreadable extends Error {}

const n = (s: string) => Number(s.replace(/[$,\s]/g, '').replace(/thousand$/, ''));
const cents = (s: string) => Math.round(Number(s.replace(/[$,]/g, '')) * 100);
const need = (m: RegExpExecArray | null, what: string): RegExpExecArray => {
  if (!m) throw new Unreadable(`illisible : ${what}`);
  return m;
};
const col = (t: MSRTable, re: RegExp, what: string): number => {
  const i = t.columns.findIndex((c) => re.test(c.label));
  if (i < 0) throw new Unreadable(`colonne introuvable : ${what}`);
  return i;
};
const rowOf = (t: MSRTable, name: string): number => {
  const i = t.rowLabels.indexOf(name);
  if (i < 0) throw new Unreadable(`ligne introuvable : ${name}`);
  return i;
};

/** Correction annoncée dans le courriel : « the table lists X's <colonne> as A, but the correct figure is B ». */
function readCorrection(email: string, t: MSRTable): { row: number; col: number; value: string } | null {
  const m = /Correction: the table lists (.+?)'s (.+?) as (.+?), but the correct figure is (.+?)\.(?:\s|$)/.exec(email);
  if (!m) return null;
  const label = m[2]!.toLowerCase();
  const c = t.columns.findIndex((x) => {
    const l = x.label.toLowerCase().replace(/ \(.*\)$/, '');
    return l === label || label.includes(l) || l.includes(label);
  });
  if (c < 0) throw new Unreadable(`colonne corrigée introuvable : ${m[2]}`);
  return { row: rowOf(t, m[1]!), col: c, value: m[4]! };
}

// ---------------------------------------------------------------------------
// Achats (devis)
// ---------------------------------------------------------------------------

interface Quote {
  name: string;
  price: number; // cents
  min: number;
  days: number;
  rating: number; // dixièmes
}

function solveQuotes(t: MSRTable, email: string, rules: string, items: MSRItem[]): string[] {
  const cP = col(t, /price/i, 'prix');
  const cM = col(t, /^minimum/i, 'minimum');
  const cD = col(t, /\(days\)/, 'jours');
  const cR = col(t, /\(1–5\)/, 'note');
  const quotes: Quote[] = t.rowLabels.map((name, i) => ({
    name,
    price: Math.round(t.rows[i]![cP]! * 100),
    min: t.rows[i]![cM]!,
    days: t.rows[i]![cD]!,
    rating: Math.round(t.rows[i]![cR]! * 10),
  }));
  const corr = readCorrection(email, t);
  if (corr) {
    const q = quotes[corr.row]!;
    if (corr.col === cP) q.price = cents(corr.value);
    else if (corr.col === cD) q.days = n(corr.value.replace(/ days$/, ''));
    else if (corr.col === cR) q.rating = Math.round(Number(corr.value) * 10);
    else q.min = n(corr.value);
  }
  const qty = n(need(/(\d[\d,]*)/.exec(email), 'quantité')[1]!);
  const deadline = Number(need(/within (\d+) days/.exec(email), 'délai')[1]);
  const all = `${email} ${rules}`;
  const minRating = Math.round(Number(need(/of at least (\d+\.\d) may be used/.exec(all), 'note minimale')[1]) * 10);
  const minRule = /must meet the .+?'s minimum/.test(all);
  const tiers: Array<{ at: number; pct: number }> = [];
  const two = /(\d+)% for orders of at least ([\d,]+) \w+, or (\d+)% for orders of at least ([\d,]+) \w+/.exec(all);
  const one = /Orders of at least ([\d,]+) \w+ receive a (\d+)% discount on the entire order/.exec(all);
  if (two) tiers.push({ pct: Number(two[1]), at: n(two[2]!) }, { pct: Number(two[3]), at: n(two[4]!) });
  else if (one) tiers.push({ at: n(one[1]!), pct: Number(one[2]) });
  const feeM = /less than (\$[\d,.]+), a handling fee of (\$[\d,.]+) is added/.exec(all);
  const fee = feeM ? { below: cents(feeM[1]!), amount: cents(feeM[2]!) } : null;
  const apM = /total of more than (\$[\d,.]+), including any fee, must be approved/.exec(all);
  const approval = apM ? cents(apM[1]!) : null;

  // Seule la plus forte remise applicable compte (« Only one discount applies »).
  const pct = (q: number) => tiers.reduce((best, t) => (q >= t.at && t.pct > best ? t.pct : best), 0);
  const afterDiscount = (x: Quote, q: number) => (x.price * q * (100 - pct(q))) / 100;
  const hasFee = (x: Quote, q: number) => fee !== null && afterDiscount(x, q) < fee.below;
  const total = (x: Quote, q: number) => afterDiscount(x, q) + (hasFee(x, q) ? fee!.amount : 0);
  const meets = (x: Quote, q: number, limit = deadline) => x.days <= limit && x.rating >= minRating && (!minRule || x.min <= q);
  const approvalNeeded = (x: Quote, q: number) => approval !== null && total(x, q) > approval;
  const byName = (s: string) => quotes[rowOf(t, s)]!;

  return items.map((it) => {
    const p = it.prompt;
    let m: RegExpExecArray | null;
    if ((m = /^If the order of ([\d,]+) \w+ is placed with (.+), what will be its total cost\?$/.exec(p))) {
      const v = total(byName(m[2]!), n(m[1]!));
      return mcIndex(it, (label) => cents(label) === v, `coût ${v / 100}`);
    }
    if (/^Which .+ meets all of the requirements .+ at the lowest total cost/.test(p)) {
      const ok = quotes.filter((x) => meets(x, qty));
      if (!ok.length) throw new Unreadable('aucune offre conforme');
      const min = Math.min(...ok.map((x) => total(x, qty)));
      const best = ok.filter((x) => total(x, qty) === min);
      if (best.length !== 1) return 'ambigu (égalité)';
      return mcIndex(it, (label) => label === best[0]!.name, best[0]!.name);
    }
    if ((m = /^How many of the (\d+) .+ in the table meet all of the requirements/.exec(p))) {
      const c = quotes.filter((x) => meets(x, qty)).length;
      return mcIndex(it, (label) => Number(label) === c, String(c));
    }
    // v2 : écart de coût, quantité modifiée, délai assoupli.
    if ((m = /^How much more would this order cost with (.+) than with (.+)\?$/.exec(p))) {
      const v = total(byName(m[1]!), qty) - total(byName(m[2]!), qty);
      return mcIndex(it, (label) => cents(label) === v, `écart ${v / 100}`);
    }
    if ((m = /^If the order were increased to ([\d,]+) \w+ and placed with (.+), what would be its total cost\?$/.exec(p))) {
      const v = total(byName(m[2]!), n(m[1]!));
      return mcIndex(it, (label) => cents(label) === v, `coût ${v / 100}`);
    }
    if ((m = /^If the time limit in the email were (\d+) days instead of (\d+) and nothing else changed, how many/.exec(p))) {
      if (Number(m[2]) !== deadline) return 'délai rappelé incorrect';
      const limit = Number(m[1]);
      const c = quotes.filter((x) => meets(x, qty, limit)).length;
      return mcIndex(it, (label) => Number(label) === c, String(c));
    }
    if (/^Suppose instead that the quantity has not been fixed/.test(p)) {
      const d = need(/multiple of 10 from ([\d,]+) to ([\d,]+) \w+, inclusive/.exec(p), 'domaine');
      const dom: number[] = [];
      for (let v = n(d[1]!); v <= n(d[2]!); v += 10) dom.push(v);
      return vec(
        it.statements.map((s) => {
          const f = quoteUnknown(s.text, byName, { pct, total, meets, approvalNeeded, hasFee });
          return new Set(dom.map(f)).size === 1;
        }),
      );
    }
    return vec(
      it.statements.map((s) => {
        let k: RegExpExecArray | null;
        if ((k = /^(.+) meets all of the requirements for this order\.$/.exec(s.text))) return meets(byName(k[1]!), qty);
        if ((k = /^An order of ([\d,]+) \w+ placed with (.+) would need approval from .+\.$/.exec(s.text))) return approvalNeeded(byName(k[2]!), n(k[1]!));
        if ((k = /^This order would cost less with (.+) than with (.+)\.$/.exec(s.text))) return total(byName(k[1]!), qty) < total(byName(k[2]!), qty);
        if ((k = /^(.+) fails exactly one of the requirements for this order\.$/.exec(s.text))) {
          const x = byName(k[1]!);
          return [x.days > deadline, x.rating < minRating, minRule && x.min > qty].filter(Boolean).length === 1;
        }
        throw new Unreadable(`affirmation illisible : ${s.text}`);
      }),
    );
  });
}

function quoteUnknown(
  text: string,
  byName: (s: string) => Quote,
  f: {
    pct: (q: number) => number;
    total: (x: Quote, q: number) => number;
    meets: (x: Quote, q: number) => boolean;
    approvalNeeded: (x: Quote, q: number) => boolean;
    hasFee: (x: Quote, q: number) => boolean;
  },
): (q: number) => string {
  let k: RegExpExecArray | null;
  if (text === 'The percent discount that will apply to the order') return (q) => String(f.pct(q));
  if ((k = /^Whether the order will meet (.+)'s minimum$/.exec(text))) {
    const x = byName(k[1]!);
    return (q) => String(x.min <= q);
  }
  if ((k = /^Whether (.+) will meet all of the requirements for the order$/.exec(text))) {
    const x = byName(k[1]!);
    return (q) => String(f.meets(x, q));
  }
  if ((k = /^The total cost if the order is placed with (.+)$/.exec(text))) {
    const x = byName(k[1]!);
    return (q) => String(f.total(x, q));
  }
  if ((k = /^Whether an order placed with (.+) will need approval from .+$/.exec(text))) {
    const x = byName(k[1]!);
    return (q) => String(f.approvalNeeded(x, q));
  }
  if ((k = /^Whether a handling fee will be added if the order is placed with (.+)$/.exec(text))) {
    const x = byName(k[1]!);
    return (q) => String(f.hasFee(x, q));
  }
  throw new Unreadable(`affirmation illisible : ${text}`);
}

// ---------------------------------------------------------------------------
// Sélection (subventions, planning, contrôle qualité)
// ---------------------------------------------------------------------------

interface Selection {
  entities: string;
  eligiblePhrase: string;
  selectedPhrase: string;
  valueName: string;
  /** Admissible pour une valeur donnée de l'inconnue (durée du créneau, le cas échéant). */
  ok: (i: number, u: Unknown) => boolean;
  /** Nombre de conditions non remplies. */
  failures: (i: number) => number;
  /** Ordre de classement des lignes (toutes). */
  order: number[];
  pick: (eligible: number[], u: Unknown) => number[];
  value: (i: number, u: Unknown) => number;
  parseLabel: (label: string) => number;
  /** Lecture du domaine de l'inconnue dans un énoncé « Suppose instead … ». */
  domain: (prompt: string) => Unknown[];
}

/** Conditions non remplies. */
const tally = (...met: boolean[]) => met.filter((x) => !x).length;

interface Unknown {
  budget?: number;
  shift?: number;
  capacity?: number;
  /** Nouveau seuil de la condition donnée dans le courriel. */
  relaxed?: number;
}

function readSelection(t: MSRTable, email: string, rules: string): Selection {
  const all = `${email} ${rules}`;
  const corr = readCorrection(email, t);
  const cell = (i: number, c: number, div = 1) => {
    if (corr && corr.row === i && corr.col === c) return Math.round(n(corr.value) * div);
    return Math.round(t.rows[i]![c]! * div);
  };
  const rows = t.rowLabels.map((_, i) => i);
  const numbers = (s: string) => [...s.matchAll(/\$?(\d[\d,]*)/g)].map((m) => n(m[1]!));

  if (t.columns.some((c) => /^Request/.test(c.label))) {
    const cReq = col(t, /^Request/, 'demande');
    const cShare = col(t, /^Cost share/, 'part');
    const cMonths = col(t, /^Duration/, 'durée');
    const cScore = col(t, /^Review score/, 'score');
    const budget = n(need(/total budget of \$([\d,]+) thousand/.exec(all), 'budget')[1]!);
    const months = Number(need(/completed within (\d+) months/.exec(all), 'mois')[1]);
    const capReq = n(need(/request at most \$([\d,]+) thousand/.exec(all), 'plafond')[1]!);
    const share = Number(need(/at least (\d+)% of the project cost/.exec(all), 'part minimale')[1]);
    need(/in order of review score, highest first/.exec(all), 'classement');
    const skip = /it is skipped and the next project is considered/.test(all);
    return {
      entities: 'projects',
      eligiblePhrase: 'is eligible for funding',
      selectedPhrase: 'receives funding',
      valueName: 'total amount awarded',
      ok: (i, u) => cell(i, cReq) <= capReq && cell(i, cShare) >= share && cell(i, cMonths) <= (u.relaxed ?? months),
      failures: (i) => tally(cell(i, cReq) <= capReq, cell(i, cShare) >= share, cell(i, cMonths) <= months),
      order: [...rows].sort((a, b) => cell(b, cScore) - cell(a, cScore)),
      pick: (el, u) => {
        let left = u.budget ?? budget;
        const out: number[] = [];
        for (const i of el) {
          if (cell(i, cReq) <= left) {
            out.push(i);
            left -= cell(i, cReq);
          } else if (!skip) break;
        }
        return out;
      },
      value: (i) => cell(i, cReq),
      parseLabel: (s) => n(s.replace(/ thousand$/, '')),
      domain: (p) => numbers(need(/it will be (.+?) thousand/.exec(p), 'domaine budget')[1]!).map((b) => ({ budget: b })),
    };
  }
  if (t.columns.some((c) => /^Award requested/.test(c.label))) {
    const cReq = col(t, /^Award requested/, 'demande');
    const cGrade = col(t, /^Grade average/, 'moyenne');
    const cHours = col(t, /^Volunteer hours/, 'bénévolat');
    const cScore = col(t, /^Essay score/, 'score');
    const budget = n(need(/grant a total of \$([\d,]+) hundred/.exec(all), 'fonds')[1]!);
    const hours = Number(need(/at least (\d+) volunteer hours/.exec(all), 'heures')[1]);
    const capReq = n(need(/request at most \$([\d,]+) hundred/.exec(all), 'plafond')[1]!);
    const grade10 = Math.round(Number(need(/grade average of at least (\d\.\d)/.exec(all), 'moyenne minimale')[1]) * 10);
    need(/in order of essay score, highest first/.exec(all), 'classement');
    const skip = /it is skipped and the next applicant is considered/.test(all);
    return {
      entities: 'applicants',
      eligiblePhrase: 'qualifies for a scholarship',
      selectedPhrase: 'receives a scholarship',
      valueName: 'total amount granted',
      ok: (i, u) => cell(i, cReq) <= capReq && cell(i, cGrade, 10) >= grade10 && cell(i, cHours) >= (u.relaxed ?? hours),
      failures: (i) => tally(cell(i, cReq) <= capReq, cell(i, cGrade, 10) >= grade10, cell(i, cHours) >= hours),
      order: [...rows].sort((a, b) => cell(b, cScore) - cell(a, cScore)),
      pick: (el, u) => {
        let left = u.budget ?? budget;
        const out: number[] = [];
        for (const i of el) {
          if (cell(i, cReq) <= left) {
            out.push(i);
            left -= cell(i, cReq);
          } else if (!skip) break;
        }
        return out;
      },
      value: (i) => cell(i, cReq),
      parseLabel: (s) => n(s.replace(/ hundred$/, '')),
      domain: (p) => numbers(need(/it will be (.+?) hundred/.exec(p), 'domaine budget')[1]!).map((b) => ({ budget: b })),
    };
  }
  if (t.columns.some((c) => /^Daily rate/.test(c.label))) {
    const cSeats = col(t, /^Seats/, 'places');
    const cKm = col(t, /^Distance/, 'distance');
    const cRate = col(t, /^Daily rate/, 'tarif');
    const cScore = col(t, /^Visitor score/, 'score');
    const m = need(/We need (\d+) venues for a (\d+)-day conference/.exec(all), 'besoin');
    const count = Number(m[1]);
    const days = Number(m[2]);
    const seats = Number(need(/at least (\d+) seats/.exec(all), 'places')[1]);
    const km10 = Math.round(Number(need(/at most (\d+\.\d) km from the station/.exec(all), 'distance')[1]) * 10);
    const score = Number(need(/visitor score of at least (\d+)/.exec(all), 'score')[1]);
    need(/lowest daily rates are rented/.exec(all), 'classement');
    return {
      entities: 'venues',
      eligiblePhrase: 'meets all of the venue requirements',
      selectedPhrase: 'is rented for the conference',
      valueName: 'total rent for the conference',
      ok: (i, u) => cell(i, cSeats) >= (u.relaxed ?? seats) && cell(i, cKm, 10) <= km10 && cell(i, cScore) >= score,
      failures: (i) => tally(cell(i, cSeats) >= seats, cell(i, cKm, 10) <= km10, cell(i, cScore) >= score),
      order: [...rows].sort((a, b) => cell(a, cRate) - cell(b, cRate)),
      pick: (el) => el.slice(0, count),
      value: (i, u) => cell(i, cRate) * (u.shift ?? days),
      parseLabel: (s) => n(s),
      domain: (p) => numbers(need(/it will be (.+?) days/.exec(p), 'domaine durée')[1]!).map((d) => ({ shift: d })),
    };
  }
  if (t.columns.some((c) => /^Hours already scheduled/.test(c.label))) {
    const cH = col(t, /^Hours already/, 'heures');
    const cC = col(t, /^Certification/, 'certification');
    const cRate = col(t, /^Hourly rate/, 'taux');
    const cY = col(t, /^Years/, 'ancienneté');
    const m = need(/We need (\d+) nurses for an? (\d+)-hour shift/.exec(all), 'besoin');
    const count = Number(m[1]);
    const shift = Number(m[2]);
    const cert = Number(need(/certification level (\d+) or higher/.exec(all), 'certification')[1]);
    const maxH = Number(need(/more than (\d+) hours in a week, including any extra shift/.exec(all), 'plafond')[1]);
    const years = Number(need(/at least (\d+) years of experience/.exec(all), 'ancienneté')[1]);
    need(/fewest hours already scheduled/.exec(all), 'classement');
    return {
      entities: 'nurses',
      eligiblePhrase: 'is eligible for the shift',
      selectedPhrase: 'is assigned to the shift',
      valueName: 'total pay for the shift',
      ok: (i, u) => cell(i, cH) + (u.shift ?? shift) <= maxH && cell(i, cC) >= (u.relaxed ?? cert) && cell(i, cY) >= years,
      failures: (i) => tally(cell(i, cH) + shift <= maxH, cell(i, cC) >= cert, cell(i, cY) >= years),
      order: [...rows].sort((a, b) => cell(a, cH) - cell(b, cH)),
      pick: (el) => el.slice(0, count),
      value: (i, u) => cell(i, cRate) * (u.shift ?? shift),
      parseLabel: (s) => n(s),
      domain: (p) => numbers(need(/it will be (.+?) hours/.exec(p), 'domaine créneau')[1]!).map((s) => ({ shift: s })),
    };
  }
  if (t.columns.some((c) => /^Units in lot/.test(c.label))) {
    const cU = col(t, /^Units in lot/, 'unités');
    const cD = col(t, /^Defective/, 'défauts');
    const cP = col(t, /^Purity/, 'pureté');
    const cA = col(t, /^Age/, 'âge');
    const cap = Number(need(/can carry (\d+) lots/.exec(all), 'capacité')[1]);
    const age = Number(need(/within the last (\d+) days/.exec(all), 'âge')[1]);
    const rate10 = Math.round(Number(need(/defect rate .*?is at most (\d+(?:\.\d+)?)%/.exec(all), 'taux de défauts')[1]) * 10);
    const purity10 = Math.round(Number(need(/purity is at least (\d+\.\d)%/.exec(all), 'pureté')[1]) * 10);
    need(/oldest lots are shipped first/.exec(all), 'classement');
    return {
      entities: 'lots',
      eligiblePhrase: 'meets the release standards',
      selectedPhrase: 'is shipped this week',
      valueName: 'total number of units shipped',
      // Taux ≤ r % ⇔ défauts × 1000 ≤ (10 r) × unités : comparaison exacte en entiers.
      ok: (i, u) => cell(i, cD) * 1000 <= rate10 * cell(i, cU) && cell(i, cP, 10) >= purity10 && cell(i, cA) <= (u.relaxed ?? age),
      failures: (i) => tally(cell(i, cD) * 1000 <= rate10 * cell(i, cU), cell(i, cP, 10) >= purity10, cell(i, cA) <= age),
      order: [...rows].sort((a, b) => cell(b, cA) - cell(a, cA)),
      pick: (el, u) => el.slice(0, u.capacity ?? cap),
      value: (i) => cell(i, cU),
      parseLabel: (s) => n(s),
      domain: (p) => numbers(need(/it will be (.+?) lots/.exec(p), 'domaine capacité')[1]!).map((c) => ({ capacity: c })),
    };
  }
  throw new Unreadable('tableau non reconnu');
}

function solveSelection(t: MSRTable, email: string, rules: string, items: MSRItem[]): string[] {
  const s = readSelection(t, email, rules);
  const eligible = (u: Unknown) => s.order.filter((i) => s.ok(i, u));
  const chosen = (u: Unknown) => s.pick(eligible(u), u);
  const total = (u: Unknown) => chosen(u).reduce((sum, i) => sum + s.value(i, u), 0);
  const name = (x: string) => rowOf(t, x);
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const eligRe = new RegExp(`^(.+) ${esc(s.eligiblePhrase)}$`);
  const selRe = new RegExp(`^(.+) ${esc(s.selectedPhrase)}$`);

  return items.map((it) => {
    const p = it.prompt;
    // v2 : condition assouplie, remplaçant, conformes mais non retenus.
    let k: RegExpExecArray | null;
    if ((k = /^If \D*?(\d+)\D* were accepted and nothing else changed, how many of the/.exec(p))) {
      const c = eligible({ relaxed: Number(k[1]) }).length;
      return mcIndex(it, (label) => Number(label) === c, String(c));
    }
    if (/meet all of the requirements but are not selected\?$/.test(p)) {
      const c = eligible({}).length - chosen({}).length;
      return mcIndex(it, (label) => Number(label) === c, String(c));
    }
    if ((k = /^If (.+) withdrew and nothing else changed, which .+ would be selected in its place\?$/.exec(p))) {
      const gone = name(k[1]!);
      const before = chosen({});
      const after = s.pick(eligible({}).filter((i) => i !== gone), {});
      const fresh = after.filter((i) => !before.includes(i));
      if (!before.includes(gone) || fresh.length !== 1 || before.some((i) => i !== gone && !after.includes(i))) return 'remplacement ambigu';
      return mcIndex(it, (label) => name(label) === fresh[0], t.rowLabels[fresh[0]!]!);
    }
    if (/^How many of the \d+ .+ in the table meet all of the requirements/.test(p)) {
      const c = eligible({}).length;
      return mcIndex(it, (label) => Number(label) === c, String(c));
    }
    if (p === `Based on the information in the tabs, what is the ${s.valueName}?`) {
      const v = total({});
      return mcIndex(it, (label) => s.parseLabel(label) === v, String(v));
    }
    if (/^Suppose instead that/.test(p)) {
      const dom = s.domain(p);
      if (dom.length < 2) throw new Unreadable('domaine trop petit');
      return vec(
        it.statements.map((st) => {
          const x = st.text;
          let k: RegExpExecArray | null;
          let f: (u: Unknown) => string;
          if ((k = /^Whether (.+)$/.exec(x)) && selRe.test(k[1]!)) {
            const i = name(selRe.exec(k[1]!)![1]!);
            f = (u) => String(chosen(u).includes(i));
          } else if ((k = /^Whether (.+)$/.exec(x)) && eligRe.test(k[1]!)) {
            const i = name(eligRe.exec(k[1]!)![1]!);
            f = (u) => String(s.ok(i, u));
          } else if (x === `The number of ${s.entities} selected`) f = (u) => String(chosen(u).length);
          else if (x === `The ${s.valueName}`) f = (u) => String(total(u));
          else if (x === `The number of eligible ${s.entities}`) f = (u) => String(eligible(u).length);
          else throw new Unreadable(`affirmation illisible : ${x}`);
          return new Set(dom.map(f)).size === 1;
        }),
      );
    }
    return vec(
      it.statements.map((st) => {
        const x = st.text.replace(/\.$/, '');
        const f = /^(.+) fails exactly one of the requirements$/.exec(x);
        if (f) return s.failures(name(f[1]!)) === 1;
        const e = eligRe.exec(x);
        if (e) return s.ok(name(e[1]!), {});
        const c = selRe.exec(x);
        if (c) return chosen({}).includes(name(c[1]!));
        throw new Unreadable(`affirmation illisible : ${st.text}`);
      }),
    );
  });
}

// ---------------------------------------------------------------------------
// Comparaison avec les réponses du générateur
// ---------------------------------------------------------------------------

const vec = (b: boolean[]) => b.map((x) => (x ? '1' : '0')).join('');

/** Indice de l'unique option qui correspond à la valeur recalculée (sinon un message de désaccord). */
function mcIndex(it: MSRItem, match: (label: string) => boolean, shown: string): string {
  const hits = it.options.map((o, k) => (match(o) ? k : -1)).filter((k) => k >= 0);
  if (hits.length !== 1) return `aucune option unique pour ${shown} (${hits.length} trouvée(s))`;
  return `#${hits[0]}`;
}

const expected = (it: MSRItem) => (it.format === 'mc' ? `#${it.answer}` : vec(it.statements.map((s) => s.answer)));

/** Recalcule chaque réponse depuis le texte affiché et la compare à celle du générateur. */
export function checkMSRSet(tabs: MSRTab[], items: MSRItem[]): CheckResult {
  const table = tabs.find((t) => t.id === 'table')?.table;
  const email = (tabs.find((t) => t.id === 'email')?.paragraphs ?? []).join(' ');
  const rules = (tabs.find((t) => t.id === 'policy')?.paragraphs ?? []).join(' ');
  if (!table) return { ok: false, issues: ['onglet Table absent'] };
  let got: string[];
  try {
    got = /price/i.test(table.columns[0]?.label ?? '') ? solveQuotes(table, email, rules, items) : solveSelection(table, email, rules, items);
  } catch (e) {
    return { ok: false, issues: [e instanceof Error ? e.message : String(e)] };
  }
  const issues = items.flatMap((it, k) =>
    got[k] === expected(it) ? [] : [`Q${k + 1} [${it.kind}] générateur ${expected(it)} ≠ résolveur indépendant ${got[k]} — ${it.prompt.slice(0, 90)}`],
  );
  return { ok: issues.length === 0, issues };
}
