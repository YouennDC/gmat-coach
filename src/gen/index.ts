// Point d'entrée des générateurs : générer, régénérer depuis l'identifiant, corriger, nommer.

import { DS_SUPPORTED_VERSIONS, DS_VERSION, generateDS } from './ds.ts';
import { generateGI, GI_SUPPORTED_VERSIONS, GI_VERSION } from './gi4.ts';
import { generateMSRSet, msrQuestion, MSR_SET_SIZE, MSR_SUPPORTED_VERSIONS, MSR_VERSION, type MSRSet } from './msr.ts';
import { freshSeed } from './rng.ts';
import { generateTA, TA_SUPPORTED_VERSIONS, TA_VERSION } from './ta2.ts';
import { generateTPA, TPA_SUPPORTED_VERSIONS, TPA_VERSION } from './tpa.ts';
import type { GenModel, GenResponse, GenType, GeneratedQuestion } from './types.ts';

export type { GenType, GeneratedQuestion, GenResponse } from './types.ts';

export const GEN_TYPES: GenType[] = ['TA', 'GI', 'MSR', 'DS', 'TPA'];
export const GEN_LABEL: Record<GenType, string> = { TA: 'Table Analysis', GI: 'Graphics Interpretation', MSR: 'Multi-Source Reasoning', DS: 'Data Sufficiency', TPA: 'Two-Part Analysis' };
const VERSION: Record<GenModel, number> = { ta: TA_VERSION, gi: GI_VERSION, msr: MSR_VERSION, ds: DS_VERSION, tpa: TPA_VERSION };

export const isGenRef = (ref: string): boolean => ref.startsWith('gen:');

export interface GenRef {
  model: GenModel;
  type: GenType;
  version: number;
  level: number;
  seed: number;
  /** MSR : rang de la question dans son ensemble (0–2). */
  index?: number;
}

export function parseGenRef(ref: string): GenRef | null {
  const m = /^gen:(ta|gi|msr|ds|tpa):(\d+):([1-5]):(\d+)(?::([0-2]))?$/.exec(ref);
  if (!m) return null;
  const model = m[1] as GenModel;
  if ((model === 'msr') !== (m[5] !== undefined)) return null; // rang obligatoire pour MSR, interdit sinon
  return {
    model,
    type: model.toUpperCase() as GenType,
    version: Number(m[2]),
    level: Number(m[3]),
    seed: Number(m[4]),
    ...(m[5] !== undefined ? { index: Number(m[5]) } : {}),
  };
}

/** Générateurs de questions seules (hors ensembles MSR). */
const SINGLE = { TA: generateTA, GI: generateGI, DS: generateDS, TPA: generateTPA };

/** Génère une nouvelle question (graine aléatoire) ; son identifiant permet de la rejouer. */
export function generate(type: GenType, level: number, seed: number = freshSeed()): GeneratedQuestion {
  if (type === 'MSR') return msrQuestion(newSet(level, seed), 0);
  const out = SINGLE[type](level, seed);
  if (!out) throw new Error(`Génération impossible (${type}, niveau ${level}, graine ${seed})`);
  return out.q;
}

function newSet(level: number, seed: number): MSRSet {
  const out = generateMSRSet(level, seed);
  if (!out) throw new Error(`Génération impossible (MSR, niveau ${level}, graine ${seed})`);
  return out.set;
}

/** Les 3 identifiants d'un nouvel ensemble MSR (questions jouées à la suite). */
export function generateMSRRefs(level: number, seed: number = freshSeed()): string[] {
  return refsOf(newSet(level, seed));
}
const refsOf = (set: MSRSet) => Array.from({ length: MSR_SET_SIZE }, (_, k) => msrQuestion(set, k).id);

// Les 3 questions d'un ensemble partagent ses onglets : on garde le dernier ensemble régénéré.
let lastSet: { key: string; set: MSRSet } | null = null;

/**
 * Régénère une question depuis son identifiant. La graine de l'identifiant est celle de l'essai retenu :
 * on la rejoue sans nouvel essai. Une version de modèle différente n'est pas rejouable (signalé).
 */
export function regenerate(ref: string): GeneratedQuestion {
  const g = parseGenRef(ref);
  if (!g) throw new Error(`Identifiant de question générée invalide : ${ref}`);
  const current = VERSION[g.model];
  // Les anciennes versions de chaque modèle restent rejouables à l'identique.
  const supported = { ta: TA_SUPPORTED_VERSIONS, gi: GI_SUPPORTED_VERSIONS, msr: MSR_SUPPORTED_VERSIONS, ds: DS_SUPPORTED_VERSIONS, tpa: TPA_SUPPORTED_VERSIONS }[g.model];
  if (!supported.includes(g.version)) throw new Error(`Question générée par une version antérieure du modèle (${g.version} ≠ ${current}).`);
  if (g.type === 'MSR') {
    const key = `${g.version}:${g.level}:${g.seed}`;
    if (lastSet?.key !== key) {
      const out = generateMSRSet(g.level, g.seed, 1, {}, g.version);
      if (!out) throw new Error(`Question non rejouable : ${ref}`);
      lastSet = { key, set: out.set };
    }
    return msrQuestion(lastSet.set, g.index!);
  }
  const out = SINGLE[g.type](g.level, g.seed, 1, g.version);
  if (!out) throw new Error(`Question non rejouable : ${ref}`);
  return out.q;
}

