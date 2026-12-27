import { expect, test } from '@playwright/test';

// Plan du 13 févr. (décision du 27/12). Horloge fixée, aucune donnée réelle.
test('plan du 13 févr. : proposé, validé en un geste, ancien plan consultable dans l’onglet Plan', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-28T08:00:00+01:00'));
  await page.goto('./');
  const offer = page.getByTestId('f13-offer');
  await expect(offer).toContainText('test le 13 févr.');
  await expect(page.getByTestId('cut-proposal')).toHaveCount(0);
  await offer.getByRole('button', { name: 'Passer au plan du 13 févr.' }).tap();
  await expect(offer).toHaveCount(0);
  await expect(page.getByTestId('today-day')).toContainText('test le 13 févr.');
  // Lundi sur site : 10 questions Data Insights à démarrer.
  const di = page.getByTestId('today-list').locator('[data-kind="session"]').filter({ hasText: '10 questions Data Insights' });
  await expect(di.getByRole('button', { name: 'Démarrer' })).toBeEnabled();

  await page.getByRole('link', { name: 'Plan', exact: true }).tap();
  await expect(page.locator('details[data-week]')).toHaveCount(12);
  await page.locator('details[data-week="S12"] summary').tap();
  await expect(page.locator('[data-item="S12-TEST"]')).toContainText('13 févr.');

  // Ancien plan : ses semaines et son test d'origine ; revenir au plan courant ne change rien.
  await page.getByRole('tab', { name: 'Ancien plan (6 févr.)' }).tap();
  await expect(page.getByTestId('old-plan')).toBeVisible();
  await page.locator('details[data-week="S11-B"] summary').tap();
  await expect(page.locator('[data-item="S11-B-TEST"]')).toContainText('6 févr.');
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Plan du 13 févr.' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('details[data-week="S12"]')).toHaveCount(1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('avec le plan du 13 févr., un examen blanc ne change plus la date', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-09T18:00:00+01:00'));
  await page.goto('./');
  await page.getByRole('button', { name: 'Passer au plan du 13 févr.' }).tap();
  await expect(page.getByTestId('f13-offer')).toHaveCount(0);
  await page.goto('./#/plus');
  const form = page.getByTestId('mock-form');
  if (!(await form.evaluate((e) => (e as HTMLDetailsElement).open))) await form.locator('summary').tap();
  await form.getByRole('button', { name: 'Mock 2', exact: true }).tap();
  for (const [id, v] of [['date', '2027-01-09'], ['total', '665'], ['quant', '84'], ['verbal', '85'], ['di', '83']] as const) await form.getByTestId(`mock-${id}`).fill(v);
  await form.getByRole('button', { name: 'Enregistrer et voir la décision proposée' }).tap();
  await expect(page.getByTestId('mocks')).toContainText('Examen blanc enregistré');
  await expect(page.getByTestId('mocks')).not.toContainText('Test le 9 janv.');
});

test('cartes de cours : filtre par thème, source affichée', async ({ page }) => {
  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: /^Fiches/ }).tap();
  await page.getByRole('button', { name: 'Cours Verbal', exact: true }).tap();
  await expect(page.getByTestId('fiche-count')).toHaveText('13 fiches');
  const c = page.locator('[data-fiche="C31"]');
  await c.locator('summary').tap();
  await expect(c.getByTestId('fiche-source')).toContainText('VRv');
});
