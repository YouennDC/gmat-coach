// Vérifie que dist/ ne contient aucune donnée du pack privé. Échoue (code 1) sinon.
// Si import/atelier-gmat.html est présent (poste local), on cherche aussi les suites de bonnes réponses.
// En CI (pas de dossier import/), seuls les contrôles génériques s'appliquent.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanBuild, keyMarkers, parseAtelierRows } from './lib/guard.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const ATELIER = join(ROOT, 'import', 'atelier-gmat.html');
const TEXT = new Set(['.js', '.mjs', '.css', '.html', '.json', '.webmanifest', '.svg', '.txt', '.map']);

if (!existsSync(DIST)) {
  console.error('dist/ absent : lance « npm run build » d’abord.');
  process.exit(1);
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = walk(DIST).map((p) => ({
  path: relative(DIST, p),
  content: TEXT.has(extname(p)) ? readFileSync(p, 'utf8') : '',
}));

let markers = [];
if (existsSync(ATELIER)) {
  markers = keyMarkers(parseAtelierRows(readFileSync(ATELIER, 'utf8')));
  console.log(`Pack local trouvé : ${markers.length} suites de bonnes réponses recherchées.`);
} else {
  console.log('Pas de pack local : contrôles génériques seulement.');
}

const problems = scanBuild(files, markers);
console.log(`${files.length} fichiers analysés dans dist/.`);
if (problems.length) {
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}
console.log('✓ Aucune donnée du pack privé dans le build.');
