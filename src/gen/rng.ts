// Générateur pseudo-aléatoire à graine (mulberry32) : une même graine redonne exactement la même
// question, ce qui permet de ne stocker que l'identifiant « gen:<modèle>:<version>:<niveau>:<graine> ».

export interface Rng {
  /** Réel dans [0, 1). */
  next(): number;
  /** Entier dans [a, b] (bornes incluses). */
  int(a: number, b: number): number;
  pick<T>(list: readonly T[]): T;
  /** Mélange (copie). */
  shuffle<T>(list: readonly T[]): T[];
  chance(p: number): boolean;
  /** k éléments distincts de list (ordre aléatoire). */
  sample<T>(list: readonly T[], k: number): T[];
}

export function rng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const shuffle = <T,>(list: readonly T[]): T[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(0, i);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  return {
    next,
    int,
    pick: (list) => list[int(0, list.length - 1)]!,
    shuffle,
    chance: (p) => next() < p,
    sample: (list, k) => shuffle(list).slice(0, k),
  };
}

/** Graine 32 bits tirée au hasard (pour une nouvelle question). */
export function freshSeed(): number {
  const c = globalThis.crypto;
  if (c?.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0]!;
  return Math.floor(Math.random() * 4294967296);
}

/** Graines successives dérivées d'une graine (essais après un rejet), sans collision triviale. */
export const derive = (seed: number, k: number): number => (seed + Math.imul(k, 0x9e3779b1)) >>> 0;
