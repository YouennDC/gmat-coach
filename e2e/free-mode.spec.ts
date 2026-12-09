import { expect, test, type Page } from '@playwright/test';
import { BACKUP_FORMAT, BACKUP_VERSION } from '../src/domain/backup';
import { DB_VERSION } from '../src/db/db';
import { entryFromDrill } from '../src/domain/log';
import { DRILL_LABEL, generateDrill, plainText } from '../src/gen/drill';

// Mode libre (9/12) : accueil du premier lancement (installer, pack, mode), Aujourd'hui « Sans plan »,
// et aucun changement sur un appareil déjà utilisé. Données FACTICES.
const at = (iso: string) => new Date(iso);

async function importBackup(page: Page, data: Record<string, unknown>) {
  const backup = { format: BACKUP_FORMAT, backupVersion: BACKUP_VERSION, schemaVersion: DB_VERSION, exportedAt: '2026-12-08T10:00:00.000Z', deviceId: 'test', data };
  await page.goto('./#/plus');
  await page.getByTestId('backup-input').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByTestId('data-report')).toContainText('Sauvegarde importée');
}

test('premier lancement : accueil en 3 étapes ; « Sans plan » → révisions, calcul, générateurs, sans jalon (samedi du mock 1) ; retour au plan ; 320 px', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-12T09:00:00+01:00'));
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto('./#/aujourdhui');
  const welcome = page.getByTestId('welcome');
  await expect(welcome).toContainText('Bienvenue dans GMAT Coach');
  await expect(welcome.getByTestId('welcome-install')).toContainText('Installer l’appli');
  await expect(welcome.getByTestId('welcome-pack')).toContainText('Facultatif sans plan');
  // En attendant le choix : plan personnel (jalon du mock 1 ce samedi).
  await expect(page.locator('[data-kind="milestone"]').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await welcome.getByTestId('mode-free').tap();
  await expect(page.getByTestId('welcome')).toHaveCount(0);
  await expect(page.getByTestId('today-day')).toContainText('Sans plan');
  await expect(page.getByTestId('today-day')).not.toContainText('Scénario');
  const list = page.getByTestId('today-list');
  await expect(list.locator('[data-kind]')).toHaveCount(2);
  await expect(list.locator('[data-kind="calc"]')).toBeVisible();
  await expect(list.locator('[data-kind="milestone"], [data-kind="session"]')).toHaveCount(0);
  await expect(page.getByTestId('minute-start')).toBeVisible();
  // Générateurs → onglet Séance (générateurs DI et entraîneur).
  await list.locator('[data-kind="gen"]').getByRole('button', { name: 'Ouvrir' }).tap();
  await expect(page.getByTestId('generators')).toBeVisible();
  await expect(page.getByTestId('drill-card')).toBeVisible();
  await expect(page.getByTestId('no-pack')).toBeVisible();
  // Sans pack : une séance générée se joue.
  await page.getByTestId('start-generated').tap();
  await expect(page.locator('[data-gen-id]').first()).toBeVisible();

  // Onglet Plan : rien de suivi, retour au plan personnel possible.
  await page.goto('./#/plan');
  await expect(page.getByTestId('plan-free')).toContainText('Mode « Sans plan »');
  await page.getByTestId('mode-personal').tap();
  await expect(page.getByTestId('plan-free')).toHaveCount(0);
  await expect(page.locator('[data-week="S3"]')).toBeVisible();
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('today-day')).toContainText('Scénario');
  await expect(page.getByTestId('welcome')).toHaveCount(0); // choix fait : plus d'accueil
});

test('Réglages : le mode se change à tout moment ; révision due de l’entraîneur jouable sans plan', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-10T18:00:00+01:00'));
  const q = generateDrill('stat', 1, 4242)!;
  const e = entryFromDrill({ id: 'dm', ref: q.id, localDate: '2026-12-07', seconds: 20, given: '0' }, { moduleLabel: DRILL_LABEL[q.module], sub: q.sub, question: plainText(q.text), expected: q.display }, at('2026-12-07T12:00:00Z'));
  await importBackup(page, { logEntries: [e] });
  const det = page.getByTestId('settings');
  if (!(await det.evaluate((x) => (x as HTMLDetailsElement).open))) await det.locator('summary').first().tap();
  await expect(det.getByTestId('mode-choice')).toBeVisible();
  await det.getByTestId('mode-free').tap();
  await expect(det.getByTestId('mode-free')).toHaveAttribute('aria-pressed', 'true');
  await expect(det).toContainText('Enregistré : mode « Sans plan »');

  await page.goto('./#/aujourdhui');
  const list = page.getByTestId('today-list');
  await expect(list.locator('[data-kind]').first()).toHaveAttribute('data-kind', 'reviews');
  await list.locator('[data-kind="reviews"]').getByRole('button', { name: 'Réviser (1)' }).tap();
  await expect(page.getByTestId('drill-q')).toHaveAttribute('data-drill-id', q.id);
});

test('appareil déjà utilisé (données, aucun choix enregistré) : aucun accueil, plan personnel inchangé', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-10T18:00:00+01:00'));
  const q = generateDrill('stat', 1, 4242)!;
  const e = entryFromDrill({ id: 'dm', ref: q.id, localDate: '2026-12-07', seconds: 20, given: '0' }, { moduleLabel: DRILL_LABEL[q.module], sub: q.sub, question: plainText(q.text), expected: q.display }, at('2026-12-07T12:00:00Z'));
  await importBackup(page, { logEntries: [e] });
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('today-day')).toContainText('Scénario');
  await expect(page.getByTestId('today-day')).toContainText('semaine S3');
  await expect(page.getByTestId('welcome')).toHaveCount(0);
  await expect(page.getByTestId('today-list').locator('[data-kind="gen"]')).toHaveCount(0);
});
