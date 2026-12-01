import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { fakePack } from '../tests/fixtures/fakeAtelier';

const at = (iso: string) => new Date(iso);
const FAKE = fakePack();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const keyOf = (n: number) => FAKE.questions.find((q) => q.id === `og:${n}`)!.refs[0]!.key!;
const wrong = (k: string) => 'ABCDE'.replace(k, '')[0]!;
const HEADER = 'Date,Livre,N°,Section,Type,Notion,Résultat,Cause,Temps (min),Ce qui a cassé,Correction / règle,J+3 fait,J+10 fait';

async function freshDevice(browser: Browser, deviceOpts: object) {
  const ctx = await browser.newContext(deviceOpts);
  // Pas de feuille de partage dans les tests : on force le téléchargement (vérifiable).
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
  });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(at('2026-12-12T18:00:00+01:00'));
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(FAKE)) });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
  return { ctx, page };
}

async function playErrors(page: Page) {
  await page.goto('./#/seance');
  await page.getByTestId('range-input').fill('620-622');
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  for (const n of [620, 621, 622]) {
    await expect(page.getByTestId('q-ref')).toHaveText(`OG ${n}`);
    await page.locator('.answers').getByRole('button', { name: n === 622 ? keyOf(n) : wrong(keyOf(n)), exact: true }).tap();
    await page.getByRole('button', { name: 'Valider' }).tap();
  }
  await expect(page.getByTestId('results')).toBeVisible();
}

async function enterMock(page: Page, n: number, total: string) {
  await page.goto('./#/plus');
  const form = page.getByTestId('mock-form');
  if (!(await form.evaluate((e) => (e as HTMLDetailsElement).open))) await form.locator('summary').tap();
  await form.getByRole('button', { name: `Mock ${n}`, exact: true }).tap();
  await form.getByTestId('mock-date').fill('2026-12-12');
  for (const [k, v] of [['mock-total', total], ['mock-quant', '80'], ['mock-verbal', '81'], ['mock-di', '79']] as const) await form.getByTestId(k).fill(v);
  await form.getByRole('button', { name: 'Enregistrer et voir la décision proposée' }).tap();
  await expect(page.getByTestId('decision').first()).toBeVisible();
}

async function exportBackup(page: Page): Promise<Buffer> {
  await page.goto('./#/plus');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-backup').tap()]);
  await expect(page.getByTestId('data-report')).toContainText('Sauvegarde téléchargée');
  return readFileSync((await dl.path())!);
}

async function importBackup(page: Page, buf: Buffer) {
  await page.goto('./#/plus');
  await page.getByTestId('backup-input').setInputFiles({ name: 'sauvegarde.json', mimeType: 'application/json', buffer: buf });
  await expect(page.getByTestId('data-report')).toContainText('Sauvegarde importée');
}

const counters = async (page: Page) => {
  await page.goto('./#/plus');
  const p = page.getByTestId('data-panel').locator('p').first();
  await expect(p).toContainText('Ici :');
  return (await p.innerText()).slice((await p.innerText()).indexOf('Ici :'));
};

test('export du « téléphone » importé sur l’« iPad » : mêmes compteurs ; effacé sur l’iPad, ne revient pas', async ({ browser }, info) => {
  const device = info.project.use;
  const a = await freshDevice(browser, device);
  await playErrors(a.page);
  await enterMock(a.page, 1, '605');
  await enterMock(a.page, 2, '615');
  const backup = await exportBackup(a.page);
  const json = JSON.parse(backup.toString());
  expect(json.format).toBe('gmat-coach-backup');
  expect(JSON.stringify(json)).not.toContain('"questions"'); // le pack privé n'est jamais dans la sauvegarde

  const b = await freshDevice(browser, device);
  await importBackup(b.page, backup);
  await expect(b.page.getByTestId('data-report')).toContainText('Ajoutés : tentatives 3');
  expect(await counters(b.page)).toBe(await counters(a.page));

  // Sur l'« iPad », on efface le mock 2 (sans décision validée : simple confirmation)…
  b.page.once('dialog', (d) => void d.accept());
  await b.page.getByRole('button', { name: 'Effacer le mock 2' }).tap();
  await expect(b.page.getByTestId('mock-history')).not.toContainText('615');
  // …puis on réimporte la sauvegarde du « téléphone » : le mock 2 ne revient pas.
  await importBackup(b.page, backup);
  await expect(b.page.getByTestId('data-report')).toContainText('Ignorés car effacés ici : 2');
  await expect(b.page.getByTestId('mock-history')).not.toContainText('615');
  await expect(b.page.getByTestId('mock-history')).toContainText('605');

  // Et l'effacement se propage au « téléphone » par la sauvegarde de l'« iPad ».
  const fromIpad = await exportBackup(b.page);
  await importBackup(a.page, fromIpad);
  await expect(a.page.getByTestId('mock-history')).not.toContainText('615');
  expect(await counters(a.page)).toBe(await counters(b.page));
  await a.ctx.close();
  await b.ctx.close();
});

