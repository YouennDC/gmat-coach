import { expect, test, type Page } from '@playwright/test';
import { BACKUP_FORMAT, BACKUP_VERSION } from '../src/domain/backup';
import { DB_VERSION } from '../src/db/db';

// Bug du 6 déc. (données FACTICES) : le dimanche soir, des révisions de l'entraîneur (sans référence de livre)
// reportées faisaient planter Aujourd'hui, resté sur « Chargement… ».
const at = (iso: string) => new Date(iso);

const entry = (i: number, over: Record<string, unknown> = {}) => ({
  id: `log-test-${i}`,
  attemptId: `test-${i}`,
  questionId: `gen:drill:stats:1:1:${1000 + i}`,
  ref: '',
  source: 'generated',
  date: '2026-12-03',
  book: 'Entraîneur',
  n: 0,
  section: 'Quant',
  type: 'PS',
  notion: `Statistiques — Median ${i}`,
  family: 'calcul mental',
  result: 'Faux',
  cause: null,
  trap: null,
  trapOther: '',
  minutes: 0.5,
  broke: '',
  rule: '',
  j3DoneAt: null,
  j10DoneAt: null,
  updatedAt: '2026-12-03T19:00:00.000Z',
  ...over,
});

async function importEntries(page: Page, logEntries: unknown[]) {
  const backup = { format: BACKUP_FORMAT, backupVersion: BACKUP_VERSION, schemaVersion: DB_VERSION, exportedAt: '2026-12-06T12:00:00.000Z', deviceId: 'test', data: { logEntries } };
  await page.goto('./#/plus');
  await page.getByTestId('backup-input').setInputFiles({ name: 'sauvegarde.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByTestId('data-report')).toContainText('Sauvegarde importée');
}

test('dimanche 6 déc. 23 h 30 : révisions de l’entraîneur reportées → Aujourd’hui s’affiche, libellés lisibles', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(at('2026-12-06T23:30:00+01:00'));
  await importEntries(page, Array.from({ length: 30 }, (_, i) => entry(i)));
  await page.goto('./#/aujourdhui');
  const reviews = page.locator('[data-kind="reviews"]');
  await expect(reviews).toContainText('Révisions J+3 / J+10 : 30 dues');
  await expect(reviews).toContainText('reportée');
  await reviews.getByText('Pourquoi ?').tap();
  await expect(reviews).toContainText('Reportées : Entraîneur · Statistiques — Median');
  await expect(page.getByTestId('weekly-review')).toBeVisible();
  await expect(page.getByText('Chargement…')).toHaveCount(0);
  await expect(page.getByTestId('block-error')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('garde-fou : un bloc qui échoue (donnée abîmée) affiche « Réessayer », les autres blocs restent', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-06T23:30:00+01:00'));
  // Ligne officielle à la section inconnue : la revue du dimanche ne peut pas la classer.
  await importEntries(page, [entry(1), entry(2, { ref: 'og:620', book: 'OG 2024-2025', n: 620, source: 'official', type: 'CR', section: 'Inconnue', questionId: 'og:620' })]);
  await page.goto('./#/aujourdhui');
  const err = page.getByTestId('block-error');
  await expect(err).toHaveCount(1);
  await expect(err).toContainText('Revue du dimanche');
  await expect(err.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  // Les autres blocs sont là.
  await expect(page.getByTestId('today-day')).toBeVisible();
  await expect(page.getByTestId('today-list')).toBeVisible();
  await expect(page.getByTestId('minute-start')).toBeVisible();
  await expect(page.getByText('Chargement…')).toHaveCount(0);
  // « Réessayer » relit les données : toujours abîmées, le message revient, sans chargement infini.
  await err.getByRole('button', { name: 'Réessayer' }).tap();
  await expect(page.getByTestId('block-error')).toContainText('Revue du dimanche');
  await expect(page.getByTestId('today-list')).toBeVisible();
});
