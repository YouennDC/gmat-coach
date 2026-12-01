import { expect, test, type Page } from '@playwright/test';

const at = (iso: string) => new Date(iso);

async function enterMock(page: Page, n: number, date: string, total: string, q: string, v: string, di: string) {
  await page.goto('./#/plus');
  const form = page.getByTestId('mock-form');
  if (!(await form.evaluate((e) => (e as HTMLDetailsElement).open))) await form.locator('summary').tap();
  await form.getByRole('button', { name: `Mock ${n}`, exact: true }).tap();
  await form.getByTestId('mock-date').fill(date);
  await form.getByTestId('mock-total').fill(total);
  await form.getByTestId('mock-quant').fill(q);
  await form.getByTestId('mock-verbal').fill(v);
  await form.getByTestId('mock-di').fill(di);
  await form.getByRole('button', { name: 'Enregistrer et voir la décision proposée' }).tap();
}

test('mock 1 à 605 → « Garder le 6 févr., décision au mock 2 » ; valeurs impossibles refusées', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-13T10:00:00+01:00'));
  await enterMock(page, 1, '2026-12-12', '600', '80', '81', '79');
  await expect(page.getByTestId('mock-errors')).toContainText('finit toujours par 5');
  await page.getByTestId('mock-total').fill('605');
  await page.getByTestId('mock-quant').fill('95');
  await page.getByRole('button', { name: 'Enregistrer et voir la décision proposée' }).tap();
  await expect(page.getByTestId('mock-errors')).toContainText('Quant : un entier entre 60 et 90');
  await page.getByTestId('mock-quant').fill('80');
  await page.getByRole('button', { name: 'Enregistrer et voir la décision proposée' }).tap();

  const dec = page.getByTestId('decision');
  await expect(dec.getByTestId('decision-title')).toHaveText('Garder le 6 févr., décision au mock 2');
  // Rien ne change avant la validation ; Aujourd'hui signale la décision en attente.
  await page.getByRole('link', { name: 'Aujourd’hui' }).tap();
  await expect(page.getByTestId('today-decision')).toContainText('Décision en attente : mock 1 (605)');
  await page.getByTestId('today-decision').getByRole('link', { name: 'Voir la décision' }).tap();
  await page.getByTestId('decision').getByRole('button', { name: 'Valider la décision' }).tap();
  await expect(page.getByTestId('decision')).toHaveCount(0);
  await expect(page.getByTestId('mock-history')).toContainText('Garder le 6 févr., décision au mock 2 — validée');
  await expect(page.getByTestId('mocks')).toContainText('non décidé');
});

test('mock 2 sur une frontière → question « école prioritaire » posée, mock 3 arbitre le 5 janv. ; arbitrage strict → A sécurité', async ({ page }) => {
  await page.clock.setFixedTime(at('2027-01-03T10:00:00+01:00'));
  await enterMock(page, 1, '2026-12-12', '605', '80', '81', '79');
  await page.getByTestId('decision').getByRole('button', { name: 'Valider la décision' }).tap();
  await enterMock(page, 2, '2027-01-02', '615', '81', '82', '80');

  const dec = page.getByTestId('decision');
  await expect(dec.getByTestId('decision-title')).toHaveText('Le mock 3 arbitre, le mardi 5 janv.');
  await expect(dec.getByTestId('alert-slow-progress')).toContainText('problème de méthode, pas de volume');
  // La question « École prioritaire ? » est obligatoire avant de valider.
  await expect(dec.getByRole('button', { name: 'Réponds d’abord : école prioritaire ?' })).toBeDisabled();
  await dec.getByRole('radio', { name: 'Non' }).tap();
  await dec.getByRole('button', { name: 'Valider la décision' }).tap();
  await expect(page.getByTestId('priority-setting').getByRole('radio', { name: 'Non' })).toHaveAttribute('aria-checked', 'true');

  // Plan : mock 3 arbitre le 5 janv. en S7-B, plus de mock le 16 janv.
  await page.getByRole('link', { name: 'Plan' }).tap();
  await page.locator('details[data-week="S7-B"] summary').tap();
  await expect(page.locator('[data-item="S7-B-MOCK3-ARBITRE"]')).toContainText('5 janv.');
  await page.locator('details[data-week="S8-B"] summary').tap();
  await expect(page.locator('[data-item="S8-B-MOCK3"]')).toHaveCount(0);

  // Mock 3 arbitre à 625 : seuils du mock 2, sans garde-fou ; école prioritaire → A sécurité.
  await page.clock.setFixedTime(at('2027-01-05T20:00:00+01:00'));
  await enterMock(page, 3, '2027-01-05', '625', '82', '83', '81');
  const arb = page.getByTestId('decision');
  await expect(arb).toContainText('Mock 3 (arbitre)');
  await arb.getByRole('radio', { name: 'Oui' }).tap();
  await expect(arb.getByTestId('decision-title')).toHaveText('« A sécurité » : test le 9 janv. et retest le 6 févr.');
  await arb.getByRole('button', { name: 'Valider la décision' }).tap();
  await expect(page.getByTestId('mocks')).toContainText('A puis retest le 6 févr.');
  await page.getByRole('link', { name: 'Plan' }).tap();
  await expect(page.locator('details.week')).toHaveCount(11);
  const weeks = await page.locator('details.week').evaluateAll((els) => els.map((e) => e.getAttribute('data-week')));
  expect(weeks).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7-A', 'S8-B', 'S9-B', 'S10-B', 'S11-B']);
});

