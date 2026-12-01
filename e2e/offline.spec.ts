import { expect, test } from '@playwright/test';

// Contrainte n° 3 : tout fonctionne sans réseau après la première visite.
test('fonctionne hors ligne après la première visite', async ({ page, context }) => {
  await page.goto('./');
  // Attendre que le service worker soit actif et que la page soit contrôlée.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
    await page.reload();
  }
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 })
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aujourd’hui');

  // Navigation vers un autre onglet et ouverture directe d'une URL, toujours hors ligne.
  await page.getByRole('link', { name: 'Plan' }).tap();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan');
  await page.goto('./#/plus');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plus');
  await context.setOffline(false);
});
