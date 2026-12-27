import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { Pack } from '../src/domain/pack';
import { fakePack } from '../tests/fixtures/fakeAtelier';

const at = (iso: string) => new Date(iso);
const FAKE = fakePack();
const REAL_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'import', 'gmat-pack-prive.json');

async function importPack(page: Page, pack: Pack) {
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({
    name: 'gmat-pack-prive.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(pack)),
  });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
}

function keyOf(pack: Pack, label: string): string {
  const [short, n] = label.split(' ');
  const book = short === 'OG' ? 'og' : short === 'QRv' ? 'qr' : 'vr';
  const ref = `${book}:${n}`;
  for (const q of pack.questions) for (const r of q.refs) if (r.ref === ref) return r.key ?? '';
  throw new Error(`Référence inconnue : ${ref}`);
}

const wrong = (k: string) => 'ABCDE'.replace(k, '')[0]!;

async function startRange(page: Page, range: string, mode: 'end' | 'immediate' = 'end') {
  await page.getByRole('link', { name: 'Séance' }).tap();
  await page.getByTestId('range-input').fill(range);
  await page.getByRole('button', { name: mode === 'end' ? 'Correction en fin de séance' : 'Correction immédiate' }).tap();
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  await expect(page.getByTestId('player')).toBeVisible();
}

async function answer(page: Page, letter: string, guess = false) {
  const bar = page.locator('.answer-bar');
  await bar.getByRole('button', { name: letter, exact: true }).tap();
  if (guess) await bar.getByRole('button', { name: 'J’ai deviné' }).tap();
  await bar.getByRole('button', { name: 'Valider' }).tap();
}

test('séance « CR OG 620–634 » chronométrée, corrigée en fin de séance', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
  await importPack(page, FAKE);
  await startRange(page, '620-634');
  await expect(page.getByTestId('timer')).toContainText('cible 1:57');
  await expect(page.getByTestId('calc-toggle')).toHaveCount(0); // pas de calculatrice en Verbal

  // Réponses en bas d'écran, cibles tactiles ≥ 44 px.
  const vp = page.viewportSize()!;
  const a = await page.locator('.answers .ans').first().boundingBox();
  expect(a!.height).toBeGreaterThanOrEqual(44);
  if (vp.width < 900) expect(a!.y).toBeGreaterThan(vp.height / 2); // téléphone, iPad portrait : au pouce
  else expect(a!.x).toBeGreaterThan(vp.width / 2); // iPad paysage : colonne de droite
  await expect(page.locator('.answers')).toBeInViewport();

  for (let i = 0; i < 15; i++) {
    const label = `OG ${620 + i}`;
    await expect(page.getByTestId('q-ref')).toHaveText(label);
    const k = keyOf(FAKE, label);
    if (i < 10) await answer(page, k);
    else if (i === 10) await answer(page, k, true); // juste mais deviné
    else await answer(page, wrong(k));
  }
  const res = page.getByTestId('results');
  await expect(res).toBeVisible();
  await expect(page.getByTestId('score')).toHaveText('11 / 15');
  await expect(res).toContainText('10 / 15'); // règle 70/50 : deviné = faux
  await expect(page.getByTestId('to-log')).toContainText('Au carnet (5)');
  await expect(page.getByTestId('to-log').getByTestId('log-entry')).toHaveCount(5);
  await expect(page.getByTestId('rule')).toContainText('Critical Reasoning Easy : 67 %');
  await expect(page.getByTestId('detail').locator('tbody tr')).toHaveCount(15);
  // Tableau de détail large : il défile dans son cadre, la page ne déborde jamais (sinon le téléphone dézoome).
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Le plan voit la séance comme faite.
  await page.getByRole('button', { name: 'Retour' }).tap();
  await page.getByRole('link', { name: 'Plan' }).tap();
  await page.locator('details[data-week="S1"] summary').tap();
  await expect(page.locator('[data-item="S1-CR-OG-620-634"]')).toHaveAttribute('data-state', 'faite');
  await expect(page.locator('[data-item="S1-CR-OG-620-634"]')).toContainText('15/15 faites');
});

