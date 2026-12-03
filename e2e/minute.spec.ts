import { expect, test, type Page } from '@playwright/test';
import { regenerate } from '../src/gen/index';
import { regenerateDrill } from '../src/gen/drill';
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

/** Répond juste à l'élément affiché du mode Minute (calcul ou question générée) ; renvoie son type. */
async function answerItem(page: Page): Promise<'drill' | 'gen'> {
  const drill = page.getByTestId('minute-drill');
  const gen = page.getByTestId('minute-gen');
  // Attendre l'élément suivant (plus aucune correction affichée).
  await expect(page.getByTestId('drill-feedback')).toHaveCount(0);
  await expect(page.getByTestId('gen-feedback')).toHaveCount(0);
  await expect(drill.or(gen)).toBeVisible();
  await page.clock.runFor(15_000); // 15 s passées sur l'élément (compteur de minutes)
  if (await drill.count()) {
    const d = regenerateDrill((await page.getByTestId('drill-q').getAttribute('data-drill-id'))!);
    await page.getByTestId('drill-input').fill(Number.isInteger(d.answer) ? String(d.answer) : d.answer.toFixed(4));
    await page.getByTestId('minute-go').tap();
    await expect(page.getByTestId('drill-feedback')).toContainText('Juste');
    await page.getByTestId('minute-go').tap();
    return 'drill';
  }
  const q = regenerate((await page.locator('[data-gen-id]').getAttribute('data-gen-id'))!);
  if (q.kind === 'TA') {
    const [y, n] = taLabels(q.format);
    for (let i = 0; i < q.statements.length; i++) await page.locator('.statements > li').nth(i).getByRole('radio', { name: q.statements[i]!.answer ? y : n, exact: true }).tap();
  } else if (q.kind === 'GI') {
    for (let i = 0; i < q.blanks.length; i++) await page.getByTestId(`gi-select-${i}`).selectOption({ value: String(q.blanks[i]!.answer) });
  }
  await page.getByTestId('minute-go').tap();
  await expect(page.getByTestId('gen-feedback').first()).toBeVisible();
  await page.getByTestId('minute-go').tap();
  return 'gen';
}

test('« 2 min » : 3 calculs puis 1 TA, minutes comptées à part ; sortie et reprise au même élément ; 320 px', async ({ page }) => {
  await page.clock.install({ time: at('2026-12-03T18:00:00+01:00') });
  await page.setViewportSize({ width: 320, height: 760 });
  await importPack(page);
  await page.goto('./#/aujourdhui');
  await expect(page.getByTestId('minute-today')).toContainText('0 s grappillées aujourd’hui');
  await page.getByTestId('minute-start').tap();
  await expect(page.getByRole('heading', { name: 'Mode Minute' })).toBeVisible();
  const kinds: string[] = [];
  for (let i = 0; i < 4; i++) kinds.push(await answerItem(page));
  expect(kinds).toEqual(['drill', 'drill', 'drill', 'gen']);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Élément en cours : on sort sans répondre, on revient → même question.
  await expect(page.getByTestId('minute-drill')).toBeVisible();
  const id = await page.getByTestId('drill-q').getAttribute('data-drill-id');
  await page.getByTestId('minute-exit').tap();
  await expect(page.getByTestId('today-day')).toBeVisible();
  await expect(page.getByTestId('minute-today')).not.toContainText('0 s grappillées aujourd’hui');
  await page.getByTestId('minute-start').tap();
  await expect(page.getByTestId('drill-q')).toHaveAttribute('data-drill-id', id!);
  // Rechargement complet (appli tuée) : reprise aussi.
  await page.reload();
  await expect(page.getByTestId('drill-q')).toHaveAttribute('data-drill-id', id!);
});

