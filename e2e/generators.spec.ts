import { expect, test, type Page } from '@playwright/test';
import { regenerate } from '../src/gen/index';
import { taLabels } from '../src/gen/ta';
import { msrLabels } from '../src/gen/msr';
import { fakePack } from '../tests/fixtures/fakeAtelier';

const at = (iso: string) => new Date(iso);

async function importPack(page: Page) {
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fakePack())) });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
}

let lastId = '';

/** Répond à la question générée affichée : juste, ou faux sur le 1er élément si `wrong`. */
async function answerGenerated(page: Page, wrong = false) {
  const view = page.locator('[data-gen-id]');
  await expect(view).toBeVisible();
  // Attendre que l'écran soit bien passé à la question suivante (sinon on lirait l'ancienne).
  await expect.poll(async () => view.getAttribute('data-gen-id')).not.toBe(lastId);
  const id = (await view.getAttribute('data-gen-id'))!;
  lastId = id;
  const q = regenerate(id);
  if (q.kind === 'TA') {
    const [yes, no] = taLabels(q.format);
    const items = view.locator('.statements > li');
    for (let i = 0; i < q.statements.length; i++) {
      const ans = wrong && i === 0 ? !q.statements[i]!.answer : q.statements[i]!.answer;
      await items.nth(i).getByRole('radio', { name: ans ? yes : no, exact: true }).tap();
    }
  } else if (q.kind === 'MSR') {
    const it = q.item;
    if (it.format === 'mc') {
      const k = wrong ? (it.answer + 1) % 5 : it.answer;
      await view.locator('.msr-options').getByRole('radio').nth(k).tap();
    } else {
      const [yes, no] = msrLabels(it.format);
      const items = view.locator('.statements > li');
      for (let i = 0; i < it.statements.length; i++) {
        const ans = wrong && i === 0 ? !it.statements[i]!.answer : it.statements[i]!.answer;
        await items.nth(i).getByRole('radio', { name: ans ? yes : no, exact: true }).tap();
      }
    }
  } else if (q.kind === 'TPA') {
    const rows = view.locator('.tpa-table tbody tr');
    for (const c of [0, 1]) await rows.nth(wrong && c === 0 ? (q.answers[0] + 1) % q.options.length : q.answers[c]!).getByRole('radio').nth(c).tap();
  } else if (q.kind === 'DS') {
    await view.locator('.msr-options').getByRole('radio').nth(wrong ? (q.answer + 1) % 5 : q.answer).tap();
  } else {
    for (let i = 0; i < q.blanks.length; i++) {
      const b = q.blanks[i]!;
      const k = wrong && i === 0 ? (b.answer + 1) % b.options.length : b.answer;
      // Par valeur seulement : un libellé « 2 » ne doit pas être confondu avec la valeur « 2 ».
      await view.getByTestId(`gi-select-${i}`).selectOption({ value: String(k) });
    }
  }
  await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
  return id;
}

