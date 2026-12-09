// Test LOCAL (hors CI) : la sauvegarde la plus récente de import/ rejouée le 7 déc. à 23 h.
// Critère (7/12) : « Refaire les N questions » (Erreurs › À revoir) ouvre une séance qui enchaîne les N
// questions, et À revoir passe à 0 après N réponses justes. Lancer : npm run test:local
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { regenerateDrill } from '../src/gen/drill';
import { regenerate } from '../src/gen/index';
import { taLabels } from '../src/gen/ta';

const PACK = 'import/gmat-pack-prive.json';
const latest = existsSync('import')
  ? readdirSync('import')
      .filter((f) => /^gmat-coach-sauvegarde-.*\.json$/.test(f))
      .sort()
      .at(-1)
  : undefined;
const BACKUP = latest ? `import/${latest}` : '';

test.skip(!BACKUP || !existsSync(PACK), 'sauvegarde ou pack privé absent de import/');

const currentId = async (page: Page): Promise<string | null> => {
  if (await page.getByTestId('results').count()) return 'fin';
  const drill = page.getByTestId('drill-q');
  if (await drill.count()) return drill.getAttribute('data-drill-id');
  const gen = page.locator('[data-gen-id]');
  if (await gen.count()) return gen.getAttribute('data-gen-id');
  return null;
};

/** Répond juste à la question affichée (entraîneur ou générée), puis attend la suivante. */
async function answerRight(page: Page): Promise<string> {
  await expect.poll(() => currentId(page)).not.toBeNull();
  const id = (await currentId(page))!;
  if (id.startsWith('gen:drill:')) {
    await page.getByTestId('drill-input').fill(String(regenerateDrill(id).answer));
  } else {
    const gen = page.locator('[data-gen-id]');
    const q = regenerate(id);
    if (q.kind === 'TA') {
      const [yes, no] = taLabels(q.format);
      const items = gen.locator('.statements > li');
      for (let i = 0; i < q.statements.length; i++) await items.nth(i).getByRole('radio', { name: q.statements[i]!.answer ? yes : no, exact: true }).tap();
    } else if (q.kind === 'GI') {
      for (let i = 0; i < q.blanks.length; i++) await gen.getByTestId(`gi-select-${i}`).selectOption({ value: String(q.blanks[i]!.answer) });
    } else throw new Error(`type inattendu : ${q.kind}`);
  }
  await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
  await expect.poll(() => currentId(page)).not.toBe(id);
  return id;
}

/** Sauvegarde telle quelle, ou réduite aux seules révisions de l'entraîneur (les autres lignes cochées à J+3). */
function backupBuffer(trainerOnly: boolean): Buffer {
  const raw = readFileSync(BACKUP);
  if (!trainerOnly) return raw;
  const b = JSON.parse(raw.toString('utf8'));
  for (const e of b.data.logEntries) if (e.book !== 'Entraîneur' && !e.j3DoneAt) Object.assign(e, { j3DoneAt: '2026-12-07', j3By: 'manual' });
  return Buffer.from(JSON.stringify(b));
}

for (const trainerOnly of [false, true]) test(`7 déc. 23 h, ${latest}${trainerOnly ? ' (seulement l’entraîneur dû)' : ''} : « Refaire les N questions » enchaîne les N, puis À revoir (0)`, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-07T23:00:00+01:00'));
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({ name: 'pack.json', mimeType: 'application/json', buffer: readFileSync(PACK) });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
  await page.getByTestId('backup-input').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: backupBuffer(trainerOnly) });
  await expect(page.getByTestId('data-report')).toContainText('Sauvegarde importée');

  await page.goto('./#/erreurs');
  const tab = page.getByRole('tab', { name: /À revoir \(\d+\)/ });
  const n = Number(/\((\d+)\)/.exec(await tab.innerText())![1]);
  expect(n).toBeGreaterThan(0);
  await tab.tap();
  const button = page.getByRole('button', { name: `Refaire les ${n} question${n > 1 ? 's' : ''}` });
  // Sauvegarde du 7/12 : une séance « Refaire » en pause → l'appli demande de l'abandonner ; on accepte.
  const dialogs: string[] = [];
  page.on('dialog', (d) => void (dialogs.push(d.message()), d.accept()));
  await button.tap();
  await expect(page.getByTestId('player'), 'le bouton n’a ouvert aucune séance').toBeVisible({ timeout: 5000 });

  const played: string[] = [];
  while ((await currentId(page)) !== 'fin') {
    played.push(await answerRight(page));
    if (played.length > n) throw new Error('plus de questions que de révisions dues');
  }
  expect(played).toHaveLength(n);
  expect(new Set(played).size).toBe(n);
  await expect(page.getByTestId('review-outcome')).toContainText(`${n} cochée`);
  await expect(page.getByTestId('review-outcome')).toContainText('0 relancée');
  await page.goto('./#/erreurs');
  await expect(page.getByRole('tab', { name: 'À revoir (0)' })).toBeVisible();
});
