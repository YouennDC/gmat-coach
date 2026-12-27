import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FICHE_META, THEMES, ficheCards, ficheCardId, newFicheCard, parseFiches, searchFiches, type Fiche } from '../src/domain/fiches';
import { reviewCard } from '../src/domain/learning';
import { DRILL_MODULES } from '../src/gen/drill';
import { generateDrillForOps } from '../src/gen/variants';

const MD = readFileSync('content/fiches-methode-quant.md', 'utf8');
const FICHES = [...parseFiches(MD), ...parseFiches(readFileSync('content/cartes-cours.md', 'utf8'))];
const byId = (id: string) => FICHES.find((f) => f.id === id)!;
const textOf = (f: Fiche) => [f.title, f.quand, ...f.methode, ...f.exemple, f.piege].join('\n');

describe('lecture du fichier des fiches', () => {
  it('23 fiches F01 à F23 et 42 cartes de cours C01 à C42, chacune avec Quand, Méthode et un thème', () => {
    const ids = (p: string, length: number) => Array.from({ length }, (_, i) => `${p}${String(i + 1).padStart(2, '0')}`);
    expect(FICHES.map((f) => f.id)).toEqual([...ids('F', 23), ...ids('C', 42)]);
    for (const f of FICHES) expect(!!f.source, `${f.id} : Source`).toBe(f.id.startsWith('C'));
    for (const f of FICHES) {
      expect(f.quand, `${f.id} : Quand`).not.toBe('');
      expect(f.methode.length, `${f.id} : Méthode`).toBeGreaterThan(0);
      expect(THEMES).toContain(f.theme);
    }
    // Toutes les fiches sauf le vocabulaire ont un exemple et un piège.
    for (const f of FICHES.filter((x) => x.id !== 'F23')) {
      expect(f.exemple.length, `${f.id} : Exemple`).toBeGreaterThan(0);
      expect(f.piege, `${f.id} : Piège`).not.toBe('');
    }
  });

  it('champs bien découpés : puces de méthode, exemples multiples, F23 sans étiquette « Méthode », errata exclus', () => {
    expect(byId('F01').methode).toHaveLength(4);
    expect(byId('F09').exemple).toHaveLength(3);
    expect(byId('F13').exemple[0]).toBe('12^x divise 30! ; 12 = 2² × 3.');
    expect(byId('F23').methode).toHaveLength(5);
    expect(byId('F23').methode[0]).toContain('400 is a multiple of Q');
    expect(MD).toContain('Errata');
    expect(FICHES.some((f) => textOf(f).includes('Errata') || textOf(f).includes('F(3)/G(3)'))).toBe(false);
  });

  it('chaque fiche a sa ligne dans FICHE_META ; chaque lien vers l’entraîneur trouve une question du sous-type', () => {
    expect(Object.keys(FICHE_META).sort()).toEqual(FICHES.filter((f) => f.id.startsWith('F')).map((f) => f.id));
    for (const f of FICHES.filter((x) => x.drill)) {
      const { module, ops } = f.drill!;
      expect(DRILL_MODULES).toContain(module);
      for (const op of ops) {
        const found = [1, 2, 3, 4, 5].some((L) => generateDrillForOps(module, L, [op], 400));
        expect(found, `${f.id} → ${module}/${op}`).toBe(true);
      }
    }
  });
});

describe('recherche et filtre', () => {
  it('sans accents ni casse, tous les mots, dans tout le texte ; filtre par thème', () => {
    expect(searchFiches(FICHES, 'piege', null).length).toBe(0); // « Piège » est une étiquette, pas du texte
    expect(searchFiches(FICHES, 'LEGENDRE', null).map((f) => f.id)).toEqual(['F13']);
    expect(searchFiches(FICHES, 'reste diviseur', null).map((f) => f.id)).toContain('F08');
    expect(searchFiches(FICHES, 'periodique', null).map((f) => f.id)).toEqual(['F04', 'F15']); // F04 : « événements périodiques »
    expect(searchFiches(FICHES, 'decimale finie', null).map((f) => f.id)).toEqual(['F15']);
    expect(searchFiches(FICHES, '', 'Restes').map((f) => f.id)).toEqual(['F05', 'F06', 'F07', 'F08', 'F09', 'F10']);
    expect(searchFiches(FICHES, 'cycle', 'Restes')).toEqual([]);
  });
});