test('carte « Mes règles » due d’abord, puis le calcul ; raccourcis Calcul, Mes règles, Une TA', async ({ page }) => {
  await page.clock.install({ time: at('2026-12-03T18:00:00+01:00') });
  await importPack(page);
  // Une erreur avec une règle écrite → une carte due.
  await page.goto('./#/seance');
  await page.getByTestId('range-input').fill('620-620');
  await page.getByRole('button', { name: 'Correction en fin de séance' }).tap();
  await page.getByRole('button', { name: 'Démarrer' }).tap();
  await page.locator('.answer-bar').getByRole('button', { name: wrong(keyOf(620)), exact: true }).tap();
  await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
  const e = page.getByTestId('to-log').locator('[data-ref="og:620"]');
  await e.getByRole('button', { name: 'Concept', exact: true }).tap();
  await e.getByTestId('rule-input').fill('Écrire le coefficient multiplicateur.');
  await e.getByTestId('rule-input').blur();
  await page.getByRole('button', { name: 'Retour' }).tap();

  await page.goto('./#/minute/regles');
  await expect(page.getByTestId('minute-card')).toBeVisible();
  await page.getByRole('button', { name: 'Voir ma règle' }).tap();
  await expect(page.getByTestId('minute-card')).toContainText('Écrire le coefficient');
  await page.getByRole('button', { name: 'Je savais' }).tap();
  await expect(page.getByTestId('minute-drill')).toBeVisible(); // plus de carte due : calcul

  await page.goto('./#/minute/ta');
  await expect(page.getByTestId('minute-gen')).toContainText('TA');
  await page.goto('./#/minute/calc');
  await expect(page.getByTestId('minute-drill')).toBeVisible();
});

test('badge iPad : désactivé par défaut ; autorisé, refusé (NotAllowedError) ou non pris en charge', async ({ page }) => {
  await page.addInitScript(() => {
    const mode = sessionStorage.getItem('badge-mode') ?? 'ok';
    const w = window as unknown as { badgeCalls: number[] };
    w.badgeCalls = [];
    if (mode === 'none') {
      Object.defineProperty(Navigator.prototype, 'setAppBadge', { value: undefined, configurable: true });
      return;
    }
    Object.defineProperty(Navigator.prototype, 'setAppBadge', {
      configurable: true,
      value: (n: number) => {
        if (mode === 'not-allowed') return Promise.reject(new DOMException('no', 'NotAllowedError'));
        w.badgeCalls.push(n);
        return Promise.resolve();
      },
    });
    Object.defineProperty(Navigator.prototype, 'clearAppBadge', {
      configurable: true,
      value: () => (mode === 'not-allowed' ? Promise.reject(new DOMException('no', 'NotAllowedError')) : (w.badgeCalls.push(0), Promise.resolve())),
    });
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: Object.assign(function () {}, { permission: 'default', requestPermission: () => Promise.resolve('granted') }),
    });
  });
  await page.clock.setFixedTime(at('2026-12-03T18:00:00+01:00'));
  const openSettings = async () => {
    await page.goto('./#/plus');
    const det = page.getByTestId('settings');
    await expect(det).toBeVisible();
    if (!(await det.evaluate((e) => (e as HTMLDetailsElement).open))) await det.locator('summary').first().tap();
    await expect(page.getByTestId('badge-setting')).toBeVisible();
  };
  await openSettings();
  const box = page.getByTestId('badge-setting');
  await expect(box).toContainText('L’iPad va demander l’autorisation des notifications ; l’appli n’en enverra aucune avant la V3.');
  await expect(box.getByTestId('badge-on')).toBeVisible(); // désactivé par défaut
  await box.getByTestId('badge-on').tap();
  await expect(box.getByTestId('badge-status')).toContainText('Badge activé');
  expect((await page.evaluate(() => (window as unknown as { badgeCalls: number[] }).badgeCalls)).at(-1)).toBe(0); // aucune carte due
  await box.getByTestId('badge-off').tap();
  await expect(box.getByTestId('badge-on')).toBeVisible();

  await page.evaluate(() => sessionStorage.setItem('badge-mode', 'not-allowed'));
  await page.reload();
  await openSettings();
  await page.getByTestId('badge-setting').getByTestId('badge-on').tap();
  await expect(page.getByTestId('badge-status')).toContainText('L’iPad a refusé d’afficher le badge');

  // Refusé : le réglage reste activé (choix de l'utilisateur), on le désactive avant le dernier cas.
  await page.getByTestId('badge-setting').getByTestId('badge-off').tap();
  await expect(page.getByTestId('badge-setting').getByTestId('badge-on')).toBeVisible(); // enregistré avant de recharger
  await page.evaluate(() => sessionStorage.setItem('badge-mode', 'none'));
  await page.reload();
  await openSettings();
  await page.getByTestId('badge-setting').getByTestId('badge-on').tap();
  await expect(page.getByTestId('badge-status')).toContainText('non pris en charge');
});
