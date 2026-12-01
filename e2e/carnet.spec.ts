import { expect, test, type Page } from '@playwright/test';
import type { Pack } from '../src/domain/pack';
import { fakePack } from '../tests/fixtures/fakeAtelier';

const at = (iso: string) => new Date(iso);
const FAKE = fakePack();
const keyOf = (n: number) => FAKE.questions.find((q) => q.id === `og:${n}`)!.refs[0]!.key!;
const wrong = (k: string) => 'ABCDE'.replace(k, '')[0]!;

async function importPack(page: Page, pack: Pack) {
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
}

async function answer(page: Page, n: number, letter: string, guess = false) {
  await expect(page.getByTestId('q-ref')).toHaveText(`OG ${n}`);
  const bar = page.locator('.answer-bar');
  await bar.getByRole('button', { name: letter, exact: true }).tap();
  if (guess) await bar.getByRole('button', { name: 'J’ai deviné' }).tap();
  await bar.getByRole('button', { name: 'Valider' }).tap();
}

test('carnet : erreurs saisies en 3 touches, rappel de règle, J+3 refait, cycle relancé', async ({ page }) => {
  // 28 nov. : séance avec une faute et une réponse devinée.
  await page.clock.setFixedTime(at('2026-11-28T10:00:00+01:00'));
  await importPack(page, FAKE);
  await page.goto('./#/seance');
  await page.getByTestId('range-input').fill('620-624');
  await page.getByRole('button', { name: 'Correction en fin de séance' }).tap();
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  await answer(page, 620, wrong(keyOf(620)));
  await answer(page, 621, keyOf(621), true);
  for (const n of [622, 623, 624]) await answer(page, n, keyOf(n));

  const log = page.getByTestId('to-log');
  await expect(log).toContainText('Au carnet (2)');
  const e620 = log.locator('[data-ref="og:620"]');
  const e621 = log.locator('[data-ref="og:621"]');
  await expect(e620).toContainText('Faux');
  await expect(e621).toContainText('Juste au hasard');

  // 1re ligne : Piège (1 touche) + type de piège (2e touche).
  await e620.getByRole('button', { name: 'Piège', exact: true }).tap();
  await e620.getByRole('button', { name: 'CR : conclusion mal identifiée' }).tap();
  await expect(e620.getByTestId('missing-rule')).toBeVisible();
  await expect(page.getByTestId('rule-reminder')).toContainText('1 erreur « Concept » ou « Piège » sans correction / règle');
  // 2e ligne : Lecture (1 touche) — pas de règle exigée.
  await e621.getByRole('button', { name: 'Lecture', exact: true }).tap();
  await expect(e621.getByTestId('missing-rule')).toHaveCount(0);
  // La règle écrite fait disparaître le rappel.
  await e620.getByTestId('rule-input').fill('Souligner la conclusion avant de lire les options.');
  await e620.getByTestId('rule-input').blur();
  await expect(page.getByTestId('rule-reminder')).toHaveCount(0);

  // Onglet Erreurs : 2 lignes, rien de dû avant J+3.
  await page.getByRole('button', { name: 'Retour' }).tap();
  await page.getByRole('link', { name: 'Erreurs' }).tap();
  await expect(page.getByRole('tab', { name: /Carnet \(2\)/ })).toBeVisible();
  await expect(page.getByTestId('review-list')).toContainText('Aucune révision due aujourd’hui');
  await page.getByRole('tab', { name: /Carnet/ }).tap();
  const nb620 = page.getByTestId('notebook').locator('[data-ref="og:620"]');
  await expect(nb620.getByTestId('rule-input')).toHaveValue('Souligner la conclusion avant de lire les options.');
  await expect(nb620.getByRole('button', { name: 'Piège', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(nb620.getByRole('button', { name: 'CR : conclusion mal identifiée' })).toHaveAttribute('aria-pressed', 'true');

  // 2 déc. (mercredi, sur site) : J+3 en retard d'1 jour pour les deux.
  await page.clock.setFixedTime(at('2026-12-02T08:00:00+01:00'));
  await page.goto('./#/aujourdhui');
  const rev = page.locator('[data-kind="reviews"]');
  await expect(rev).toContainText('Révisions J+3 / J+10 : 2 dues');
  await expect(rev).toContainText('2 tiennent aujourd’hui');
  await rev.getByRole('button', { name: 'Réviser (2)' }).tap();
  await answer(page, 620, keyOf(620)); // refaite juste : J+3 cochée
  await answer(page, 621, wrong(keyOf(621))); // encore ratée : cycle relancé
  await expect(page.getByTestId('review-outcome')).toContainText('1 cochée');
  await expect(page.getByTestId('review-outcome')).toContainText('1 relancée');
  await expect(page.getByTestId('rule')).toBeHidden(); // pas de règle 70/50 en révision

  await page.getByRole('button', { name: 'Retour' }).tap();
  await page.getByRole('link', { name: 'Erreurs' }).tap();
  await expect(page.getByRole('tab', { name: /Carnet \(3\)/ })).toBeVisible();
  await expect(page.getByTestId('review-list')).toContainText('Aucune révision due aujourd’hui');
  await page.getByText(/À venir/).tap();
  // OG 620 : J+10 = max(28 nov. + 10, 2 déc. + 7) = 9 déc. ; OG 621 relancée : J+3 le 5 déc.
  await expect(page.getByTestId('review-list')).toContainText('OG 621 · J+3 le samedi 5 déc.');
  await expect(page.getByTestId('review-list')).toContainText('OG 620 · J+10 le mercredi 9 déc.');
});

test('champs libres : enregistrés pendant la frappe (≈ 1 s) et au passage en arrière-plan', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-28T10:00:00+01:00'));
  await importPack(page, FAKE);
  await page.goto('./#/seance');
  await page.getByTestId('range-input').fill('620-621');
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  await answer(page, 620, wrong(keyOf(620)));
  await answer(page, 621, wrong(keyOf(621)));
  const e620 = page.getByTestId('to-log').locator('[data-ref="og:620"]');
  const e621 = page.getByTestId('to-log').locator('[data-ref="og:621"]');

  // Lecture directe de la base, sans quitter l'écran (quitter l'écran enregistre aussi).
  const stored = (ref: string, field: 'rule' | 'broke') =>
    page.evaluate(
      ([r, f]) =>
        new Promise<string>((resolve, reject) => {
          const req = indexedDB.open('gmat-coach');
          req.onsuccess = () => {
            const all = req.result.transaction('logEntries').objectStore('logEntries').getAll();
            all.onsuccess = () => resolve((all.result as Array<Record<string, string>>).find((e) => e.ref === r)?.[f] ?? '');
            all.onerror = () => reject(all.error);
          };
        }),
      [ref, field] as const,
    );

  // 1) Frappe sans quitter le champ : rien tout de suite, enregistré après ~1 s sans saisie.
  await e620.getByTestId('rule-input').pressSequentially('Tester x = 0');
  expect(await stored('og:620', 'rule')).toBe('');
  await expect.poll(() => stored('og:620', 'rule'), { timeout: 3000 }).toBe('Tester x = 0');
  await expect(e620.getByTestId('rule-input')).toBeFocused(); // le curseur reste dans le champ

  // 2) Frappe puis passage immédiat en arrière-plan : enregistré sans attendre le délai.
  await e621.getByTestId('broke-input').pressSequentially('Lu trop vite');
  expect(await stored('og:621', 'broke')).toBe('');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => stored('og:621', 'broke'), { timeout: 500 }).toBe('Lu trop vite');
});
