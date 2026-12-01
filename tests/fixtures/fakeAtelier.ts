// Données FACTICES de même forme que l'atelier : mêmes plages et mêmes totaux, mais réponses
// tirées par un générateur pseudo-aléatoire et notions inventées. Aucun contenu des livres.
import { RANGES, refId, type BookId } from '../../src/domain/books.ts';
import { buildPack, type Pack } from '../../src/domain/pack.ts';

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export interface FakeAtelier {
  rows: unknown[][];
  passages: Record<string, Array<[number, number]>>;
}

export function fakeAtelier(seed = 42): FakeAtelier {
  const rnd = lcg(seed);
  const rows: unknown[][] = [];
  const passages: Record<string, Array<[number, number]>> = {};
  for (const r of RANGES) {
    for (let n = r.from; n <= r.to; n++) {
      const key = r.type === 'TPA' ? '' : 'ABCDE'[Math.floor(rnd() * 5)]!;
      // Familles tirées au hasard parmi des étiquettes génériques (sans lien avec les vraies questions).
      const fam = ['alg', 'pct', 'nb', 'stat', 'app', 'graph'][Math.floor(rnd() * 6)]!;
      rows.push([r.book, n, r.type, r.diff, `Fake notion ${fam}`, fam, key, 1 + Math.floor(n / 3)]);
    }
    if (r.type === 'RC') {
      // Passages factices de 3 questions (le dernier peut être plus court).
      const list = (passages[r.book] ??= []);
      for (let n = r.from; n <= r.to; n += 3) list.push([n, Math.min(n + 2, r.to)]);
    }
  }
  // Erratum : on met volontairement B pour vérifier que la construction applique E.
  const vr286 = rows.find((x) => x[0] === 'vr' && x[1] === 286)!;
  vr286[6] = 'B';
  return { rows, passages };
}

export function fakePack(seed = 42): Pack {
  const { rows, passages } = fakeAtelier(seed);
  return buildPack({
    rows,
    passages,
    sourceName: 'fake-atelier.html',
    sourceSha256: '0'.repeat(64),
    createdAt: '2026-11-30T20:00:00.000Z',
  }).pack;
}

/** HTML minimal façon atelier (pour tester la lecture du bloc const D=). */
export function fakeAtelierHtml(seed = 42): string {
  const { rows, passages } = fakeAtelier(seed);
  return `<!doctype html><script>\nconst D=${JSON.stringify({ Q: rows, P: passages, errata: {} })};\nconst BOOK={};\n</script>`;
}

export const ref = (b: BookId, n: number) => refId(b, n);

/** Catalogue (forme moteur du plan) tiré du pack factice. */
export function fakeCatalog(seed = 42) {
  return fakePack(seed).questions.map((q) => ({
    id: q.id,
    type: q.type,
    diff: q.diff,
    section: q.section,
    refs: q.refs.map((r) => ({ ref: r.ref, book: r.book, n: r.n, family: r.family, passage: r.passage })),
  }));
}