describe('paquet « Fiches » (répétition espacée)', () => {
  const T = '2026-12-08';
  const I = [1, 3, 7, 14, 30];

  it('5 nouvelles fiches par jour, dans l’ordre ; vues aujourd’hui → comptent dans la limite', () => {
    const d0 = ficheCards(FICHES, [], T);
    expect(d0.due.map((x) => x.fiche.id)).toEqual(['F01', 'F02', 'F03', 'F04', 'F05']);
    expect(d0.unseen).toBe(60);
    // Deux révisées aujourd'hui : il reste 3 nouvelles.
    const seen = ['F01', 'F02'].map((id) => reviewCard(newFicheCard(id, T), true, T, I, new Date('2026-12-08T10:00:00Z')));
    const d1 = ficheCards(FICHES, seen, T);
    expect(d1.due.map((x) => x.fiche.id)).toEqual(['F03', 'F04', 'F05']);
    expect(d1.later.map((x) => x.card.id)).toEqual([ficheCardId('F01'), ficheCardId('F02')]);
  });

  it('carte ratée → due de nouveau le lendemain ; les cartes « Mes règles » ne sont pas comptées', () => {
    const ko = reviewCard(newFicheCard('F07', '2026-12-01'), false, '2026-12-07', I, new Date());
    const rule = { id: 'card-log-x', entryId: 'log-x', box: 1, due: '2026-12-01', reviews: 1, lapses: 0, lastAt: null, updatedAt: '' };
    const d = ficheCards(FICHES, [ko, rule], T, 0);
    expect(d.due.map((x) => x.fiche.id)).toEqual(['F07']);
  });
});

// ---------------------------------------------------------------------------
// d. Les exemples des fiches refaits par le code. En cas d'écart : SIGNALER, ne jamais corriger le texte ici.
// ---------------------------------------------------------------------------

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;
const fact = (n: number): bigint => (n <= 1 ? 1n : BigInt(n) * fact(n - 1));
const divisorCount = (n: number) => Array.from({ length: n }, (_, i) => i + 1).filter((d) => n % d === 0).length;
const powMod = (b: number, e: number, m: number) => {
  let r = 1n;
  let x = BigInt(b) % BigInt(m);
  for (let k = e; k > 0; k >>= 1, x = (x * x) % BigInt(m)) if (k & 1) r = (r * x) % BigInt(m);
  return Number(r);
};
const ints = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const sd = (v: number[]) => {
  const m = v.reduce((s, x) => s + x, 0) / v.length;
  return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length);
};
const legendre = (n: number, p: number) => {
  let c = 0;
  for (let q = p; q <= n; q *= p) c += Math.floor(n / q);
  return c;
};
const C = (n: number, k: number) => Number(fact(n) / (fact(k) * fact(n - k)));
/** Longueur de la période de 1/d (d premier avec 10). */
const period = (d: number) => {
  let r = 10 % d;
  let k = 1;
  while (r !== 1) {
    r = (r * 10) % d;
    k++;
  }
  return k;
};

