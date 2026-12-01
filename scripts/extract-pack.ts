// Extrait le pack privé d'atelier-gmat.html et l'écrit dans import/gmat-pack-prive.json (hors dépôt).
// Usage : npm run pack   (ou : node scripts/extract-pack.ts [source.html] [sortie.json])
// Le fichier source n'est jamais exécuté : seul le bloc `const D={…}` est lu par JSON.parse.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPack, parseAtelierHtml, validatePack, OFFICIAL } from '../src/domain/pack.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2] ?? join(ROOT, 'import', 'atelier-gmat.html');
const out = process.argv[3] ?? join(ROOT, 'import', 'gmat-pack-prive.json');

if (!existsSync(src)) {
  console.error(`Fichier introuvable : ${src}`);
  process.exit(1);
}
if (!out.startsWith(join(ROOT, 'import')) && !process.env.PACK_OUT_ANYWHERE) {
  console.error('Par sécurité, le pack ne s’écrit que dans import/ (ignoré par git).');
  process.exit(1);
}

const html = readFileSync(src, 'utf8');
const sha = createHash('sha256').update(html).digest('hex');
const { rows, passages } = parseAtelierHtml(html);
const { pack, report } = buildPack({
  rows,
  passages,
  sourceName: basename(src),
  sourceSha256: sha,
  createdAt: new Date().toISOString(),
});

console.log(`Source : ${basename(src)} (sha256 ${sha.slice(0, 16)}…)`);
console.log(`Lignes lues : ${report.read}`);
for (const f of report.fixes) console.log(`Correction : ${f}`);
if (report.rejected.length) {
  console.error(`✗ ${report.rejected.length} ligne(s) rejetée(s) :`);
  for (const r of report.rejected.slice(0, 30)) console.error(`  ligne ${r.row}${r.ref ? ` (${r.ref})` : ''} : ${r.reason}`);
  process.exit(1);
}

const check = validatePack(pack, OFFICIAL);
const c = pack.counts;
console.log(
  `Références : ${c.rows} · questions distinctes : ${c.distinct} · avec corrigé : ${c.keyed} · ` +
    `TPA auto-corrigées : ${c.selfGraded} · doublons fusionnés : ${c.duplicatesMerged}`,
);
if (!check.ok) {
  console.error('✗ Contrôle du pack échoué :');
  for (const e of check.errors) console.error(`  ${e}`);
  process.exit(1);
}
for (const q of pack.questions.filter((x) => x.refs.length > 1)) {
  console.log(`Doublon : ${q.refs.map((r) => r.ref).join(' = ')} (une entrée, réponse propre à chaque livre)`);
}
console.log(`Erratum appliqué : ${pack.errata.join(', ') || 'aucun'}`);

const json = JSON.stringify(pack);
writeFileSync(out, json);
console.log(`✓ Pack écrit : ${out}`);
console.log(`  ${(json.length / 1024).toFixed(0)} Ko · sha256 ${createHash('sha256').update(json).digest('hex').slice(0, 16)}…`);
