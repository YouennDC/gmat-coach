import { expect, test, type Page } from '@playwright/test';
import { BACKUP_FORMAT, BACKUP_VERSION } from '../src/domain/backup';
import { DB_VERSION } from '../src/db/db';
import { entryFromDrill } from '../src/domain/log';
import { DRILL_LABEL, generateDrill, plainText, regenerateDrill } from '../src/gen/drill';

// Étape 5a (7/12) : Erreurs › Fiches, cartes « Fiches », « S'entraîner », et le mode Minute
// (Mes règles → Fiches → révisions dues jouables → calcul mental). Données FACTICES.
const at = (iso: string) => new Date(iso);

async function openFiches(page: Page) {
  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: /Fiches \(\d+\)/ }).tap();
  await expect(page.getByTestId('fiches-tab')).toBeVisible();
}

test('Erreurs › Fiches : 23 fiches, recherche sans accents, filtre par thème, « S’entraîner » sur le bon sous-type', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-08T18:00:00+01:00'));
  await openFiches(page);
  await expect(page.getByTestId('fiche-count')).toHaveText('23 fiches');
  await page.getByTestId('fiche-search').fill('legendre');
  await expect(page.getByTestId('fiche-item')).toHaveCount(1);
  await expect(page.getByTestId('fiche-item')).toHaveAttribute('data-fiche', 'F13');
  await page.getByTestId('fiche-search').fill('');
  await page.getByRole('button', { name: 'Restes', exact: true }).tap();
  await expect(page.getByTestId('fiche-count')).toHaveText('6 fiches');
  // F09 : reste d'une grande puissance → entraîneur, sous-type pow-rem (niveau 3 au moins, trouvé même au niveau 1).
  const f09 = page.locator('[data-fiche="F09"]');
  await f09.locator('summary').tap();
  await expect(f09).toContainText('diviseur ± 1');
  await expect(f09.locator('.fiche-trap')).toContainText('un résultat négatif');
  await f09.getByTestId('fiche-train').tap();
  await expect(page.getByTestId('drill-forced')).toContainText('Fiche F09 · Reste d\'une grande puissance');
  await expect(page.getByTestId('drill-forced')).toContainText('sous-type ciblé : pow-rem');
  await page.getByTestId('drill-start').tap();
  const id = (await page.getByTestId('drill-q').getAttribute('data-drill-id'))!;
  expect(regenerateDrill(id).spec.op).toBe('pow-rem');
  // Une fiche sans exercice chiffré le dit.
  await openFiches(page);
  const f02 = page.locator('[data-fiche="F02"]');
  await f02.locator('summary').tap();
  await expect(f02.getByTestId('fiche-no-train')).toBeVisible();
});

test('cartes « Fiches » : 5 nouvelles le 1er jour, recto « Quand », verso méthode et piège ; plus rien de dû ensuite', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-08T18:00:00+01:00'));
  await openFiches(page);
  await expect(page.getByRole('tab', { name: 'Fiches (5)' })).toBeVisible();
  await page.getByTestId('fiches-start').tap();
  for (const id of ['F01', 'F02', 'F03', 'F04', 'F05']) {
    const card = page.getByTestId('fiche-card');
    await expect(card).toHaveAttribute('data-fiche', id);
    await expect(page.getByTestId('fiche-back')).toHaveCount(0);
    if (id === 'F01') await expect(page.getByTestId('fiche-front')).toContainText('exposants négatifs');
    await page.getByTestId('fiche-show').tap();
    await expect(page.getByTestId('fiche-back')).toContainText('Piège');
    await page.getByRole('button', { name: id === 'F02' ? 'À revoir' : 'Je savais' }).tap();
  }
  await expect(page.getByTestId('fiches-done')).toContainText('4 sues · 1 à revoir');
  await page.getByRole('button', { name: 'Retour aux fiches' }).tap();
  await expect(page.getByRole('tab', { name: 'Fiches (0)' })).toBeVisible();
  // Le lendemain : F02 (ratée) revient, et 5 nouvelles.
  await page.clock.setFixedTime(at('2026-12-09T18:00:00+01:00'));
  await page.reload(); // même adresse (#/erreurs) : recharger pour relire le jour
  await page.getByRole('tab', { name: /Fiches \(\d+\)/ }).tap();
  await expect(page.getByRole('tab', { name: 'Fiches (6)' })).toBeVisible();
});

test('mode Minute : cartes « Fiches », puis la révision due de l’entraîneur (J+3 cochée), puis le calcul mental', async ({ page }) => {
  await page.clock.install({ time: at('2026-12-08T18:00:00+01:00') });
  // Une erreur de l'entraîneur « Au carnet » le 5 déc. (J+3 due le 8) et une erreur officielle due : seule la 1re est jouée ici.
  const q = generateDrill('stat', 1, 4242)!;
  const drillEntry = entryFromDrill({ id: 'dm', ref: q.id, localDate: '2026-12-05', seconds: 20, given: '0' }, { moduleLabel: DRILL_LABEL[q.module], sub: q.sub, question: plainText(q.text), expected: q.display }, at('2026-12-05T12:00:00Z'));
  const official = { ...drillEntry, id: 'log-off', attemptId: 'off', questionId: 'og:620', ref: 'og:620', source: 'official', book: 'OG 2024-2025', section: 'Verbal', type: 'CR', notion: '', family: '' };
  const backup = { format: BACKUP_FORMAT, backupVersion: BACKUP_VERSION, schemaVersion: DB_VERSION, exportedAt: '2026-12-08T10:00:00.000Z', deviceId: 'test', data: { logEntries: [drillEntry, official] } };
  await page.goto('./#/plus');
  await page.getByTestId('backup-input').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByTestId('data-report')).toContainText('Sauvegarde importée');

  await page.goto('./#/aujourdhui');
  await page.getByTestId('minute-start').tap();
  for (let i = 0; i < 5; i++) {
    await expect(page.getByTestId('fiche-card')).toBeVisible();
    await page.getByTestId('fiche-show').tap();
    await page.getByRole('button', { name: 'Je savais' }).tap();
  }
  // Révision due de l'entraîneur, rejouée à l'identique.
  await expect(page.getByTestId('minute-review')).toContainText('Révision J+3 due');
  await expect(page.getByTestId('drill-q')).toHaveAttribute('data-drill-id', q.id);
  await page.getByTestId('drill-input').fill(String(q.answer));
  await page.getByTestId('minute-go').tap();
  await expect(page.getByTestId('drill-feedback')).toContainText('Juste');
  await page.getByTestId('minute-go').tap();
  // Puis le calcul mental (la révision officielle n'est jamais proposée ici).
  await expect(page.getByTestId('minute-review')).toHaveCount(0);
  await expect(page.getByTestId('minute-drill')).toContainText('Calcul mental');

  await page.goto('./#/erreurs');
  await expect(page.getByRole('tab', { name: 'À revoir (1)' })).toBeVisible();
  await page.getByRole('tab', { name: 'À revoir (1)' }).tap();
  await expect(page.getByTestId('due-item')).toContainText('OG 620');
});
