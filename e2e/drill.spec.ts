import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { regenerate } from '../src/gen/index';
import { msrLabels } from '../src/gen/msr';
import { regenerateDrill } from '../src/gen/drill';
import { fakePack } from '../tests/fixtures/fakeAtelier';

const at = (iso: string) => new Date(iso);
const FAKE = fakePack();

async function importPack(page: Page) {
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(FAKE)) });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
}

let lastRetry = false;
/** Répond à la question de l'entraîneur affichée (juste, ou faux si `wrong`) ; renvoie son identifiant. */
async function answerDrill(page: Page, wrong = false): Promise<string> {
  const q = page.getByTestId('drill-q');
  // Attendre la question suivante (une reprise peut avoir le même identifiant qu'une question passée).
  await expect(page.getByTestId('drill-feedback')).toHaveCount(0);
  const id = (await q.getAttribute('data-drill-id'))!;
  lastRetry = (await page.getByTestId('retry-tag').count()) > 0;
  const d = regenerateDrill(id);
  const v = wrong ? d.answer + 1 : d.answer;
  const text = Number.isInteger(v) ? String(v) : v.toFixed(4);
  await page.getByTestId('drill-input').fill(text);
  await page.getByTestId('drill-go').tap();
  await expect(page.getByTestId('drill-feedback')).toBeVisible();
  return id;
}

async function openDrill(page: Page, mode: 'Infini' | 'Sprint 3 min' | 'Série de 20') {
  await page.goto('./#/seance');
  await page.getByTestId('open-drill').tap();
  await expect(page.getByTestId('drill-setup')).toBeVisible();
  await page.getByRole('group', { name: 'Mode' }).getByRole('button', { name: mode }).tap();
  await page.getByTestId('drill-start').tap();
  await expect(page.getByTestId('drill-run')).toBeVisible();
}

test('entraîneur : Série de 20 au clavier numérique, reprise d’une erreur, bilan, erreur « Au carnet »', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-03T18:00:00+01:00'));
  await page.setViewportSize({ width: 320, height: 760 });
  await importPack(page);
  await openDrill(page, 'Série de 20');
  await expect(page.getByTestId('drill-input')).toHaveAttribute('inputmode', 'decimal');
  const ids: string[] = [];
  let retrySeenAt = -1;
  for (let i = 0; i < 20; i++) {
    if (i > 0) await page.getByTestId('drill-go').tap(); // « Suivante »
    ids.push(await answerDrill(page, i === 1));
    if (retrySeenAt < 0 && lastRetry) retrySeenAt = i;
    if (i === 0) {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    }
  }
  // L'erreur de la question 2 revient 4 à 8 questions plus tard (questions 6 à 10), à l'identique.
  expect(retrySeenAt).toBeGreaterThanOrEqual(5);
  expect(retrySeenAt).toBeLessThanOrEqual(9);
  expect(ids[retrySeenAt]).toBe(ids[1]);
  await page.getByTestId('drill-go').tap();
  await expect(page.getByTestId('drill-summary')).toContainText('Série terminée');
  await expect(page.getByTestId('drill-summary')).toContainText('19 / 20');
  // « Revoir » l'erreur : énoncé, ma réponse, bonne réponse, méthode et contrôle d'ordre de grandeur.
  await expect(page.getByTestId('drill-review-item')).toHaveCount(1);
  await page.getByTestId('drill-review-toggle').tap();
  await expect(page.getByTestId('drill-review')).toContainText('Ta réponse');
  await expect(page.getByTestId('drill-review')).toContainText('Check:');
  // Statistiques : 20 réponses comptées.
  await page.getByTestId('drill-stats').locator('summary').tap();
  await expect(page.getByTestId('drill-stats')).toContainText('14 derniers jours');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0); // tableaux larges : défilement dans leur cadre
  // Erreurs de calcul : pas au carnet d'elles-mêmes ; « Au carnet » en ajoute une.
  await page.getByTestId('drill-errors').locator('summary').tap();
  await expect(page.getByTestId('drill-errors')).toContainText('Erreurs de calcul (1)');
  await page.getByTestId('drill-to-log').tap();
  await expect(page.getByTestId('drill-errors')).toContainText('Au carnet.');
  await page.getByRole('link', { name: 'Erreurs' }).tap();
  await expect(page.locator('main')).toContainText('Entraîneur');
});

test('entraîneur : Sprint 3 min avec record', async ({ page }) => {
  await page.clock.install({ time: at('2026-12-03T18:00:00+01:00') });
  await importPack(page);
  await openDrill(page, 'Sprint 3 min');
  await answerDrill(page);
  await page.getByTestId('drill-go').tap();
  await answerDrill(page);
  await page.clock.runFor(181_000);
  await expect(page.getByTestId('drill-summary')).toContainText('Sprint terminé');
  await expect(page.getByTestId('drill-summary')).toContainText('2 / 2');
  await expect(page.getByTestId('drill-summary')).toContainText('Nouveau record de sprint');
});

let lastMsr = '';
/** Réponse juste à la question MSR affichée (après le passage à la question suivante). */
async function answerMsr(page: Page) {
  const view = page.locator('[data-gen-id]');
  await expect(view).toBeVisible();
  await expect.poll(async () => view.getAttribute('data-gen-id')).not.toBe(lastMsr);
  lastMsr = (await view.getAttribute('data-gen-id'))!;
  const q = regenerate(lastMsr);
  if (q.kind !== 'MSR') throw new Error('MSR attendue');
  const it = q.item;
  if (it.format === 'mc') await view.locator('.msr-options').getByRole('radio').nth(it.answer).tap();
  else {
    const [y, n] = msrLabels(it.format);
    for (let i = 0; i < it.statements.length; i++) await view.locator('.statements > li').nth(i).getByRole('radio', { name: it.statements[i]!.answer ? y : n, exact: true }).tap();
  }
  await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
}

