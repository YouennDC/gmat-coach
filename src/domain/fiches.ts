// Fiches méthode (étape 5a, décisions du 7/12) : lues dans content/fiches-methode-quant.md (contenu original,
// publié avec l'appli), consultables dans Erreurs › Fiches, et révisées en cartes (paquet « Fiches », séparé de
// « Mes règles ») : recto « Quand », verso méthode + piège. Module pur, testé dans tests/fiches.test.ts.

import { addDays, compareLocal, daysBetween, type LocalDate } from './dates.ts';
import type { Card } from './learning.ts';
import type { DrillModule, DrillSpec } from '../gen/drill.ts';

export interface Fiche {
  /** « F01 » … « F23 » (méthode), « C01 » … « C42 » (cours) */
  id: string;
  title: string;
  quand: string;
  /** Lignes de la méthode (texte avec **gras**, puces « - » ou « 1. »). */
  methode: string[];
  exemple: string[];
  piege: string;
  /** Cartes de cours : où relire le cours complet (livre et section). */
  source?: string;
  theme: Theme;
  /** Entraîneur : module et sous-types qui exercent la méthode (absent : pas d'exercice chiffré). */
  drill?: { module: DrillModule; ops: Array<DrillSpec['op']> };
}

export const THEMES = ['Puissances', 'Nombres', 'Restes', 'Derniers chiffres', 'Factorielles', 'Fractions', 'Suites et inégalités', 'Combinatoire', 'Mélanges', 'Tableaux DI', 'Vocabulaire', 'Cours Quant', 'Cours Data Insights', 'Cours Verbal', 'Stratégie'] as const;
export type Theme = (typeof THEMES)[number];

/** Thème et lien vers l'entraîneur de chaque fiche (les sous-types de 5b s'ajouteront ici). */
export const FICHE_META: Record<string, { theme: Theme; drill?: Fiche['drill'] }> = {
  F01: { theme: 'Puissances', drill: { module: 'exp', ops: ['same-base', 'frac-exp'] } },
  F02: { theme: 'Nombres' },
  F03: { theme: 'Nombres', drill: { module: 'num', ops: ['divisors'] } },
  F04: { theme: 'Nombres', drill: { module: 'num', ops: ['gcd', 'lcm'] } },
  F05: { theme: 'Restes' },
  F06: { theme: 'Restes' },
  F07: { theme: 'Restes' },
  F08: { theme: 'Restes' },
  F09: { theme: 'Restes', drill: { module: 'num', ops: ['pow-rem'] } },
  F10: { theme: 'Restes', drill: { module: 'num', ops: ['remainder'] } },
  F11: { theme: 'Derniers chiffres' },
  F12: { theme: 'Derniers chiffres', drill: { module: 'num', ops: ['units-digit'] } },
  F13: { theme: 'Factorielles' },
  F14: { theme: 'Factorielles', drill: { module: 'num', ops: ['zeros'] } },
  F15: { theme: 'Fractions' },
  F16: { theme: 'Fractions' },
  F17: { theme: 'Suites et inégalités' },
  F18: { theme: 'Suites et inégalités' },
  F19: { theme: 'Combinatoire', drill: { module: 'comb', ops: ['committee', 'ncr'] } },
  F20: { theme: 'Mélanges', drill: { module: 'rate', ops: ['mixture'] } },
  F21: { theme: 'Tableaux DI' },
  F22: { theme: 'Tableaux DI' },
  F23: { theme: 'Vocabulaire' },
};

/** Thème des cartes de cours (content/cartes-cours.md), par plage de numéros. */
const courseTheme = (id: string): Theme | null => {
  if (!id.startsWith('C')) return null;
  const n = Number(id.slice(1));
  return n <= 19 ? 'Cours Quant' : n <= 28 ? 'Cours Data Insights' : n <= 41 ? 'Cours Verbal' : 'Stratégie';
};

const FIELD = /^\*\*(Quand|Méthode|Exemples?|Piège|Source)\*\*\s*(\([^)]*\))?\s*:?\s*(.*)$/;

/**
 * Lit le Markdown : une fiche par titre « ## Fnn · Titre », champs **Quand** / **Méthode** / **Exemple(s)** /
 * **Piège** ; les lignes qui suivent un champ lui appartiennent (puces). Sans champ « Méthode » (F23), les lignes
 * qui suivent « Quand » forment la méthode. S'arrête à la première section qui n'est pas une fiche (errata).
 */