/** Chaque contrôle : la fiche, un passage du texte (preuve que l'on contrôle bien ce qui est écrit), la valeur écrite, le calcul. */
const CHECKS: Array<{ fiche: string; quote: string; written: unknown; computed: () => unknown }> = [
  // (n/d)^(−k) = (d/n)^k, en entiers exacts.
  { fiche: 'F01', quote: '(1/3)^(−2) = 3² = 9', written: 9, computed: () => (3 / 1) ** 2 },
  { fiche: 'F02', quote: 'n² + n = impair + impair = pair', written: true, computed: () => [-7, -1, 1, 3, 5, 99].every((n) => (n * n + n) % 2 === 0) },
  { fiche: 'F03', quote: '360 = 2³ × 3² × 5 → 4 × 3 × 2 = 24', written: 24, computed: () => divisorCount(360) },
  { fiche: 'F04', quote: 'PGCD = 2 × 3 = 6', written: 6, computed: () => gcd(18, 30) },
  { fiche: 'F04', quote: 'PPCM = 2 × 3² × 5 = 90', written: 90, computed: () => lcm(18, 30) },
  { fiche: 'F05', quote: '17 ÷ 4 reste 1', written: 17, computed: () => Array.from({ length: 100 }, (_, n) => n).find((n) => n % 7 === 3 && n % 4 === 1) },
  { fiche: 'F05', quote: 'Solutions : 17 + 28k', written: 28, computed: () => lcm(4, 7) },
  { fiche: 'F06', quote: 'PPCM = 36 → 38', written: 38, computed: () => Array.from({ length: 200 }, (_, n) => n).find((n) => n > 2 && n % 4 === 2 && n % 6 === 2 && n % 9 === 2) },
  { fiche: 'F06', quote: 'Ex. diviseur 8 → reste 3', written: 3, computed: () => (8 * 7 - 5) % 8 },
  { fiche: 'F07', quote: 'reste **6**', written: 6, computed: () => Number((fact(14) + 50n) % 11n) },
  { fiche: 'F08', quote: 'reste = 47 − 30 = **17**', written: [17], computed: () => [...new Set([0, 1, 2, 3, 7].map((p) => (90 * p + 47) % 30))] },
  { fiche: 'F08', quote: '7 si p pair, 37 si p impair', written: [7, 37, 7, 37], computed: () => [0, 1, 2, 3].map((p) => (30 * p + 7) % 60) },
  { fiche: 'F09', quote: '3^100 ÷ 8', written: 1, computed: () => powMod(3, 100, 8) },
  { fiche: 'F09', quote: '−4 + 9 = **5**', written: 5, computed: () => powMod(2, 41, 9) },
  { fiche: 'F09', quote: '70 ÷ 17 → 2, donc 70^60 ≡ 2^60', written: [2, true], computed: () => [70 % 17, powMod(70, 60, 17) === powMod(2, 60, 17)] },
  { fiche: 'F10', quote: '321 ÷ 8 = 40 reste **1**', written: 1, computed: () => 7654321 % 8 },
  { fiche: 'F11', quote: '47 × 83 × 26', written: 6, computed: () => (47 * 83 * 26) % 10 },
  { fiche: 'F12', quote: '37^82', written: 9, computed: () => powMod(37, 82, 10) },
  { fiche: 'F13', quote: '15 + 7 + 3 + 1 = 26', written: 26, computed: () => legendre(30, 2) },
  { fiche: 'F13', quote: '10 + 3 + 1 = 14', written: 14, computed: () => legendre(30, 3) },
  { fiche: 'F13', quote: 'x = min(13, 14) = **13**', written: 13, computed: () => { let x = 0; while (fact(30) % 12n ** BigInt(x + 1) === 0n) x++; return x; } },
  { fiche: 'F14', quote: '25! → 5 + 1 = **6** zéros', written: 6, computed: () => /0*$/.exec(fact(25).toString())![0].length },
  { fiche: 'F15', quote: '21/120 = 7/40', written: [7, 40, 0.175], computed: () => [21 / gcd(21, 120), 120 / gcd(21, 120), 21 / 120] },
  { fiche: 'F15', quote: '1/7 a une période de 6, 1/11 de 2, 1/13 de 6, 1/17 de 16', written: [6, 2, 6, 16], computed: () => [7, 11, 13, 17].map(period) },
  { fiche: 'F16', quote: '5 × 11 = 55 ; 8 × 7 = 56 → 5/8 < 7/11', written: true, computed: () => 5 / 8 < 7 / 11 },
  { fiche: 'F17', quote: 't₆ = 1/4 × 1/32 = 1/128 ≈ 0,0078', written: [1 / 128, 0.0078], computed: () => [(1 / 4) * Math.pow(1 / 2, 5), Math.round((1 / 128) * 10000) / 10000] },
  { fiche: 'F18', quote: '−15 < xy < 10', written: [-15, 10], computed: () => { const p = [-3, 2].flatMap((x) => [-1, 5].map((y) => x * y)); return [Math.min(...p), Math.max(...p)]; } },
  { fiche: 'F19', quote: 'C(10,3) − C(6,3) = 120 − 20 = **100**', written: [120, 20, 100], computed: () => [C(10, 3), C(6, 3), C(10, 3) - C(6, 3)] },
  { fiche: 'F20', quote: '20 : 10 = **2 : 1**', written: [2, 30], computed: () => [(50 - 30) / (30 - 20), (2 * 20 + 1 * 50) / 3] },
  { fiche: 'F21', quote: '6 × 1 = **6**', written: 6, computed: () => [1, 2, 3].reduce((s, r) => s + [-1, 2].reduce((t, c) => t + r * c, 0), 0) },
  { fiche: 'F22', quote: 'AB = 3, BE = 4, AE = 7 → oui', written: true, computed: () => 3 + 4 === 7 },
  // Cartes de cours (C) : exemples chiffrés.
  { fiche: 'C01', quote: 'x = 8 ou x = −2', written: [-2, 8], computed: () => ints(-50, 50).filter((x) => Math.abs(x - 3) === 5) },
  { fiche: 'C02', quote: 'n = 7', written: [7], computed: () => ints(-50, 50).filter((n) => 2 * n - 4 === 10) },
  { fiche: 'C03', quote: 'x = 7, y = 3', written: [7], computed: () => ints(-50, 50).filter((x) => x - (10 - x) === 4) },
  { fiche: 'C04', quote: 'x = 2 ou x = 3', written: [2, 3], computed: () => ints(-50, 50).filter((x) => x * x - 5 * x + 6 === 0) },
  { fiche: 'C05', quote: '−2x < 6 → x > −3', written: true, computed: () => ints(-50, 50).every((x) => -2 * x < 6 === x > -3) },
  { fiche: 'C06', quote: 'f(−2) = 4 + 6 = 10', written: 10, computed: () => (-2) ** 2 - 3 * -2 },
  { fiche: 'C07', quote: 'y = 3x − 1', written: [2, 11], computed: () => [3 * 1 - 1, 3 * 4 - 1] },
  { fiche: 'C08', quote: '15 et 25', written: [15, 25], computed: () => [(40 / 8) * 3, (40 / 8) * 5] },
  { fiche: 'C09', quote: '1,2 × 0,8 = 0,96', written: 96, computed: () => (12 * 8) },
  { fiche: 'C10', quote: 'simple → 1 200 ; composé annuel → 1 210', written: [1200, 1210], computed: () => [1000 + 2 * 100, (1000 * 11 * 11) / 100] },
  { fiche: 'C11', quote: '120 ÷ 3 = 40 km/h', written: 40, computed: () => 120 / (60 / 30 + 60 / 60) },
  { fiche: 'C12', quote: '18 ÷ 9 = 2 h', written: 2, computed: () => (6 * 3) / (6 + 3) },
  { fiche: 'C13', quote: 'médiane 4,5 ; moyenne 5 ; étendue 7', written: [4.5, 5, 7], computed: () => [(4 + 5) / 2, (2 + 9 + 4 + 5) / 4, 9 - 2] },
  { fiche: 'C14', quote: '1, 5, 9 et 11, 15, 19 : même écart type', written: true, computed: () => sd([1, 5, 9]) === sd([11, 15, 19]) },
  { fiche: 'C15', quote: '30 + 25 + 5 − 50 = 10', written: 10, computed: () => 30 + 25 + 5 - 50 },
  { fiche: 'C16', quote: '5 × 4 = 20 ; équipe de 2 → 10', written: [20, 10], computed: () => [5 * 4, C(5, 2)] },
  { fiche: 'C17', quote: '1 − 1/8 = 7/8', written: 7, computed: () => ints(0, 7).filter((x) => x !== 0).length },
  { fiche: 'C18', quote: 'exact : 20 247', written: 20247, computed: () => 397 * 51 },
  { fiche: 'C19', quote: '20 × 21 ÷ 2 = 210', written: 210, computed: () => ints(1, 20).reduce((s, x) => s + x, 0) },
  { fiche: 'C24', quote: '0,5 × 0,4 = 0,2', written: 0.2, computed: () => 0.5 * 0.4 },
  { fiche: 'C25', quote: 'médiane 3, moyenne 10', written: [3, 10], computed: () => [[1, 2, 3, 4, 40][2], (1 + 2 + 3 + 4 + 40) / 5] },
  { fiche: 'C28', quote: 'y = 4, x = 8', written: [4], computed: () => ints(-50, 50).filter((y) => 2 * y + y === 12) },
  { fiche: 'C42', quote: 'il doit rester 30 min', written: 30, computed: () => 45 - (45 / 21) * 7 },
];

