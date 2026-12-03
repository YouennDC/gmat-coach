// Point d'entrée des générateurs : générer, régénérer depuis l'identifiant, corriger, nommer.

import { generateGI, GI_VERSION } from './gi.ts';
import { freshSeed } from './rng.ts';
import { generateTA, TA_VERSION } from './ta.ts';
import type { GenResponse, GenType, GeneratedQuestion } from './types.ts';

export type { GenType, GeneratedQuestion, GenResponse } from './types.ts';

export const GEN_TYPES: GenType[] = ['TA', 'GI'];
export const GEN_LABEL: Record<GenType, string> = { TA: 'Table Analysis', GI: 'Graphics Interpretation' };

export const isGenRef = (ref: string): boolean => ref.startsWith('gen:');

export interface GenRef {
  model: 'ta' | 'gi';
  type: GenType;
  version: number;
  level: number;
  seed: number;
}

export function parseGenRef(ref: string): GenRef | null {
  const m = /^gen:(ta|gi):(\d+):([1-5]):(\d+)$/.exec(ref);
  if (!m) return null;
  return { model: m[1] as 'ta' | 'gi', type: m[1] === 'ta' ? 'TA' : 'GI', version: Number(m[2]), level: Number(m[3]), seed: Number(m[4]) };
}

/** Génère une nouvelle question (graine aléatoire) ; son identifiant permet de la rejouer à l'identique. */
export function generate(type: GenType, level: number, seed: number = freshSeed()): GeneratedQuestion {
  const out = type === 'TA' ? generateTA(level, seed) : generateGI(level, seed);
  if (!out) throw new Error(`Génération impossible (${type}, niveau ${level}, graine ${seed})`);
  return out.q;
}

/**
 * Régénère une question depuis son identifiant. La graine de l'identifiant est celle de l'essai retenu :
 * on la rejoue sans nouvel essai. Une version de modèle différente n'est pas rejouable (signalé).
 */
export function regenerate(ref: string): GeneratedQuestion {
  const g = parseGenRef(ref);
  if (!g) throw new Error(`Identifiant de question générée invalide : ${ref}`);
  const current = g.model === 'ta' ? TA_VERSION : GI_VERSION;
  if (g.version !== current) throw new Error(`Question générée par une version antérieure du modèle (${g.version} ≠ ${current}).`);
  const out = g.type === 'TA' ? generateTA(g.level, g.seed, 1) : generateGI(g.level, g.seed, 1);
  if (!out) throw new Error(`Question non rejouable : ${ref}`);
  return out.q;
}

/** Juste seulement si tout est juste (pas de point partiel en Data Insights). */
export function gradeGenerated(q: GeneratedQuestion, r: GenResponse): boolean {
  if (q.kind === 'TA' && r.kind === 'TA') return q.statements.every((s, i) => r.answers[i] === s.answer);
  if (q.kind === 'GI' && r.kind === 'GI') return q.blanks.every((b, i) => r.answers[i] === b.answer);
  return false;
}

export function isComplete(q: GeneratedQuestion, r: GenResponse | null): boolean {
  if (!r) return false;
  const n = q.kind === 'TA' ? q.statements.length : q.blanks.length;
  return r.answers.length === n && r.answers.every((a) => a !== null && a !== undefined);
}

/** « TA généré · niveau 3 · #k2p9 » */
export function genLabel(ref: string): string {
  const g = parseGenRef(ref);
  if (!g) return ref;
  return `${g.type} généré · niv. ${g.level} · #${g.seed.toString(36).slice(-4)}`;
}
