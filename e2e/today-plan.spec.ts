import { expect, test, type Page } from '@playwright/test';
import { fakePack } from '../tests/fixtures/fakeAtelier';

// Horloge fixée (heure de Paris en hiver : UTC+1). Pack FACTICE uniquement.
const at = (iso: string) => new Date(iso);

async function importFakePack(page: Page) {
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({
    name: 'gmat-pack-prive.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fakePack())),
  });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
}

test('mardi 1er déc. sans pack : journée, retard de S1 et proposition de coupe', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-01T08:00:00+01:00'));
  await page.goto('./');
  const day = page.getByTestId('today-day');
  await expect(day).toContainText(/mardi 1 déc\. 2026/i);
  await expect(day).toContainText('Télétravail');
  await expect(day).toContainText('2 h disponibles');
  await expect(page.getByText('Pack privé non importé')).toBeVisible();
  const cut = page.getByTestId('cut-proposal');
  await expect(cut).toContainText('séances de retard');
  await expect(cut).toContainText('Jamais coupés');
  await expect(cut.getByRole('button', { name: 'Accepter la coupe' })).toBeVisible();
});

test('refuser la coupe : tout est décalé, le retard disparaît et le choix est conservé', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-01T08:00:00+01:00'));
  await importFakePack(page);
  await page.goto('./#/aujourdhui');
  await page.getByRole('button', { name: 'Refuser (tout décaler)' }).tap();
  await expect(page.getByTestId('cut-proposal')).toHaveCount(0);
  const list = page.getByTestId('today-list');
  await expect(list.locator('[data-kind="session"]').first()).toBeVisible();
  // « Pourquoi ? » cite le plan et le temps disponible.
  const firstSession = list.locator('[data-kind="session"]').first();
  await firstSession.getByText('Pourquoi ?').tap();
  await expect(firstSession.getByText(/Plan S1/)).toBeVisible();
  await expect(firstSession.getByText(/Télétravail : 2 h prévues/)).toBeVisible();
  // V1.3 : un cours se coche (pas de « Démarrer ») ; une séance de questions se démarre.
  await expect(list.locator('[data-kind="session"]').filter({ hasText: 'OG ch.2' }).getByRole('button', { name: 'Démarrer' })).toHaveCount(0);
  await expect(list.locator('[data-kind="session"]').filter({ hasText: /questions/ }).first().getByRole('button', { name: 'Démarrer' })).toBeEnabled();
  await page.reload();
  await expect(page.getByTestId('cut-proposal')).toHaveCount(0);
});

test('accepter la coupe : les questions coupées apparaissent dans le Plan', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-01T08:00:00+01:00'));
  await importFakePack(page);
  await page.goto('./#/aujourdhui');
  const cut = page.getByTestId('cut-proposal');
  await expect(cut).toContainText('QR Easy pairs de l’OG');
  await cut.getByRole('button', { name: 'Accepter la coupe' }).tap();
  await expect(page.getByTestId('cut-proposal')).toHaveCount(0);
  await page.getByRole('link', { name: 'Plan' }).tap();
  await expect(page.locator('[data-item="S3-QR-OG-EVEN-WEAK"]')).toHaveAttribute('data-state', 'coupée');
  // Les éléments protégés ne sont jamais coupés.
  for (const id of ['S1-CR-OG-620-634', 'S1-DS-OG-272-286', 'S3-MOCK1']) {
    await expect(page.locator(`[data-item="${id}"]`)).not.toHaveAttribute('data-state', 'coupée');
  }
});

test('samedi 28 nov. : séances de S1, cocher un cours comme fait', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
  await page.goto('./');
  await expect(page.getByTestId('today-day')).toContainText('Week-end');
  const row = page.locator('[data-kind="session"]').filter({ hasText: 'OG ch.2' });
  await row.getByRole('button', { name: 'Marquer fait' }).tap();
  await expect(row.getByRole('button', { name: '✓ Fait' })).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-kind="session"]').filter({ hasText: 'OG ch.2' }).getByRole('button', { name: '✓ Fait' })).toBeVisible();
});

test('rappel « Réserver le test du 6 févr. » jusqu’à ce qu’il soit coché', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-30T08:00:00+01:00'));
  await page.goto('./');
  const row = page.locator('[data-kind="milestone"]').filter({ hasText: 'Réserver le test du 6 févr.' });
  await expect(row).toBeVisible();
  await expect(page.locator('[data-kind="milestone"]').filter({ hasText: 'Réserver le test du 9 janv.' })).toBeVisible();
  await row.getByRole('button', { name: 'Marquer fait' }).tap();
  await expect(row.getByRole('button', { name: '✓ Fait' })).toBeVisible();
  await page.clock.setFixedTime(at('2026-12-01T08:00:00+01:00'));
  await page.reload();
  await expect(page.locator('[data-kind="milestone"]').filter({ hasText: 'Réserver le test du 6 févr.' })).toHaveCount(0);
});

test('24 déc. : pas de GMAT', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-24T10:00:00+01:00'));
  await page.goto('./');
  await expect(page.getByTestId('today-day')).toContainText('Pas de GMAT');
  await expect(page.getByTestId('today-list')).toContainText('Pas de GMAT aujourd’hui');
});

test('samedi 12 déc. : le mock 1 et le rappel de réservation sont en tête', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-12T08:00:00+01:00'));
  await page.goto('./');
  const first = page.getByTestId('today-list').locator('li').first();
  await expect(first).toContainText('Examen blanc n° 1');
  await expect(page.getByTestId('today-list')).toContainText('Réserver le test du 9 janv.');
});

test('Plan : semaines S1 à S11 du scénario par défaut, semaine en cours ouverte, jalons', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-08T08:00:00+01:00'));
  await page.goto('./#/plan');
  await expect(page.getByText('non décidé — plan B affiché par défaut')).toBeVisible();
  const ids = await page.locator('details.week').evaluateAll((els) => els.map((e) => e.getAttribute('data-week')));
  expect(ids).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7-B', 'S8-B', 'S9-B', 'S10-B', 'S11-B']);
  const s3 = page.locator('details[data-week="S3"]');
  await expect(s3).toHaveAttribute('open', '');
  await expect(s3).toContainText('Examen blanc n° 1');
  await expect(s3).toContainText('Réserver le test du 9 janv.');
  await expect(page.locator('details[data-week="S1"]')).not.toHaveAttribute('open', '');
});

for (const width of [320, 590]) {
  test(`Aujourd’hui et Plan sans défilement horizontal à ${width} px`, async ({ page }) => {
    await page.clock.setFixedTime(at('2026-12-01T08:00:00+01:00'));
    await page.setViewportSize({ width, height: 800 });
    for (const hash of ['#/aujourdhui', '#/plan']) {
      await page.goto(`./${hash}`);
      await page.locator('h1').waitFor();
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, hash).toBeLessThanOrEqual(0);
    }
  });
}
