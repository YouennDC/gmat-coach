import { expect, test, type Page } from '@playwright/test';
import { regenerate } from '../src/gen/index';
import { taLabels } from '../src/gen/ta';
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

/** Séance QR OG 1–24 toutes fausses : une famille au moins dépasse 5 tentatives et 40 % d'erreurs. */
async function failMany(page: Page) {
  await page.goto('./#/seance');
  await page.getByTestId('range-input').fill('1-24');
  await page.getByRole('button', { name: 'Correction en fin de séance' }).tap();
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  for (let n = 1; n <= 24; n++) {
    await expect(page.getByTestId('q-ref')).toHaveText(`OG ${n}`);
    await page.locator('.answer-bar').getByRole('button', { name: wrong(keyOf(n)), exact: true }).tap();
    await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
  }
  await expect(page.getByTestId('results')).toBeVisible();
  await page.getByRole('button', { name: 'Retour' }).tap();
}

test('renfort dans Aujourd’hui : notion la plus faible, « Pourquoi ? » chiffré, démarrage ; calcul mental le jour de télétravail', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-18T07:30:00+01:00'));
  await importPack(page);
  await failMany(page);
  await page.goto('./#/aujourdhui');
  const renfort = page.locator('[data-kind="renfort"]');
  await expect(renfort).toContainText('Renfort :');
  await renfort.getByText('Pourquoi ?').tap();
  await expect(renfort).toContainText('d’erreurs pondérées sur');
  await expect(renfort).toContainText('le plan n’est pas touché');
  const calc = page.locator('[data-kind="calc"]');
  await expect(calc).toContainText('Calcul mental · 5 à 10 min'); // vendredi = télétravail
  // Le renfort ne prend pas de place au plan : il suit la séance du plan.
  const kinds = await page.locator('[data-testid="today-list"] > li').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
  expect(kinds.indexOf('renfort')).toBeGreaterThan(kinds.lastIndexOf('session'));
  await renfort.getByRole('button', { name: 'Démarrer' }).tap();
  await expect(page.getByTestId('player')).toBeVisible();
  await page.getByRole('button', { name: 'Pause (reprendre plus tard)' }).tap();

  await page.goto('./#/aujourdhui');
  await page.locator('[data-kind="calc"]').getByRole('button', { name: 'Démarrer' }).tap();
  await expect(page.getByTestId('minute-drill')).toBeVisible();
});

test('variantes par piège : piège du carnet → entraîneur sur le sous-type ; erreur nommée d’une TA → nouvelle TA avec ce piège', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-03T18:00:00+01:00'));
  await importPack(page);
  // Piège étiqueté dans le carnet : « pourcentage de » vs « variation en % ».
  await page.goto('./#/seance');
  await page.getByTestId('range-input').fill('1-1');
  await page.getByRole('button', { name: 'Correction en fin de séance' }).tap();
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  await page.locator('.answer-bar').getByRole('button', { name: wrong(keyOf(1)), exact: true }).tap();
  await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
  const e = page.getByTestId('to-log').locator('[data-ref="og:1"]');
  await e.getByRole('button', { name: 'Piège', exact: true }).tap();
  await e.getByRole('button', { name: '« Pourcentage de » vs « variation en % »' }).tap();
  await page.getByRole('button', { name: 'Retour' }).tap();

  // TA générée, 1re affirmation fausse.
  const card = page.getByTestId('generators');
  await card.getByRole('button', { name: /Graphics Interpretation/ }).tap();
  await card.getByRole('button', { name: /Multi-Source Reasoning/ }).tap();
  await card.getByRole('button', { name: '5 questions' }).tap();
  await page.getByRole('button', { name: 'Correction en fin de séance' }).tap();
  await card.getByTestId('start-generated').tap();
  let last = '';
  for (let i = 0; i < 5; i++) {
    const view = page.locator('[data-gen-id]');
    await expect.poll(async () => view.getAttribute('data-gen-id')).not.toBe(last);
    last = (await view.getAttribute('data-gen-id'))!;
    const q = regenerate(last);
    if (q.kind !== 'TA') throw new Error('TA attendue');
    const [y, n] = taLabels(q.format);
    for (let k = 0; k < q.statements.length; k++) {
      const ans = i === 0 && k === 0 ? !q.statements[k]!.answer : q.statements[k]!.answer;
      await view.locator('.statements > li').nth(k).getByRole('radio', { name: ans ? y : n, exact: true }).tap();
    }
    await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
  }
  await expect(page.getByTestId('results')).toBeVisible();
  await page.getByRole('button', { name: 'Retour' }).tap();

  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: 'Refaire' }).tap();
  const tv = page.getByTestId('trap-variants');
  await expect(tv).toContainText('« Pourcentage de » vs « variation en % »');
  await expect(tv).toContainText('Table Analysis');
  // Erreur nommée de la TA → une nouvelle TA qui contient ce piège.
  await tv.getByTestId('trap-variant-gen').first().tap();
  await expect(page.locator('[data-gen-id^="gen:ta:"]')).toBeVisible();
  await page.getByRole('button', { name: 'Pause (reprendre plus tard)' }).tap();
  // Piège du carnet → entraîneur sur les sous-types correspondants.
  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: 'Refaire' }).tap();
  await page.getByTestId('trap-variants').getByTestId('trap-variant-drill').tap();
  await expect(page.getByTestId('drill-forced')).toContainText('piège ciblé');
  await page.getByTestId('drill-start').tap();
  await expect(page.getByTestId('drill-q')).toHaveAttribute('data-drill-id', /^gen:drill:(pct|frac):/);
});
