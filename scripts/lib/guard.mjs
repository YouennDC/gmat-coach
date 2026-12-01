// Garde copyright : vérifie qu'un build ne contient aucune donnée du pack privé.
// Logique pure (pas d'accès disque) pour être testable ; le script copyright-guard.mjs fait les E/S.

/** Noms de fichiers qui ne doivent jamais se retrouver dans le build. */
export const FORBIDDEN_FILE = /(gmat-pack-prive|atelier-gmat|entraineur-gmat|progression-atelier|atelier-gmat-progression|carnet[^/]*\.csv|context_revision)/i;

/** Forme des lignes de corrigé de l'atelier : ["og",620,"CR",… */
export const PACK_ROW = /\[\s*"(og|qr|vr)"\s*,\s*\d{1,3}\s*,\s*"(PS|DS|TPA|RC|CR)"/;

/** Taille des fenêtres de bonnes réponses consécutives recherchées dans le build. */
export const KEY_WINDOW = 20;

/**
 * Extrait les lignes Q du bloc `const D={…}` d'atelier-gmat.html (JSON.parse, jamais eval).
 * @param {string} html
 * @returns {Array<[string, number, string, string, string, string, string, number]>}
 */
export function parseAtelierRows(html) {
  const line = html.split('\n').find((l) => l.startsWith('const D='));
  if (!line) throw new Error('Bloc « const D= » introuvable dans atelier-gmat.html');
  const json = line.replace(/^const D=/, '').replace(/;\s*$/, '');
  const data = JSON.parse(json);
  if (!Array.isArray(data.Q)) throw new Error('Champ Q absent ou invalide');
  return data.Q;
}

/**
 * Marqueurs privés : suites de KEY_WINDOW bonnes réponses consécutives par livre
 * (TPA exclues, sans réponse). Une telle suite n'apparaît pas par hasard dans du code.
 * @param {Array<Array<unknown>>} rows
 * @returns {string[]}
 */
export function keyMarkers(rows) {
  const byBook = new Map();
  for (const r of rows) {
    const [book, n, , , , , key] = r;
    if (typeof key !== 'string' || !/^[A-E]$/.test(key)) continue;
    if (!byBook.has(book)) byBook.set(book, []);
    byBook.get(book).push([n, key]);
  }
  const markers = new Set();
  for (const list of byBook.values()) {
    list.sort((a, b) => a[0] - b[0]);
    const keys = list.map((x) => x[1]).join('');
    for (let i = 0; i + KEY_WINDOW <= keys.length; i += KEY_WINDOW) {
      markers.add(keys.slice(i, i + KEY_WINDOW));
    }
  }
  return [...markers];
}

/**
 * @param {Array<{path: string, content: string}>} files fichiers du build (texte)
 * @param {string[]} markers marqueurs privés (peut être vide si le pack n'est pas disponible)
 * @returns {string[]} problèmes détectés (vide = OK)
 */
export function scanBuild(files, markers = []) {
  const problems = [];
  for (const f of files) {
    if (FORBIDDEN_FILE.test(f.path)) problems.push(`Fichier interdit dans le build : ${f.path}`);
    if (PACK_ROW.test(f.content)) problems.push(`Ligne de corrigé (forme ["og",n,"type"…]) dans ${f.path}`);
    // On compare aussi sans séparateurs, pour attraper "B","D","C"… ou des tableaux.
    const letters = f.content.replace(/[^A-E]/g, '');
    for (const m of markers) {
      if (f.content.includes(m) || letters.includes(m) && containsSpacedSequence(f.content, m)) {
        problems.push(`Suite de ${m.length} bonnes réponses du pack dans ${f.path}`);
        break;
      }
    }
  }
  return problems;
}

/** Cherche la suite m écrite avec des séparateurs courts (ex. "B","D",…). */
function containsSpacedSequence(content, m) {
  const pattern = m.split('').join('[^A-Za-z0-9]{1,4}');
  return new RegExp(pattern).test(content);
}