test('séance générée (TA + GI + MSR cochés par défaut) : correction immédiate, erreur au carnet marquée « générée »', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-02T18:00:00+01:00'));
  await importPack(page);
  await page.goto('./#/seance');
  const card = page.getByTestId('generators');
  await expect(card).toContainText('Table Analysis · niv. 1');
  for (const t of [/Table Analysis/, /Graphics Interpretation/, /Multi-Source Reasoning/])
    await expect(card.getByRole('button', { name: t })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: '5 questions' }).tap();
  await expect(card.getByTestId('start-generated')).toHaveText('Générer 5 questions (dont 1 ensemble MSR de 3)');
  await page.getByRole('button', { name: 'Correction immédiate' }).tap();
  await card.getByTestId('start-generated').tap();
  await expect(page.getByTestId('player')).toBeVisible();
  await expect(page.getByTestId('timer')).toContainText('cible 2:15');
  await expect(page.getByTestId('calc-toggle')).toBeVisible(); // Data Insights : calculatrice

  for (let i = 0; i < 5; i++) {
    await answerGenerated(page, i === 1);
    const fb = page.getByTestId('gen-feedback').first();
    await expect(fb).toBeVisible();
    if (i === 1) await expect(page.getByTestId('gen-feedback').filter({ hasText: 'Incorrect' })).toHaveCount(1);
    await page.getByRole('button', { name: i === 4 ? 'Voir le résultat' : 'Suivante' }).tap();
  }
  await expect(page.getByTestId('score')).toHaveText('4 / 5');
  await expect(page.getByTestId('rule')).toBeHidden(); // pas de règle 70/50 officielle pour des questions générées
  await expect(page.getByTestId('detail')).toContainText('générée');
  await expect(page.getByTestId('to-log')).toContainText('Au carnet (1)');
  await expect(page.getByTestId('to-log').getByText('générée', { exact: true })).toBeVisible();
  // « Revoir » : la question ratée est réaffichée avec ma réponse, la bonne réponse et l'explication.
  const review = page.getByTestId('gen-review');
  await expect(review.getByTestId('gen-review-item')).toHaveCount(1);
  await review.getByTestId('gen-review-toggle').tap();
  await expect(review.locator('[data-gen-id]')).toBeVisible();
  await expect(review.getByTestId('gen-feedback').filter({ hasText: 'Incorrect' })).toHaveCount(1);
  await review.getByTestId('gen-review-toggle').tap();
  await expect(review.locator('[data-gen-id]')).toHaveCount(0);

  // Statistiques séparées : le plan ne compte aucune question officielle comme faite.
  await page.getByRole('button', { name: 'Retour' }).tap();
  await page.getByRole('link', { name: 'Plan' }).tap();
  await page.locator('details[data-week="S1"] summary').tap();
  await expect(page.locator('[data-item="S1-CR-OG-620-634"]')).toContainText('0/15 faites');
});

test('vendredi 18 déc. (S4) : séance générée du plan, démarrée depuis Aujourd’hui puis cochée dans le Plan', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-18T08:00:00+01:00'));
  await importPack(page);
  await page.goto('./#/aujourdhui');
  const row = page.locator('[data-kind="session"]').filter({ hasText: '10 questions Data Insights générées' });
  await expect(row).toContainText('10 questions générées · Table Analysis / Graphics Interpretation / Multi-Source Reasoning');
  await expect(row.getByRole('button', { name: 'Marquer fait' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Démarrer' }).tap();
  const ids: string[] = [];
  for (let i = 0; i < 10; i++) ids.push(await answerGenerated(page));
  await expect(page.getByTestId('score')).toHaveText('10 / 10');
  // 1 ensemble MSR (3 questions consécutives) + 7 TA/GI.
  const msr = ids.filter((x) => x.startsWith('gen:msr:'));
  expect(msr).toHaveLength(3);
  expect(ids.slice(ids.indexOf(msr[0]!), ids.indexOf(msr[0]!) + 3)).toEqual(msr);
  await page.getByRole('button', { name: 'Retour' }).tap();
  await page.getByRole('link', { name: 'Plan' }).tap();
  await expect(page.locator('[data-item="S4-GEN-DI"]')).toHaveAttribute('data-state', 'faite');
});

test('niveau automatique : 2 séances ≥ 70 % → niveau 2, avec « Annuler »', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-02T18:00:00+01:00'));
  await importPack(page);
  for (let s = 0; s < 2; s++) {
    await page.goto('./#/seance');
    const card = page.getByTestId('generators');
    await card.getByRole('button', { name: /Graphics Interpretation/ }).tap(); // TA seulement
    await card.getByRole('button', { name: /Multi-Source Reasoning/ }).tap();
    await card.getByRole('button', { name: '5 questions' }).tap();
    await page.getByRole('button', { name: 'Correction en fin de séance' }).tap();
    await card.getByTestId('start-generated').tap();
    for (let i = 0; i < 5; i++) await answerGenerated(page);
    await expect(page.getByTestId('score')).toHaveText('5 / 5');
    if (s === 0) {
      await expect(page.getByTestId('gen-adjust')).toHaveCount(0); // une seule séance : pas encore
      await page.getByRole('button', { name: 'Retour' }).tap();
    }
  }
  const adj = page.getByTestId('gen-adjust');
  await expect(adj).toContainText('Table Analysis généré : 100 %, 100 % sur 2 séances → niveau 2.');
  await page.getByRole('button', { name: 'Retour' }).tap();
  await expect(page.getByTestId('generators')).toContainText('Table Analysis · niv. 2');
  // Annuler depuis le résultat d'une nouvelle séance n'est pas possible ; on rejoue l'annulation sur la carte.
  await page.goto('./#/seance');
  await page.getByTestId('generators').getByRole('button', { name: /Graphics Interpretation/ }).tap();
  await page.getByTestId('generators').getByRole('button', { name: /Multi-Source Reasoning/ }).tap();
  await page.getByTestId('generators').getByRole('button', { name: '5 questions' }).tap();
  await page.getByTestId('generators').getByTestId('start-generated').tap();
  for (let i = 0; i < 5; i++) await answerGenerated(page, true);
  // 0 % au niveau 2 → retour au niveau 1, puis « Annuler » garde le niveau 2.
  await expect(page.getByTestId('gen-adjust')).toContainText('sous 50 % → niveau 1');
  await page.getByTestId('gen-adjust').getByRole('button', { name: 'Annuler (rester au niveau 2)' }).tap();
  await expect(page.getByTestId('gen-adjust')).toContainText('Annulé : niveau 2 conservé.');
  await page.getByRole('button', { name: 'Retour' }).tap();
  await expect(page.getByTestId('generators')).toContainText('Table Analysis · niv. 2');
});

/** Séance MSR seule (1 ensemble = 3 questions), correction immédiate. */
async function startMsrSet(page: Page) {
  await page.goto('./#/seance');
  const card = page.getByTestId('generators');
  await card.getByRole('button', { name: /Table Analysis/ }).tap(); // décoche TA
  await card.getByRole('button', { name: /Graphics Interpretation/ }).tap(); // décoche GI (MSR cochée par défaut)
  await expect(card.getByRole('button', { name: /Multi-Source Reasoning/ })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: '5 questions' }).tap();
  await page.getByRole('button', { name: 'Correction immédiate' }).tap();
  await expect(card.getByTestId('start-generated')).toHaveText('Générer 6 questions (dont 2 ensembles MSR de 3)');
  await card.getByTestId('start-generated').tap();
}

