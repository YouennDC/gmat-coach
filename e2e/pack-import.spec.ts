import { expect, test } from '@playwright/test';
import { fakePack } from '../tests/fixtures/fakeAtelier';

// Pack FACTICE (réponses tirées au hasard) : même forme et mêmes totaux que le vrai pack.
const packFile = (data: unknown, name = 'gmat-pack-prive.json') => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)),
});

test('import du pack : rapport, persistance, ré-import sans doublon', async ({ page }) => {
  await page.goto('./#/plus');
  await expect(page.getByTestId('pack-status')).toContainText('Aucun pack importé');

  await page.getByTestId('pack-input').setInputFiles(packFile(fakePack()));
  const report = page.getByTestId('pack-report');
  await expect(report).toContainText('Import réussi');
  await expect(report).toContainText('Questions lues : 1 296');
  await expect(report).toContainText('Importées : 1 296');
  await expect(report).toContainText('doublons fusionnés : 2');
  await expect(report).toContainText('erratum : vr:286');
  await expect(page.getByTestId('pack-status')).toContainText('1 296 questions');
  await expect(page.getByTestId('pack-status')).toContainText('1 248 avec corrigé');

  // Persistance après rechargement.
  await page.reload();
  await expect(page.getByTestId('pack-status')).toContainText('1 296 questions');

  // Ré-import : toujours 1 296 questions, aucun doublon.
  await page.getByTestId('pack-input').setInputFiles(packFile(fakePack(7)));
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
  const count = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('gmat-coach');
        req.onsuccess = () => {
          const c = req.result.transaction('questions').objectStore('questions').count();
          c.onsuccess = () => resolve(c.result);
          c.onerror = () => reject(c.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
  expect(count).toBe(1296);
});

test('pack tronqué ou fichier invalide : refusé sans rien modifier', async ({ page }) => {
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles(packFile(fakePack()));
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');

  const truncated = fakePack();
  truncated.questions = truncated.questions.slice(0, 1000);
  await page.getByTestId('pack-input').setInputFiles(packFile(truncated, 'tronque.json'));
  const report = page.getByTestId('pack-report');
  await expect(report).toContainText('Import refusé');
  await expect(report).toContainText('Questions lues : 1 000');
  await expect(report).toContainText('Importées : 0');
  await expect(report).toContainText('1000 au lieu de 1296');
  await expect(page.getByTestId('pack-status')).toContainText('1 296 questions'); // inchangé

  await page.getByTestId('pack-input').setInputFiles(packFile('{pas du json', 'casse.json'));
  await expect(report).toContainText('ce n’est pas du JSON valide');

  await page.getByTestId('pack-input').setInputFiles(packFile({ hello: 'world' }, 'autre.json'));
  await expect(report).toContainText('pas un pack GMAT Coach');
});

test('les boutons d’import (pack, sauvegarde, atelier, CSV) sont des cibles tactiles d’au moins 44 px', async ({ page }) => {
  await page.goto('./#/plus');
  const labels = page.locator('label.btn.file');
  await expect(labels).toHaveCount(4);
  for (const l of await labels.all()) expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