test('imports : CSV du Sheet (dédoublonné) et progression de l’atelier (aucune ligne de carnet)', async ({ browser }, info) => {
  const { page, ctx } = await freshDevice(browser, info.project.use);
  const csv = [HEADER, '28/11/2026,OG 2024-2025,620,Verbal,Critical Reasoning,,Faux,Piège,2,,Souligner,TRUE,FALSE', '28/11/2026,OG,620,Verbal,CR,,Faux,,2,,,FALSE,FALSE', ',,,,,,,,,,,FALSE,FALSE', '28/11/2026,OG,999,Verbal,CR,,Faux,,2,,,FALSE,FALSE'].join('\n');
  await page.getByTestId('csv-input').setInputFiles({ name: 'Carnet.csv', mimeType: 'text/csv', buffer: Buffer.from(`﻿${csv}`) });
  const r = page.getByTestId('data-report');
  await expect(r).toContainText('Importées : 1');
  await expect(r).toContainText('Déjà présentes (doublons) : 1');
  await expect(r).toContainText('Lignes vides ignorées : 1');
  await expect(r).toContainText('ligne 5 : n° 999 hors du livre OG');
  // Double import : rien de nouveau.
  await page.getByTestId('csv-input').setInputFiles({ name: 'Carnet.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(r).toContainText('Importées : 0');

  const done: Record<string, unknown> = {};
  for (let n = 620; n <= 634; n++) done[`og:${n}`] = { r: n % 4 === 0 ? 'faux' : 'ok', t: 90, a: 'A', d: '2026-11-28' };
  await page.getByTestId('atelier-input').setInputFiles({ name: 'progression.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ done, sessions: [] })) });
  await expect(r).toContainText('Importées : 15');
  await expect(r).toContainText('Aucune ligne de carnet créée');
  await page.getByRole('link', { name: 'Erreurs' }).tap();
  await expect(page.getByRole('tab', { name: /Carnet \(1\)/ })).toBeVisible(); // seule la ligne du Sheet
  await page.getByRole('link', { name: 'Plan' }).tap();
  await page.locator('details[data-week="S1"] summary').tap();
  await expect(page.locator('[data-item="S1-CR-OG-620-634"]')).toHaveAttribute('data-state', 'faite');
  await ctx.close();
});

test('ton CSV réel du Sheet (local) : 10 lignes vides ignorées, rien de rejeté', async ({ browser }, info) => {
  const path = join(ROOT, 'import', 'Carnet d\'erreurs GMAT - Carnet.csv');
  test.skip(!existsSync(path), 'fichier absent (CI)');
  const { page, ctx } = await freshDevice(browser, info.project.use);
  await page.getByTestId('csv-input').setInputFiles(path);
  const r = page.getByTestId('data-report');
  await expect(r).toContainText('Lignes lues : 0');
  await expect(r).toContainText('Lignes vides ignorées : 10');
  await expect(r).toContainText('Rejetées : 0');
  await ctx.close();
});

test('réglages : une cible modifiée s’applique, une valeur invalide est refusée', async ({ browser }, info) => {
  const { page, ctx } = await freshDevice(browser, info.project.use);
  await page.getByTestId('settings').locator('summary').tap();
  const cr = page.getByTestId('target-CR');
  await cr.fill('abc');
  await cr.blur();
  await expect(page.getByTestId('settings-error')).toContainText('Critical Reasoning : un nombre est attendu');
  await cr.fill('120');
  await cr.blur();
  await expect(page.getByTestId('settings')).toContainText('Enregistré : Critical Reasoning');
  await page.getByTestId('th-m1-a').fill('630');
  await page.getByTestId('th-m1-a').blur();
  await expect(page.getByTestId('settings-error')).toContainText('un score GMAT finit par 5');
  await page.goto('./#/seance');
  await page.getByTestId('range-input').fill('620');
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  await expect(page.getByTestId('timer')).toContainText('cible 2:00');
  await ctx.close();
});

test('écran d’installation et rappel d’export', async ({ browser }, info) => {
  const { page, ctx } = await freshDevice(browser, info.project.use);
  await page.goto('./#/aujourdhui');
  const card = page.getByTestId('install-card');
  await expect(card).toContainText('Installer GMAT Coach');
  if (info.project.name.startsWith('ipad')) await expect(card).toContainText('Sur l’écran d’accueil');
  else await expect(card).toContainText('Installer l’application');
  await card.getByRole('button', { name: 'Plus tard' }).tap();
  await expect(page.getByTestId('install-card')).toHaveCount(0);
  await page.goto('./#/plus');
  await expect(page.getByTestId('install-card')).toBeVisible(); // toujours disponible dans Plus
  // Rappel d'export : apparaît dès qu'il y a des tentatives et aucun export, disparaît après l'export.
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('export-reminder')).toHaveCount(0);
  await playErrors(page);
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('export-reminder')).toContainText('Aucune sauvegarde exportée');
  await exportBackup(page);
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('export-reminder')).toHaveCount(0);
  await ctx.close();
});