export function parseFiches(md: string): Fiche[] {
  const out: Fiche[] = [];
  let cur: { id: string; title: string; fields: Record<string, string[]>; field: string } | null = null;
  const flush = () => {
    if (!cur) return;
    const f = cur.fields;
    const course = courseTheme(cur.id);
    const meta = FICHE_META[cur.id] ?? (course && { theme: course });
    if (!meta) throw new Error(`Fiche ${cur.id} sans thème (FICHE_META)`);
    out.push({
      id: cur.id,
      title: cur.title,
      quand: (f.Quand ?? []).join(' '),
      methode: f['Méthode'] ?? [],
      exemple: f.Exemple ?? [],
      piege: (f['Piège'] ?? []).join(' '),
      ...(f.Source ? { source: f.Source.join(' ') } : {}),
      theme: meta.theme,
      ...(meta.drill ? { drill: meta.drill } : {}),
    });
    cur = null;
  };
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd();
    const h = /^## ([FC]\d{2}) · (.+)$/.exec(line);
    if (h) {
      flush();
      cur = { id: h[1]!, title: h[2]!.trim(), fields: {}, field: '' };
      continue;
    }
    if (/^## /.test(line) || line === '---') {
      flush();
      continue;
    }
    if (!cur || !line.trim()) continue;
    const m = FIELD.exec(line);
    if (m) {
      const name = m[1] === 'Exemples' ? 'Exemple' : m[1]!;
      cur.field = name;
      // « **Méthode** (formule de Legendre) : … » : la précision entre parenthèses fait partie du texte.
      const first = [m[2], m[3]].filter(Boolean).join(' ');
      cur.fields[name] = first ? [first] : [];
      continue;
    }
    // Ligne de continuation (puce) : au champ courant ; après « Quand » sans « Méthode », c'est la méthode.
    const target = cur.field === 'Quand' || !cur.field ? 'Méthode' : cur.field;
    (cur.fields[target] ??= []).push(line);
  }
  flush();
  return out;
}

/** Texte sans accents ni casse, pour la recherche. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Filtre par thème (null : tous) et recherche (tous les mots, dans tout le texte de la fiche). */
export function searchFiches(fiches: Fiche[], query: string, theme: Theme | null): Fiche[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return fiches.filter((f) => {
    if (theme && f.theme !== theme) return false;
    if (!words.length) return true;
    const hay = fold([f.id, f.title, f.quand, ...f.methode, ...f.exemple, f.piege, f.theme].join(' '));
    return words.every((w) => hay.includes(w));
  });
}

// ---------------------------------------------------------------------------
// Paquet « Fiches » : cartes en répétition espacée (mêmes boîtes et intervalles que « Mes règles »)
// ---------------------------------------------------------------------------

/** Nouvelles fiches introduites par jour (hypothèse réglable plus tard) : 23 cartes d'un coup, c'est trop. */
export const NEW_FICHES_PER_DAY = 5;

export const ficheEntryId = (id: string) => `fiche:${id}`;
export const ficheCardId = (id: string) => `card-fiche:${id}`;
export const isFicheCard = (c: Pick<Card, 'entryId'>) => c.entryId.startsWith('fiche:');

export interface FicheCard {
  card: Card;
  fiche: Fiche;
}

/**
 * Cartes dues : les cartes déjà vues à échéance (les plus anciennes d'abord), puis de nouvelles fiches dans
 * l'ordre du fichier, au plus NEW_FICHES_PER_DAY par jour (les fiches vues pour la 1re fois aujourd'hui comptent).
 */
export function ficheCards(fiches: Fiche[], cards: Card[], today: LocalDate, newPerDay = NEW_FICHES_PER_DAY): { due: FicheCard[]; later: FicheCard[]; unseen: number } {
  const byId = new Map(cards.filter(isFicheCard).map((c) => [c.id, c]));
  const seen: FicheCard[] = [];
  const fresh: Fiche[] = [];
  for (const f of fiches) {
    const c = byId.get(ficheCardId(f.id));
    if (c) seen.push({ card: c, fiche: f });
    else fresh.push(f);
  }
  const introducedToday = seen.filter((x) => x.card.introducedOn === today).length;
  const room = Math.max(0, newPerDay - introducedToday);
  const newDue = fresh.slice(0, room).map((f) => ({ fiche: f, card: newFicheCard(f.id, today) }));
  const due = seen
    .filter((x) => compareLocal(x.card.due, today) <= 0)
    .sort((a, b) => compareLocal(a.card.due, b.card.due) || a.card.box - b.card.box || a.fiche.id.localeCompare(b.fiche.id));
  const later = seen.filter((x) => compareLocal(x.card.due, today) > 0).sort((a, b) => compareLocal(a.card.due, b.card.due));
  return { due: [...due, ...newDue], later, unseen: fresh.length - newDue.length };
}

export function newFicheCard(id: string, today: LocalDate): Card {
  return { id: ficheCardId(id), entryId: ficheEntryId(id), box: 1, due: today, reviews: 0, lapses: 0, lastAt: null, updatedAt: '', introducedOn: today };
}

/** Prochaine échéance lisible (« demain », « dans 3 j »). */
export function dueLabel(due: LocalDate, today: LocalDate): string {
  if (compareLocal(due, today) <= 0) return 'aujourd’hui';
  if (due === addDays(today, 1)) return 'demain';
  return `dans ${daysBetween(today, due)} j`;
}
