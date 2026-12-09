// Test LOCAL (hors CI) : rejoue Aujourd'hui avec la vraie sauvegarde et le vrai pack, rangés dans import/
// (jamais commités). Lancer : npm run test:local
import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const BACKUP = 'import/gmat-coach-sauvegarde-2026-12-06.json';
const PACK = 'import/gmat-pack-prive.json';

test.skip(!existsSync(BACKUP) || !existsSync(PACK), 'sauvegarde ou pack privé absent de import/');

async function load(page: Page, iso: string, errors: string[]) {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.clock.setFixedTime(new Date(iso));
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({ name: 'pack.json', mimeType: 'application/json', buffer: readFileSync(PACK) });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
  await page.getByTestId('backup-input').setInputFiles({ name: 'sauvegarde.json', mimeType: 'application/json', buffer: readFileSync(BACKUP) });
  await expect(page.getByTestId('data-report')).toContainText('Sauvegarde importée');
  await page.goto('./#/aujourdhui');
}

for (const iso of ['2026-12-06T23:30:00+01:00', '2026-12-13T23:30:00+01:00', '2026-12-20T23:30:00+01:00']) {
  test(`Aujourd’hui avec la vraie sauvegarde, dimanche ${iso.slice(0, 10)} 23 h 30 : pas de chargement infini`, async ({ page }) => {
    const errors: string[] = [];
    await load(page, iso, errors);
    await expect(page.getByTestId('today-list'), `erreurs de la page : ${errors.join(' | ')}`).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('weekly-review')).toBeVisible();
    await expect(page.getByText('Chargement…')).toHaveCount(0);
    await expect(page.getByTestId('block-error')).toHaveCount(0);
    // Mode libre (9/12) : appareil déjà utilisé → aucun accueil, plan personnel inchangé.
    await expect(page.getByTestId('welcome')).toHaveCount(0);
    await expect(page.getByTestId('today-day')).toContainText('Scénario');
    expect(errors).toEqual([]);
  });
}