/** Passage en arrière-plan (ouvrir le PDF) puis retour. */
async function leaveAndReturn(page: Page) {
  for (const state of ['hidden', 'visible'])
    await page.evaluate((v) => {
      Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await page.waitForTimeout(400); // laisse l'enregistrement et l'affichage se faire
}

for (const mode of ['end', 'immediate'] as const)
  test(`quitter l’appli pendant la séance ne la fait pas revenir en arrière (correction ${mode})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
    await importPack(page, FAKE);
    await startRange(page, '620-623', mode);
    for (let i = 0; i < 4; i++) {
      const label = `OG ${620 + i}`;
      await expect(page.getByTestId('q-ref')).toHaveText(label);
      await leaveAndReturn(page);
      await expect(page.getByTestId('q-ref')).toHaveText(label);
      await answer(page, keyOf(FAKE, label));
      if (mode === 'immediate') {
        await expect(page.getByTestId('feedback')).toBeVisible();
        await leaveAndReturn(page); // pendant la correction, dès la première question
        expect(errors).toEqual([]);
        await expect(page.getByTestId('q-ref')).toHaveText(label);
        await page.getByRole('button', { name: i < 3 ? 'Suivante' : /Suivante|Terminer|résultat/i }).tap();
      }
      if (i === 1) {
        // L'état enregistré est lui aussi le bon : un rechargement reprend à la 3e question.
        await expect(page.getByTestId('q-ref')).toHaveText('OG 622');
        await leaveAndReturn(page);
        await page.reload();
      }
    }
    await expect(page.getByTestId('score')).toHaveText('4 / 4');
    await expect(page.getByTestId('detail').locator('tbody tr')).toHaveCount(4);
    expect(errors).toEqual([]);
  });

test('démarrer depuis Aujourd’hui, recharger, mettre en pause, reprendre au même endroit', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
  await importPack(page, FAKE);
  await page.goto('./#/aujourdhui');
  const row = page.locator('[data-kind="session"]').filter({ hasText: 'CR OG 620–634' });
  await row.getByRole('button', { name: 'Démarrer' }).tap();
  await expect(page.getByTestId('q-ref')).toHaveText('OG 620');
  await answer(page, keyOf(FAKE, 'OG 620'));
  await expect(page.getByTestId('q-ref')).toHaveText('OG 621');
  // Un rechargement (onglet fermé, appli tuée) garde la séance ouverte.
  await page.reload();
  await expect(page.getByTestId('q-ref')).toHaveText('OG 621');

  // Pause : le lecteur se ferme vraiment, la séance attend dans Séance et dans Aujourd'hui.
  await page.getByRole('button', { name: 'Pause (reprendre plus tard)' }).tap();
  await expect(page.getByTestId('player')).toHaveCount(0);
  await expect(page.getByTestId('paused')).toContainText('question 2/15');
  await page.getByRole('link', { name: 'Aujourd’hui' }).tap();
  const resume = page.getByTestId('today-resume');
  await expect(resume).toContainText('Séance en pause');
  await page.reload();
  await expect(page.getByTestId('today-resume')).toContainText('question 2/15');

  // Reprendre depuis Aujourd'hui : même question, la séance continue jusqu'au bout.
  await page.getByTestId('today-resume').getByRole('button', { name: 'Reprendre' }).tap();
  await expect(page.getByTestId('q-ref')).toHaveText('OG 621');
  await page.getByRole('button', { name: 'Pause (reprendre plus tard)' }).tap();
  await page.getByTestId('paused').getByRole('button', { name: 'Reprendre' }).tap();
  await expect(page.getByTestId('q-ref')).toHaveText('OG 621');
  for (let n = 621; n <= 634; n++) {
    await expect(page.getByTestId('q-ref')).toHaveText(`OG ${n}`);
    await answer(page, keyOf(FAKE, `OG ${n}`));
  }
  await expect(page.getByTestId('score')).toHaveText('15 / 15');
  await page.getByRole('link', { name: 'Aujourd’hui' }).tap();
  await expect(page.getByTestId('today-resume')).toHaveCount(0);
});

test('correction immédiate : bonne réponse affichée, puis question suivante', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
  await importPack(page, FAKE);
  await startRange(page, '620-621', 'immediate');
  const k = keyOf(FAKE, 'OG 620');
  await answer(page, wrong(k));
  await expect(page.getByTestId('feedback')).toContainText(`Faux · bonne réponse : ${k}`);
  await expect(page.getByTestId('q-ref')).toHaveText('OG 620');
  await page.getByRole('button', { name: 'Suivante' }).tap();
  await expect(page.getByTestId('q-ref')).toHaveText('OG 621');
  await answer(page, keyOf(FAKE, 'OG 621'));
  await expect(page.getByTestId('feedback')).toContainText('Juste');
  await page.getByRole('button', { name: 'Voir le résultat' }).tap();
  await expect(page.getByTestId('score')).toHaveText('1 / 2');
});

test('Data Insights : calculatrice en DS, auto-correction par colonne en TPA', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
  await importPack(page, FAKE);
  await startRange(page, '286, 408');
  await expect(page.getByTestId('timer')).toContainText('cible 2:15');
  await page.getByTestId('calc-toggle').tap();
  const calc = page.getByTestId('calculator');
  for (const k of ['1', '2', '×', '3', '=']) await calc.getByRole('button', { name: k, exact: true }).tap();
  await expect(calc.locator('output')).toHaveText('36');
  // CE efface la saisie, AC efface tout.
  for (const k of ['+', '9']) await calc.getByRole('button', { name: k, exact: true }).tap();
  await calc.getByRole('button', { name: 'Effacer la saisie' }).tap();
  for (const k of ['4', '=']) await calc.getByRole('button', { name: k, exact: true }).tap();
  await expect(calc.locator('output')).toHaveText('40');
  await calc.getByRole('button', { name: 'Tout effacer' }).tap();
  await expect(calc.locator('output')).toHaveText('0');
  // Masquer puis réafficher garde la valeur.
  await calc.getByRole('button', { name: '7', exact: true }).tap();
  await page.getByTestId('calc-toggle').tap();
  await page.getByTestId('calc-toggle').tap();
  await expect(calc.locator('output')).toHaveText('7');
  await answer(page, keyOf(FAKE, 'OG 286'));
  await expect(page.getByTestId('q-ref')).toHaveText('OG 408');
  await expect(page.getByTestId('tpa')).toBeVisible();
  const valider = page.locator('.answer-bar').getByRole('button', { name: 'Valider' });
  await expect(valider).toBeDisabled();
  await page.getByRole('group', { name: 'Colonne 1' }).getByRole('button', { name: 'Juste' }).tap();
  await page.getByRole('group', { name: 'Colonne 2' }).getByRole('button', { name: 'Faux' }).tap();
  await valider.tap();
  await expect(page.getByTestId('score')).toHaveText('1 / 2'); // TPA : pas de point partiel
});

test('RC : passage affiché et lecture ajoutée à la cible de la 1re question', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
  await importPack(page, FAKE);
  await startRange(page, '456-458');
  await expect(page.getByTestId('passage')).toContainText('Passage OG 456–458');
  await expect(page.getByTestId('timer')).toContainText('cible 3:27');
  await answer(page, keyOf(FAKE, 'OG 456'));
  await expect(page.getByTestId('timer')).toContainText('cible 1:57');
});

test('Split View 1/3 (320 px) : lecteur utilisable sans défilement horizontal', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
  await page.setViewportSize({ width: 320, height: 700 });
  await importPack(page, FAKE);
  await startRange(page, '620-622');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  for (const k of ['A', 'E']) await expect(page.locator('.answers').getByRole('button', { name: k, exact: true })).toBeInViewport();
  await expect(page.getByTestId('timer')).toBeInViewport();
});

// Vrai pack : seulement sur le Mac qui l'a (jamais en CI). Critère de fin de V1 :
// « une séance CR OG 620–634 se joue chronométrée et sa correction concorde avec le pack ».
test('vrai pack (local) : CR OG 620–634 corrigée en concordance avec le pack', async ({ page }) => {
  test.skip(!existsSync(REAL_PATH), 'pack privé absent (CI)');
  const real = JSON.parse(readFileSync(REAL_PATH, 'utf8')) as Pack;
  await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
  await importPack(page, real);
  await startRange(page, '620-634');
  for (let i = 0; i < 15; i++) {
    const label = `OG ${620 + i}`;
    await expect(page.getByTestId('q-ref')).toHaveText(label);
    const k = keyOf(real, label);
    await answer(page, i % 5 === 4 ? wrong(k) : k);
  }
  await expect(page.getByTestId('score')).toHaveText('12 / 15');
});

test('VRv 239 / OG 741 : deux questions distinctes, plus aucun blocage', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-11-28T09:00:00+01:00'));
  await importPack(page, FAKE);
  await page.getByRole('link', { name: 'Séance' }).tap();
  await page.getByTestId('range-input').fill('738-745');
  await expect(page.getByTestId('compose-preview')).toContainText('8 questions');
  await page.getByRole('link', { name: 'Plan' }).tap();
  await expect(page.getByTestId('blocked')).toHaveCount(0);
  await page.locator('details[data-week="S8-B"] summary').tap();
  await expect(page.locator('[data-item="S8-B-CR-OG-738-770"]')).not.toContainText('bloquée');
});
