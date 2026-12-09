import { expect, test, type Page } from '@playwright/test';
import { fakePack } from '../tests/fixtures/fakeAtelier';

// Étape 4 (7/12) : en TA sur téléphone, la 1re colonne (noms des lignes) reste fixe pendant le défilement
// horizontal, et un indicateur « ← → » s'affiche quand le tableau dépasse la largeur.

async function startHardTA(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-08T18:00:00+01:00'));
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fakePack())) });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
  await page.goto('./#/seance');
  const card = page.getByTestId('generators');
  // TA seule, niveau 5 (le plus de colonnes).
  for (const t of [/Graphics Interpretation/, /Multi-Source Reasoning/]) await card.getByRole('button', { name: t }).tap();
  await card.getByRole('button', { name: '5', exact: true }).tap();
  await card.getByRole('button', { name: '5 questions' }).tap();
  await card.getByTestId('start-generated').tap();
  await expect(page.getByTestId('ta-table')).toBeVisible();
}

/** Défile le tableau jusqu'au bout et vérifie que la 1re colonne n'a pas bougé. */
async function checkSticky(page: Page) {
  const wrap = page.locator('.ta-wrap');
  const firstRow = page.getByTestId('ta-table').locator('tbody th[scope="row"]').first();
  const corner = page.getByTestId('ta-table').locator('thead th').first();
  // Énoncé long (questions aléatoires) : le tableau peut commencer sous la ligne de flottaison.
  await firstRow.scrollIntoViewIfNeeded();
  const left0 = (await wrap.boundingBox())!.x;
  const label = await firstRow.innerText();
  await wrap.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await expect.poll(() => wrap.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  // Noms des lignes et coin toujours au bord gauche, visibles, lisibles.
  for (const cell of [firstRow, corner]) {
    const b = (await cell.boundingBox())!;
    expect(Math.abs(b.x - left0)).toBeLessThanOrEqual(2);
    await expect(cell).toBeInViewport();
  }
  await expect(firstRow).toHaveText(label);
  // Dernière colonne atteinte, et pas de débordement de la page elle-même.
  await expect(page.getByTestId('ta-table').locator('tbody tr').first().locator('td').last()).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.describe('téléphone (Pixel 7)', () => {
  test.beforeEach(() => test.skip(test.info().project.name !== 'android-pixel7', 'profil téléphone seulement'));

  test('TA niveau 5 : indicateur « ← → », 1re colonne fixe pendant le défilement', async ({ page }) => {
    await startHardTA(page);
    await expect(page.getByTestId('scroll-hint')).toContainText('← →');
    await checkSticky(page);
  });

  test.describe('320 px', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('TA niveau 5 à 320 px : indicateur, 1re colonne fixe, page sans débordement', async ({ page }) => {
      await startHardTA(page);
      await expect(page.getByTestId('scroll-hint')).toBeVisible();
      await checkSticky(page);
    });
  });
});

test('l’indicateur n’apparaît que si le tableau dépasse la largeur', async ({ page }) => {
  await startHardTA(page);
  const overflow = await page.locator('.ta-wrap').evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  await expect(page.getByTestId('scroll-hint')).toHaveCount(overflow ? 1 : 0);
});