test('MSR : onglets, +60 s à la 1re question de l’ensemble, erreur au carnet', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-03T18:00:00+01:00'));
  await importPack(page);
  await startMsrSet(page);
  const view = page.getByTestId('gen-msr');
  await expect(view).toBeVisible();
  await expect(page.getByTestId('timer')).toContainText('cible 3:15'); // 2:15 + 1:00 de lecture
  // Onglets : un seul visible à la fois ; Table d'abord, puis Email.
  const tabs = view.getByRole('tab');
  expect(await tabs.count()).toBeGreaterThanOrEqual(2);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('msr-table')).toBeVisible();
  await tabs.nth(1).tap();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('msr-panel')).toContainText('From:');
  await expect(page.getByTestId('msr-table')).toHaveCount(0);
  // Q1 juste, Q2 fausse, Q3 juste.
  for (let i = 0; i < 3; i++) {
    await answerGenerated(page, i === 1);
    await expect(page.getByTestId('gen-feedback').first()).toBeVisible();
    if (i === 0) {
      await page.getByRole('button', { name: 'Suivante' }).tap();
      await expect(page.getByTestId('timer')).toContainText('cible 2:15'); // même ensemble : pas de 2e lecture
    } else await page.getByRole('button', { name: 'Suivante' }).tap();
  }
  await expect(page.getByTestId('timer')).toContainText('cible 3:15'); // nouvel ensemble
  for (let i = 0; i < 3; i++) {
    await answerGenerated(page);
    await page.getByRole('button', { name: i === 2 ? 'Voir le résultat' : 'Suivante' }).tap();
  }
  await expect(page.getByTestId('score')).toHaveText('5 / 6');
  await expect(page.getByTestId('detail')).toContainText('q2/3');
  await expect(page.getByTestId('to-log')).toContainText('Au carnet (1)');
  await expect(page.getByTestId('to-log').getByText('générée', { exact: true })).toBeVisible();
});

