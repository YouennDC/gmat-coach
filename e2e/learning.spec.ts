import { expect, test, type Page } from '@playwright/test';
import { fakePack } from '../tests/fixtures/fakeAtelier';

const at = (iso: string) => new Date(iso);
const FAKE = fakePack();
const keyOf = (n: number) => FAKE.questions.find((q) => q.id === `og:${n}`)!.refs[0]!.key!;
const wrong = (k: string) => 'ABCDE'.replace(k, '')[0]!;

async function importPack(page: Page) {
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(FAKE)) });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
}

async function answer(page: Page, n: number, letter: string) {
  await expect(page.getByTestId('q-ref')).toHaveText(`OG ${n}`);
  const bar = page.locator('.answer-bar');
  await bar.getByRole('button', { name: letter, exact: true }).tap();
  await bar.getByRole('button', { name: 'Valider' }).tap();
}

/** Séance CR OG 620–622 : 620 et 621 ratées, cause et règle saisies sur 620. */
async function sessionWithRule(page: Page) {
  await page.goto('./#/seance');
  await page.getByTestId('range-input').fill('620-622');
  await page.getByRole('button', { name: 'Correction en fin de séance' }).tap();
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  await answer(page, 620, wrong(keyOf(620)));
  await answer(page, 621, wrong(keyOf(621)));
  await answer(page, 622, keyOf(622));
  const e620 = page.getByTestId('to-log').locator('[data-ref="og:620"]');
  await e620.getByRole('button', { name: 'Piège', exact: true }).tap();
  await e620.getByRole('button', { name: 'CR : conclusion mal identifiée' }).tap();
  await e620.getByTestId('broke-input').fill('J’ai pris une prémisse pour la conclusion.');
  await e620.getByTestId('rule-input').fill('Souligner la conclusion avant de lire les options.');
  await e620.getByTestId('rule-input').blur();
  await page.getByTestId('to-log').locator('[data-ref="og:621"]').getByRole('button', { name: 'Lecture', exact: true }).tap();
  await page.getByRole('button', { name: 'Retour' }).tap();
}

test('Mes règles : carte due, recto / verso, « Je savais » ; rappel dans Aujourd’hui ; « Tes 3 règles » avant une séance CR', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-03T18:00:00+01:00'));
  await importPack(page);
  await sessionWithRule(page);
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('rules-reminder')).toContainText('1 carte');
  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: /Mes règles \(1\)/ }).tap();
  await page.getByTestId('rules-start').tap();
  await expect(page.getByTestId('rule-front')).toContainText('prémisse pour la conclusion');
  await expect(page.getByTestId('rule-back')).toHaveCount(0);
  await page.getByRole('button', { name: 'Voir ma règle' }).tap();
  await expect(page.getByTestId('rule-back')).toContainText('Souligner la conclusion');
  await page.getByRole('button', { name: 'Je savais' }).tap();
  await expect(page.getByTestId('rules-done')).toContainText('1 sue');
  await page.getByRole('button', { name: 'Retour à Mes règles' }).tap();
  await expect(page.getByRole('tab', { name: /Mes règles \(0\)/ })).toBeVisible();
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('today-day')).toBeVisible();
  await expect(page.getByTestId('rules-reminder')).toHaveCount(0);

  // Avant une nouvelle séance CR : la règle est rappelée ; « Masquer » la retire.
  await page.goto('./#/seance');
  await page.getByTestId('range-input').fill('625-627');
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  await expect(page.getByTestId('rules-brief')).toContainText('Souligner la conclusion');
  await page.getByTestId('rules-brief').getByRole('button', { name: 'Masquer' }).tap();
  await expect(page.getByTestId('rules-brief')).toHaveCount(0);
});

test('Erreurs types, bloc Calcul mental, Refaire (questions ratées et variantes), diagnostic IA', async ({ page }, info) => {
  await page.clock.setFixedTime(at('2026-12-03T18:00:00+01:00'));
  if (info.project.name === 'android-pixel7') await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await importPack(page);
  await sessionWithRule(page);
  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: 'Erreurs types' }).tap();
  const types = page.getByTestId('types-tab');
  await expect(types.getByTestId('error-type').filter({ hasText: '× Piège' }).first()).toBeVisible();
  await expect(types.getByTestId('error-type').filter({ hasText: '× Lecture' }).first()).toBeVisible();
  await expect(types).toContainText('CR : conclusion mal identifiée');
  await expect(page.getByTestId('calc-block')).toContainText('données insuffisantes');
  await expect(page.getByTestId('weekly-review')).toContainText('2 erreurs au carnet');
  await page.getByTestId('copy-weekly').tap();
  await expect(page.getByTestId('weekly-copied')).toBeVisible();
  if (info.project.name === 'android-pixel7') expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Verbal : Concept 0, Lecture 1, Piège 1');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Refaire : les 2 questions ratées, rejouées en séance.
  await page.getByRole('tab', { name: 'Refaire' }).tap();
  // Erreurs du jour : à part, incluses seulement à la demande.
  await expect(page.getByTestId('redo-all')).toHaveCount(0);
  await expect(page.getByTestId('redo-tab')).toContainText('Mieux vaut attendre demain');
  await page.getByTestId('redo-today').tap();
  await expect(page.getByTestId('redo-all')).toHaveText('Refaire les 2 questions');
  // Le lendemain, elles entrent dans la liste sans rien cocher.
  await page.clock.setFixedTime(at('2026-12-04T18:00:00+01:00'));
  await page.reload();
  await page.getByRole('tab', { name: 'Refaire' }).tap();
  await expect(page.getByTestId('redo-today')).toHaveCount(0);
  await expect(page.getByTestId('redo-all')).toHaveText('Refaire les 2 questions');
  await page.getByTestId('redo-all').tap();
  await expect(page.getByTestId('q-ref')).toHaveText('OG 620');
  await page.getByRole('button', { name: 'Pause (reprendre plus tard)' }).tap();

  // Variante : lien vers l'entraîneur sur les modules de la famille (sélection temporaire).
  await page.goto('./#/seance/entraineur?modules=pct,frac');
  await expect(page.getByTestId('drill-forced')).toContainText('Pourcentages et finance + Fractions ↔ %');
  await page.getByTestId('drill-start').tap();
  const id = await page.getByTestId('drill-q').getAttribute('data-drill-id');
  expect(id).toMatch(/^gen:drill:(pct|frac):/);

  // Diagnostic IA sur une ligne du carnet.
  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: /Carnet/ }).tap();
  const line = page.getByTestId('log-entry').filter({ hasText: 'OG 620' });
  await line.getByTestId('diagnostic').tap();
  await expect(line.getByTestId('diagnostic-status')).toBeVisible();
  if (info.project.name === 'android-pixel7') {
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('OG 620');
    expect(clip).toContain(`Bonne réponse : ${keyOf(620)}`);
    expect(clip).toContain(`Ma réponse : ${wrong(keyOf(620))}`);
    expect(clip).toContain('Énoncé (je le colle moi-même)');
  }
});

test('dimanche 6 déc. : « Revue du dimanche » dans Aujourd’hui', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-05T18:00:00+01:00'));
  await importPack(page);
  await sessionWithRule(page);
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('today-day')).toBeVisible();
  await expect(page.getByTestId('weekly-review')).toHaveCount(0); // samedi : pas de revue
  await page.clock.setFixedTime(at('2026-12-06T09:00:00+01:00'));
  await page.reload();
  await expect(page.getByTestId('weekly-review')).toContainText('Revue du dimanche');
  await expect(page.getByTestId('weekly-matrix')).toContainText('Verbal');
});