test('scénario A : après le test du 9 janv., l’appli propose le retest et attend la confirmation', async ({ page }) => {
  await page.clock.setFixedTime(at('2027-01-03T10:00:00+01:00'));
  await enterMock(page, 2, '2027-01-02', '665', '84', '85', '83');
  const dec = page.getByTestId('decision');
  await dec.getByRole('radio', { name: 'Oui' }).tap();
  await expect(dec.getByTestId('decision-title')).toHaveText('Test le 9 janv. (scénario A)');
  await dec.getByRole('button', { name: 'Valider la décision' }).tap();

  await page.clock.setFixedTime(at('2027-01-08T10:00:00+01:00'));
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('today-retest')).toHaveCount(0);
  await page.clock.setFixedTime(at('2027-01-10T10:00:00+01:00'));
  await page.reload();
  const card = page.getByTestId('today-retest');
  await expect(card).toContainText('retest le 6 févr.');
  await page.getByRole('link', { name: 'Plan' }).tap();
  await expect(page.getByText('A — test le 9 janv.')).toBeVisible(); // rien n'a changé sans confirmation
  await page.getByRole('link', { name: 'Aujourd’hui' }).tap();
  await page.getByTestId('today-retest').getByRole('button', { name: 'Confirmer la bascule' }).tap();
  await expect(page.getByTestId('today-retest')).toHaveCount(0);
  await page.getByRole('link', { name: 'Plan' }).tap();
  await expect(page.getByText('A puis retest le 6 févr.')).toBeVisible();
});

test('rappel « vérifier sur mba.com les frais et délais de report » avant le 13 déc.', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-01T08:00:00+01:00'));
  await page.goto('./');
  await expect(page.locator('[data-kind="milestone"]').filter({ hasText: 'Vérifier sur mba.com les frais et délais de report du test' })).toBeVisible();
});

test('modifier / effacer un mock : la décision validée qui en dépend est d’abord annulée, ce qui est reconstruit est montré', async ({ page }) => {
  await page.clock.setFixedTime(at('2027-01-03T10:00:00+01:00'));
  await enterMock(page, 1, '2026-12-12', '605', '80', '81', '79');
  await page.getByTestId('decision').getByRole('button', { name: 'Valider la décision' }).tap();
  await enterMock(page, 2, '2027-01-02', '615', '81', '82', '80');
  await page.getByTestId('decision').getByRole('radio', { name: 'Non' }).tap();
  await page.getByTestId('decision').getByRole('button', { name: 'Valider la décision' }).tap();
  await expect(page.getByTestId('mocks')).toContainText('mock 3 arbitre le mardi 5 janv.');

  // Modifier le mock 2 (615 → 625) : l'arbitrage validé doit d'abord être annulé.
  await page.getByRole('button', { name: 'Modifier le mock 2' }).tap();
  await page.getByTestId('mock-edit').getByTestId('mock-total').fill('625');
  await page.getByTestId('mock-edit').getByRole('button', { name: 'Enregistrer les modifications' }).tap();
  const plan = page.getByTestId('cancel-plan');
  await expect(plan).toContainText('une décision validée en dépend');
  await expect(plan).toContainText('Le mock 3 arbitre du 5 janv. est retiré ; le mock 3 du 16 janv. est rétabli.');
  await expect(plan).toContainText('Décision annulée : mock 2 (615)');
  // « Ne rien changer » : tout reste en place.
  await plan.getByRole('button', { name: 'Ne rien changer' }).tap();
  await expect(page.getByTestId('cancel-plan')).toHaveCount(0);
  await expect(page.getByTestId('mocks')).toContainText('mock 3 arbitre le mardi 5 janv.');
  // Cette fois on confirme.
  await page.getByTestId('mock-edit').getByRole('button', { name: 'Enregistrer les modifications' }).tap();
  await page.getByTestId('cancel-plan').getByRole('button', { name: 'Annuler la décision et enregistrer' }).tap();
  await expect(page.getByTestId('mocks')).not.toContainText('mock 3 arbitre le mardi 5 janv.');
  // La décision du mock 2 modifié est reproposée (625 : hors frontière, question « école prioritaire » posée).
  const dec = page.getByTestId('decision');
  await dec.getByRole('radio', { name: 'Oui' }).tap();
  await expect(dec.getByTestId('decision-title')).toHaveText('« A sécurité » : test le 9 janv. et retest le 6 févr.');
  await page.getByRole('link', { name: 'Plan' }).tap();
  await page.locator('details[data-week="S8-B"] summary').tap();
  await expect(page.locator('[data-item="S8-B-MOCK3"]')).toContainText('16 janv.');

  // Effacer le mock 1 (décision validée, sans effet sur le plan) : annulation montrée puis effacement.
  await page.getByRole('link', { name: 'Plus' }).tap();
  await page.getByRole('button', { name: 'Effacer le mock 1' }).tap();
  await expect(page.getByTestId('cancel-plan')).toContainText('Décision annulée : mock 1 (605)');
  await page.getByTestId('cancel-plan').getByRole('button', { name: 'Annuler la décision et effacer' }).tap();
  await expect(page.getByTestId('mock-history')).not.toContainText('605');

  // Effacer un mock sans décision validée : simple confirmation.
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Effacer le mock 2' }).tap();
  await expect(page.getByTestId('mock-history')).toHaveCount(0);
});