test('MSR : téléphone à 320 px sans défilement horizontal ; iPad paysage en deux colonnes', async ({ page }, info) => {
  await page.clock.setFixedTime(at('2026-12-03T18:00:00+01:00'));
  if (info.project.name !== 'ipad-landscape') await page.setViewportSize({ width: 320, height: 760 });
  await importPack(page);
  await startMsrSet(page);
  const sources = page.locator('.msr-sources');
  const question = page.locator('.msr-question');
  await expect(sources).toBeVisible();
  const a = (await sources.boundingBox())!;
  const b = (await question.boundingBox())!;
  if (info.project.name === 'ipad-landscape') {
    expect(b.x).toBeGreaterThan(a.x + a.width - 1); // question à droite des onglets
  } else {
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - 1); // question sous les onglets
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
  // Cibles tactiles ≥ 44 px pour les onglets.
  for (const box of await page.getByRole('tab').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(44);
});

test('TA : tableau triable au toucher ; lecteur utilisable à 320 px', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-02T18:00:00+01:00'));
  await page.setViewportSize({ width: 320, height: 760 });
  await importPack(page);
  await page.goto('./#/seance');
  const card = page.getByTestId('generators');
  await card.getByRole('button', { name: /Graphics Interpretation/ }).tap();
  await card.getByRole('button', { name: /Multi-Source Reasoning/ }).tap();
  await card.getByRole('button', { name: '5 questions' }).tap();
  await card.getByTestId('start-generated').tap();
  const table = page.getByTestId('ta-table');
  await expect(table).toBeVisible();
  const firstHead = table.locator('thead th').nth(1);
  await firstHead.getByRole('button').tap();
  await expect(firstHead).toHaveAttribute('aria-sort', 'descending');
  const vals = await table.locator('tbody tr td:nth-child(2)').allInnerTexts();
  const nums = vals.map((v) => Number(v.replace(/,/g, '')));
  expect(nums).toEqual([...nums].sort((a, b) => b - a));
  await firstHead.getByRole('button').tap();
  await expect(firstHead).toHaveAttribute('aria-sort', 'ascending');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0); // le tableau défile dans son cadre, pas la page
});

test('Data Sufficiency : au choix dans les générateurs, 5 options fixes, explication en étapes, sans débordement à 320 px', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-02T18:00:00+01:00'));
  await importPack(page);
  await page.goto('./#/seance');
  const card = page.getByTestId('generators');
  await expect(card.getByRole('button', { name: /Data Sufficiency/ })).toHaveAttribute('aria-pressed', 'false'); // pas coché par défaut
  for (const n of [/Table Analysis/, /Graphics Interpretation/, /Multi-Source Reasoning/, /Data Sufficiency/]) await card.getByRole('button', { name: n }).tap();
  await card.getByRole('button', { name: '5 questions' }).tap();
  await page.getByRole('button', { name: 'Correction immédiate' }).tap();
  await card.getByTestId('start-generated').tap();
  const view = page.getByTestId('gen-ds');
  await expect(view.locator('.ds-statements > li')).toHaveCount(2);
  await expect(view.getByRole('radio')).toHaveCount(5);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const id = await answerGenerated(page, true);
  expect(id).toMatch(/^gen:ds:1:1:/);
  await expect(page.getByTestId('gen-feedback')).toContainText('Statement (1):');
  await expect(page.getByTestId('gen-feedback')).toContainText('Your choice:');
});

test('Two-Part Analysis : une option par colonne, pas de point partiel, sans débordement à 320 px', async ({ page }) => {
  await page.clock.setFixedTime(at('2026-12-02T18:00:00+01:00'));
  await importPack(page);
  await page.goto('./#/seance');
  const card = page.getByTestId('generators');
  for (const n of [/Table Analysis/, /Graphics Interpretation/, /Multi-Source Reasoning/, /Two-Part Analysis/]) await card.getByRole('button', { name: n }).tap();
  await card.getByRole('button', { name: '5 questions' }).tap();
  await page.getByRole('button', { name: 'Correction immédiate' }).tap();
  await card.getByTestId('start-generated').tap();
  const view = page.getByTestId('gen-tpa');
  // Une seule colonne remplie : pas encore de validation.
  await view.locator('.tpa-table tbody tr').first().getByRole('radio').first().tap();
  await expect(page.locator('.answer-bar').getByRole('button', { name: 'Valider' })).toBeDisabled();
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const id = await answerGenerated(page, true);
  expect(id).toMatch(/^gen:tpa:1:1:/);
  await expect(page.getByTestId('gen-feedback')).toContainText('Incorrect — answer:');
  await expect(page.getByTestId('gen-feedback')).toContainText('Your choice:');
});