async function freshDevice(browser: Browser, opts: object) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
  });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(at('2026-12-03T18:00:00+01:00'));
  await importPack(page);
  return { ctx, page };
}

test('question douteuse (MSR) : après correction, puis avant de répondre ; « À examiner », copie, retrait, transfert entre appareils', async ({ browser }, info) => {
  const a = await freshDevice(browser, info.project.use);
  const page = a.page;
  await page.goto('./#/seance');
  const card = page.getByTestId('generators');
  await card.getByRole('button', { name: /Table Analysis/ }).tap();
  await card.getByRole('button', { name: /Graphics Interpretation/ }).tap();
  await card.getByRole('button', { name: '5 questions' }).tap();
  await page.getByRole('button', { name: 'Correction immédiate' }).tap();
  await card.getByTestId('start-generated').tap();
  // Q1 : répondue, puis marquée douteuse après la correction.
  await answerMsr(page);
  await page.getByTestId('flag-doubtful').tap();
  await expect(page.getByTestId('flagged')).toBeVisible();
  await page.getByRole('button', { name: 'Suivante' }).tap();
  // Q2 : marquée avant de répondre → passée sans être comptée.
  await expect.poll(async () => page.locator('[data-gen-id]').getAttribute('data-gen-id')).not.toBe(lastMsr);
  lastMsr = (await page.locator('[data-gen-id]').getAttribute('data-gen-id'))!;
  page.once('dialog', (d) => void d.accept());
  await page.getByTestId('flag-doubtful').tap();
  // Q3 … Q6 : répondues justes.
  for (let i = 0; i < 4; i++) {
    await answerMsr(page);
    await page.getByRole('button', { name: i === 3 ? 'Voir le résultat' : 'Suivante' }).tap();
  }
  await expect(page.getByTestId('score')).toHaveText('4 / 4');
  await expect(page.getByTestId('excluded')).toContainText('1 douteuse exclue');
  // Retirer « douteuse » depuis le détail : la question revient dans le score.
  await page.getByRole('button', { name: 'Retirer « douteuse »' }).tap();
  await expect(page.getByTestId('score')).toHaveText('5 / 5');
  await page.getByRole('button', { name: 'Douteuse', exact: true }).first().tap();
  await expect(page.getByTestId('score')).toHaveText('4 / 4');
  // « Revoir » une question douteuse : l'ensemble MSR réaffiché avec ses onglets.
  const review = page.getByTestId('gen-review');
  await expect(review.getByTestId('gen-review-item')).toHaveCount(1);
  await review.getByTestId('gen-review-toggle').tap();
  await expect(review.getByRole('tab').first()).toBeVisible();
  await review.getByRole('tab').nth(1).tap();
  await expect(review.getByTestId('msr-panel')).toContainText('From:');
  await expect(review.getByTestId('gen-feedback').first()).toBeVisible();

  // Plus › À examiner : 2 questions, copie.
  await page.goto('./#/plus');
  const panel = page.getByTestId('flags-panel');
  await expect(panel).toContainText('À examiner (2)');
  await expect(panel.getByTestId('flag-item')).toHaveCount(2);
  await expect(panel).toContainText('passée avant de répondre');
  if (info.project.name === 'android-pixel7') await a.ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await panel.getByTestId('copy-flags').tap();
  await expect(panel.getByTestId('copy-status')).toBeVisible();
  if (info.project.name === 'android-pixel7') {
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('gen:msr:1:');
    expect(clip).toContain('Ma réponse');
    expect(clip).toContain('Réponse attendue');
  }

  // Transfert : la sauvegarde garde les marquages ; un retrait sur l'autre appareil revient par sa sauvegarde.
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-backup').tap()]);
  const backup = readFileSync((await dl.path())!);
  const b = await freshDevice(browser, info.project.use);
  await b.page.goto('./#/plus');
  await b.page.getByTestId('backup-input').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: backup });
  await expect(b.page.getByTestId('data-report')).toContainText('Sauvegarde importée');
  await expect(b.page.getByTestId('flags-panel')).toContainText('À examiner (2)');
  await b.page.getByTestId('flags-panel').getByRole('button', { name: 'Retirer' }).first().tap();
  await expect(b.page.getByTestId('flags-panel')).toContainText('À examiner (1)');
  const [dl2] = await Promise.all([b.page.waitForEvent('download'), b.page.getByTestId('export-backup').tap()]);
  await page.goto('./#/plus');
  await page.getByTestId('backup-input').setInputFiles({ name: 's2.json', mimeType: 'application/json', buffer: readFileSync((await dl2.path())!) });
  await expect(page.getByTestId('data-report')).toContainText('Sauvegarde importée');
  await expect(page.getByTestId('flags-panel')).toContainText('À examiner (1)');
  await a.ctx.close();
  await b.ctx.close();
});

test('entraîneur : question douteuse après la réponse (exclue des statistiques)', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-03T18:00:00+01:00'));
  await importPack(page);
  await openDrill(page, 'Infini');
  await answerDrill(page, true);
  await page.getByTestId('flag-doubtful').tap();
  await expect(page.getByTestId('flagged')).toBeVisible();
  await page.getByRole('button', { name: 'Terminer' }).tap();
  await page.getByTestId('drill-errors').locator('summary').tap();
  await expect(page.getByTestId('drill-errors')).toContainText('Erreurs de calcul (0)');
  await page.goto('./#/plus');
  await expect(page.getByTestId('flags-panel')).toContainText('DRILL');
});