/** Répartition d'une séance générée : ensembles MSR (3 questions) et questions seules (TA, GI, DS, TPA). */
export function generatedSplit(types: GenType[], count: number): { sets: number; singles: number; total: number } {
  const others = types.filter((t) => t !== 'MSR').length;
  if (!types.includes('MSR')) return { sets: 0, singles: count, total: count };
  const sets = others ? Math.max(1, Math.round(count / types.length / MSR_SET_SIZE)) : Math.ceil(count / MSR_SET_SIZE);
  const singles = others ? Math.max(0, count - sets * MSR_SET_SIZE) : 0;
  return { sets, singles, total: singles + sets * MSR_SET_SIZE };
}

/** Ce qui donne l'impression de déjà-vu : le scénario et les familles de questions. */
function tagsOf(q: GeneratedQuestion): string[] {
  if (q.kind === 'TA') return [q.context, ...q.statements.map((s) => s.family ?? s.spec.op)];
  if (q.kind === 'GI') return [q.context, q.chart.type, ...q.blanks.map((b) => b.family ?? b.spec.op)];
  if (q.kind === 'DS') return [q.context];
  return [q.context];
}

/**
 * Identifiants d'une séance générée : `count` questions, types en alternance. Avec MSR, des ensembles
 * de 3 questions (environ une part égale, au moins un ensemble) répartis entre les autres questions ;
 * MSR seul : ensembles complets (arrondi au multiple de 3 supérieur). Vendredi : 1 ensemble + 7 TA/GI.
 */
export function composeGenerated(types: GenType[], count: number, levelOf: (t: GenType) => number, seed: () => number = freshSeed): string[] {
  const others = types.filter((t) => t !== 'MSR');
  const { sets, singles } = generatedSplit(types, count);
  // Rotation : une question ne reprend ni le scénario ni les familles des deux précédentes du même type.
  const recent = new Map<GenType, string[][]>();
  const one = Array.from({ length: singles }, (_, i) => {
    const type = others[i % others.length]!;
    const last = (recent.get(type) ?? []).slice(-2).flat();
    let best: { id: string; tags: string[]; seen: number } | null = null;
    for (let k = 0; k < 8 && best?.seen !== 0; k++) {
      const q = generate(type, levelOf(type), seed());
      const tags = tagsOf(q);
      const seen = tags.filter((t) => last.includes(t)).length;
      if (!best || seen < best.seen) best = { id: q.id, tags, seen };
    }
    recent.set(type, [...(recent.get(type) ?? []), best!.tags]);
    return best!.id;
  });
  let lastContext = '';
  const groups = Array.from({ length: sets }, () => {
    let set = newSet(levelOf('MSR'), seed());
    for (let k = 0; k < 4 && set.context === lastContext; k++) set = newSet(levelOf('MSR'), seed());
    lastContext = set.context;
    return refsOf(set);
  });
  // Ensembles répartis régulièrement entre les questions seules.
  const out: string[] = [];
  let g = 0;
  one.forEach((ref, i) => {
    while (g < sets && Math.round(((g + 1) * one.length) / (sets + 1)) === i) out.push(...groups[g++]!);
    out.push(ref);
  });
  while (g < sets) out.push(...groups[g++]!);
  return out;
}

/** Juste seulement si tout est juste (pas de point partiel en Data Insights). */
export function gradeGenerated(q: GeneratedQuestion, r: GenResponse): boolean {
  if (q.kind === 'TA' && r.kind === 'TA') return q.statements.every((s, i) => r.answers[i] === s.answer);
  if (q.kind === 'GI' && r.kind === 'GI') return q.blanks.every((b, i) => r.answers[i] === b.answer);
  if (q.kind === 'MSR' && r.kind === 'MSR') {
    const it = q.item;
    return it.format === 'mc' ? r.answers.length === 1 && r.answers[0] === it.answer : it.statements.every((s, i) => r.answers[i] === s.answer);
  }
  if (q.kind === 'DS' && r.kind === 'DS') return r.answers[0] === q.answer;
  if (q.kind === 'TPA' && r.kind === 'TPA') return q.answers.every((a, i) => r.answers[i] === a);
  return false;
}

/** Nombre de réponses attendues (affirmations, menus, ou 1 pour un choix multiple). */
export function partsOf(q: GeneratedQuestion): number {
  if (q.kind === 'TA') return q.statements.length;
  if (q.kind === 'GI') return q.blanks.length;
  if (q.kind === 'DS') return 1;
  if (q.kind === 'TPA') return 2;
  return q.item.format === 'mc' ? 1 : q.item.statements.length;
}

/** Nombre de parties justes (affichage « 2/3 justes »). */
export function partsRight(q: GeneratedQuestion, r: GenResponse): number {
  if (q.kind === 'TA') return q.statements.filter((s, i) => r.answers[i] === s.answer).length;
  if (q.kind === 'GI') return q.blanks.filter((b, i) => r.answers[i] === b.answer).length;
  if (q.kind === 'DS') return r.answers[0] === q.answer ? 1 : 0;
  if (q.kind === 'TPA') return q.answers.filter((a, i) => r.answers[i] === a).length;
  if (q.item.format === 'mc') return r.answers[0] === q.item.answer ? 1 : 0;
  return q.item.statements.filter((s, i) => r.answers[i] === s.answer).length;
}

export function isComplete(q: GeneratedQuestion, r: GenResponse | null): boolean {
  if (!r || r.kind !== q.kind) return false;
  return r.answers.length === partsOf(q) && r.answers.every((a) => a !== null && a !== undefined);
}

/** « TA généré · niveau 3 · #k2p9 » */
export function genLabel(ref: string): string {
  const g = parseGenRef(ref);
  if (!g) return ref;
  return `${g.type} généré · niv. ${g.level} · #${g.seed.toString(36).slice(-4)}${g.index !== undefined ? ` · q${g.index + 1}/3` : ''}`;
}
