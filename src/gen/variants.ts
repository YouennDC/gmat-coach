// Variantes qui ciblent le piège précis (V2.3, note du 3/12), pas seulement la notion.
// Principe : tirer des graines jusqu'à obtenir une question qui contient ce piège ; l'identifiant (graine
// comprise) suffit ensuite à la rejouer : rien n'est stocké.

import { generateDrill, type DrillModule, type DrillQuestion, type DrillSpec } from './drill.ts';
import { generateMSRSet, msrQuestion } from './msr.ts';
import { freshSeed } from './rng.ts';
import { generate } from './index.ts';
import type { GenResponse, GenType, GeneratedQuestion, NamedError } from './types.ts';
import type { Trap } from '../domain/log.ts';

/** Pièges présents dans une question (affirmation piégée, ou mauvaise option liée à une erreur nommée). */
export function trapsOf(q: GeneratedQuestion): Set<NamedError> {
  const s = new Set<NamedError>();
  if (q.kind === 'TA') {
    for (const st of q.statements) s.add(st.trap);
  } else if (q.kind === 'GI') {
    for (const b of q.blanks) for (const e of b.errors) if (e) s.add(e);
  } else if (q.kind === 'DS') {
    for (const e of q.errors) if (e) s.add(e);
  } else if (q.kind === 'TPA') {
    for (const e of q.errors.flat()) if (e) s.add(e);
  } else {
    for (const e of q.item.errors) if (e) s.add(e);
    for (const st of q.item.statements) s.add(st.trap);
  }
  return s;
}

/** Erreurs nommées dans lesquelles je suis tombé (réponses fausses seulement). */
export function chosenErrors(q: GeneratedQuestion, r: GenResponse | undefined | null): NamedError[] {
  if (!r) return [];
  const out: NamedError[] = [];
  if (q.kind === 'TA' && r.kind === 'TA') q.statements.forEach((st, i) => r.answers[i] !== st.answer && out.push(st.trap));
  if (q.kind === 'GI' && r.kind === 'GI')
    q.blanks.forEach((b, i) => {
      const a = r.answers[i];
      if (a !== null && a !== undefined && a !== b.answer && b.errors[a]) out.push(b.errors[a]!);
    });
  if (q.kind === 'MSR' && r.kind === 'MSR') {
    const it = q.item;
    if (it.format === 'mc') {
      const a = r.answers[0];
      if (typeof a === 'number' && a !== it.answer && it.errors[a]) out.push(it.errors[a]!);
    } else it.statements.forEach((st, i) => r.answers[i] !== st.answer && out.push(st.trap));
  }
  if (q.kind === 'DS' && r.kind === 'DS') {
    const a = r.answers[0];
    if (typeof a === 'number' && q.errors[a]) out.push(q.errors[a]!);
  }
  if (q.kind === 'TPA' && r.kind === 'TPA')
    q.errors.forEach((errs, i) => {
      const a = r.answers[i];
      if (typeof a === 'number' && errs[a]) out.push(errs[a]!);
    });
  return [...new Set(out)];
}

/**
 * Nouvelle question du même générateur et du même niveau qui contient le piège voulu. MSR : l'ensemble
 * entier (3 questions). Renvoie les identifiants à jouer, ou [] si le piège n'apparaît pas en `maxTries` essais.
 */
export function generateWithTrap(type: GenType, level: number, trap: NamedError, maxTries = 400, seed: () => number = freshSeed): string[] {
  for (let k = 0; k < maxTries; k++) {
    if (type === 'MSR') {
      const g = generateMSRSet(level, seed());
      if (!g) continue;
      const qs = [0, 1, 2].map((i) => msrQuestion(g.set, i));
      if (qs.some((q) => trapsOf(q).has(trap))) return qs.map((q) => q.id);
      continue;
    }
    const q = generate(type, level, seed());
    if (trapsOf(q).has(trap)) return [q.id];
  }
  return [];
}

/** Question de l'entraîneur d'un sous-type imposé (spec.op), même module et même niveau. */
export function generateDrillForOps(module: DrillModule, level: number, ops: Array<DrillSpec['op']>, maxTries = 400, seed: () => number = freshSeed): DrillQuestion | null {
  for (let k = 0; k < maxTries; k++) {
    const q = generateDrill(module, level, seed());
    if (q && ops.includes(q.spec.op)) return q;
  }
  return null;
}

/** Pièges du carnet (étiquetés à la main) → variante possible. */
export type TrapVariant =
  | { kind: 'drill'; modules: DrillModule[]; ops: Array<DrillSpec['op']>; label: string }
  | { kind: 'gen'; type: GenType; minLevel: number; traps: NamedError[]; label: string }
  | { kind: 'none'; reason: string };

export const TRAP_VARIANTS: Record<Trap, TrapVariant> = {
  'pct-of-vs-change': { kind: 'drill', modules: ['pct', 'frac'], ops: ['change', 'reverse', 'pct-of'], label: 'variation en %, pourcentage inverse, pourcentage d’un nombre' },
  'neg-zero-nonint': { kind: 'drill', modules: ['alg'], ops: ['linear', 'abs', 'quad'], label: 'équations, valeur absolue, second degré (solutions négatives ou nulles)' },
  // « units » rétabli par la correction du générateur GI (v2, 4/12).
  'gi-axes': { kind: 'gen', type: 'GI', minLevel: 3, traps: ['baseline', 'units', 'misread-scale'], label: 'graphiques à axe ne partant pas de zéro, unités (milliers), lecture d’échelle' },
  'ds-reuse-1': { kind: 'none', reason: 'pas de générateur DS (2.1c reportée)' },
  'tpa-same-answer': { kind: 'none', reason: 'pas de générateur TPA (2.1c reportée)' },
  'cr-conclusion': { kind: 'none', reason: 'CR : génération par IA en V3' },
  'rc-extreme': { kind: 'none', reason: 'RC : génération par IA en V3' },
  other: { kind: 'none', reason: 'piège libre : pas de variante automatique' },
};
