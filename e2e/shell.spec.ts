import { expect, test } from '@playwright/test';

const TAB_LABELS = ['Aujourd’hui', 'Séance', 'Erreurs', 'Plan', 'Plus'];

test('affiche les 5 onglets et Aujourd’hui par défaut', async ({ page }) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  for (const label of TAB_LABELS) await expect(nav.getByRole('link', { name: label })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aujourd’hui');
  await expect(nav.getByRole('link', { name: 'Aujourd’hui' })).toHaveAttribute('aria-current', 'page');
});

test('navigue entre les onglets au toucher et garde l’onglet au rechargement', async ({ page }) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  await nav.getByRole('link', { name: 'Plan' }).tap();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan');
  await expect(page).toHaveURL(/#\/plan$/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan');
  await nav.getByRole('link', { name: 'Erreurs' }).tap();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Erreurs');
});

test('cibles tactiles des onglets ≥ 44 px', async ({ page }) => {
  await page.goto('./');
  const links = page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link');
  await expect(links).toHaveCount(5);
  for (const box of await Promise.all((await links.all()).map((l) => l.boundingBox()))) {
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }
});

// Largeurs de Split View / écran partagé : 1/3 d'iPad (~320 px) et 1/2 (~590 px).
for (const width of [320, 590]) {
  test(`aucun défilement horizontal à ${width} px de large`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('./');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole('link', { name: 'Plus', exact: true })).toBeInViewport();
    // Aucun libellé d'onglet coupé ou débordant (« Aujourd’h / ui » à 320 px).
    const clipped = await page.$$eval('.tab', (els) =>
      els.filter((e) => e.scrollWidth > e.clientWidth || e.getClientRects().length !== 1 ||
        e.getBoundingClientRect().right > window.innerWidth + 0.5).map((e) => e.textContent),
    );
    expect(clipped).toEqual([]);
    const lineCounts = await page.$$eval('.tab', (els) =>
      els.map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects().length; }),
    );
    expect(lineCounts.every((n) => n === 1)).toBe(true);
  });
}

test('aucune requête réseau hors de l’origine de l’app', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const foreign: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol.startsWith('http') && u.origin !== origin) foreign.push(r.url());
  });
  await page.goto('./');
  await page.waitForLoadState('networkidle');
  expect(foreign).toEqual([]);
});

test('manifeste PWA valide pour l’installation', async ({ page, request }) => {
  await page.goto('./');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const res = await request.get(new URL(href!, page.url()).toString());
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.display).toBe('standalone');
  expect(m.lang).toBe('fr');
  expect(m.start_url).toBe('/gmat-coach/');
  const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const icon of m.icons) {
    const r = await request.get(new URL(icon.src, res.url()).toString());
    expect(r.ok(), icon.src).toBe(true);
  }
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect((await request.get(new URL(apple!, page.url()).toString())).ok()).toBe(true);
});