// Errata (fin du fichier, non affichés) : chiffres recalculés aussi.
const ERRATA: Array<{ quote: string; written: unknown; computed: () => unknown }> = [
  { quote: '9! / 36 = 10 080', written: 10080, computed: () => Number(fact(9) / 36n) },
  { quote: 'la réponse est 2⁵', written: 5, computed: () => { let n = 10080, k = 0; while (n % 2 === 0) { n /= 2; k++; } return k; } },
  { quote: '13/390 = 1/30', written: [1, 30], computed: () => [13 / gcd(13, 390), 390 / gcd(13, 390)] },
  { quote: 'je trouve 60 pour les deux derniers chiffres', written: 60, computed: () => Number((267n * 873n * 670n * 653n * 596n) % 100n) },
  { quote: 'Dernier chiffre non nul de 12!', written: 6, computed: () => Number(/([1-9])0*$/.exec(fact(12).toString())![1]) },
  { quote: '9/10 est **supérieur** à 7/9 (81 > 70)', written: [true, 81, 70], computed: () => [9 / 10 > 7 / 9, 9 * 9, 10 * 7] },
];

describe('d. exemples des fiches refaits par le code (écart → à signaler, jamais corrigé ici)', () => {
  it('chaque exemple chiffré des fiches est juste', () => {
    const problems: string[] = [];
    for (const c of CHECKS) {
      const f = byId(c.fiche);
      if (!textOf(f).includes(c.quote)) problems.push(`${c.fiche} : passage introuvable « ${c.quote} » (le texte a changé ?)`);
      const got = c.computed();
      if (JSON.stringify(got) !== JSON.stringify(c.written)) problems.push(`${c.fiche} « ${c.quote} » : écrit ${JSON.stringify(c.written)}, calculé ${JSON.stringify(got)}`);
    }
    expect(problems).toEqual([]);
  });

  it('chaque fiche avec un exemple chiffré est contrôlée', () => {
    const checked = new Set(CHECKS.map((c) => c.fiche));
    expect(FICHES.filter((f) => f.id !== 'F23' && !f.id.startsWith('C') && !checked.has(f.id)).map((f) => f.id)).toEqual([]);
  });

  it('errata chiffrés justes', () => {
    const problems: string[] = [];
    for (const e of ERRATA) {
      if (!MD.includes(e.quote)) problems.push(`errata : passage introuvable « ${e.quote} »`);
      const got = e.computed();
      if (JSON.stringify(got) !== JSON.stringify(e.written)) problems.push(`errata « ${e.quote} » : écrit ${JSON.stringify(e.written)}, calculé ${JSON.stringify(got)}`);
    }
    expect(problems).toEqual([]);
  });
});
