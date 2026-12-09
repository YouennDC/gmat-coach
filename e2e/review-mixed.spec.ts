import { expect, test, type Page } from '@playwright/test';
import { BACKUP_FORMAT, BACKUP_VERSION } from '../src/domain/backup';
import { DB_VERSION } from '../src/db/db';
import { entryFromDrill, type LogEntry } from '../src/domain/log';
import { DRILL_LABEL, generateDrill, plainText, regenerateDrill } from '../src/gen/drill';
import { generate, regenerate } from '../src/gen/index';
import { taLabels } from '../src/gen/ta';
import { fakePack } from '../tests/fixtures/fakeAtelier';

// Bug du 7/12 (données FACTICES) : « Refaire les N questions » sans effet quand les révisions dues sont des
// erreurs de l'entraîneur (référence vide, seulement la graine). Carnet mixte : officielle + entraîneur + TA
// générée + ligne de l'entraîneur importée du CSV (sans graine), dans une seule séance.
const at = (iso: string) => new Date(iso);
const FAKE = fakePack();
const keyOf = (n: number) => FAKE.questions.find((q) => q.id === `og:${n}`)!.refs[0]!.key!;
const NOW = new Date('2026-12-04T20:00:00Z');

const drillA = generateDrill('stat', 1, 101)!;
const drillB = generateDrill('num', 1, 202)!;
const ta = generate('TA', 1, 303);

const fromDrill = (q: typeof drillA, id: string, date: string): LogEntry =>
  entryFromDrill({ id, ref: q.id, localDate: date, seconds: 15, given: '0' }, { moduleLabel: DRILL_LABEL[q.module], sub: q.sub, question: plainText(q.text), expected: q.display }, NOW);

const base = (over: Partial<LogEntry>): LogEntry => ({
  id: '',
  attemptId: '',
  questionId: '',
  ref: '',
  source: 'official',
  date: '2026-12-01',
  book: 'OG 2024-2025',
  n: 0,
  section: 'Verbal',
  type: 'CR',
  notion: '',
  family: '',
  result: 'Faux',
  cause: null,
  trap: null,
  trapOther: '',
  minutes: 2,
  broke: '',
  rule: '',
  j3DoneAt: null,
  j10DoneAt: null,
  updatedAt: NOW.toISOString(),
  ...over,
});

// Dates décalées : ordre de « À revoir » = OG 620, entraîneur A, TA, entraîneur B (+ ligne CSV sans graine).
const ENTRIES: LogEntry[] = [
  base({ id: 'log-o1', attemptId: 'o1', questionId: 'og:620', ref: 'og:620', n: 620, date: '2026-12-01' }),
  fromDrill(drillA, 'dA', '2026-12-02'),
  base({ id: 'log-t1', attemptId: 't1', questionId: ta.id, ref: ta.id, source: 'generated', book: 'Générateur', section: 'DI', type: 'TA', notion: 'Table Analysis généré, niveau 1', family: 'TA', date: '2026-12-03' }),
  fromDrill(drillB, 'dB', '2026-12-04'),
  base({ id: 'sheet-x', attemptId: 'sheet-x', questionId: 'trainer-x', ref: '', source: 'generated', book: 'Entraîneur', section: 'Quant', type: 'PS', notion: 'Calcul — importé du Sheet', date: '2026-12-04' }),
];

async function setup(page: Page) {
  await page.clock.setFixedTime(at('2026-12-07T08:00:00+01:00')); // lundi, sur site : 45 min de révisions
  await page.goto('./#/plus');
  await page.getByTestId('pack-input').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(FAKE)) });
  await expect(page.getByTestId('pack-report')).toContainText('Import réussi');
  const backup = { format: BACKUP_FORMAT, backupVersion: BACKUP_VERSION, schemaVersion: DB_VERSION, exportedAt: NOW.toISOString(), deviceId: 'test', data: { logEntries: ENTRIES } };
  await page.getByTestId('backup-input').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByTestId('data-report')).toContainText('Sauvegarde importée');
}

async function answerDrill(page: Page, expectedId: string, right: boolean) {
  const q = page.getByTestId('drill-q');
  await expect(q).toHaveAttribute('data-drill-id', expectedId);
  const d = regenerateDrill(expectedId);
  await page.getByTestId('drill-input').fill(String(right ? d.answer : d.answer * 2 + 7));
  await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
}

async function answerTA(page: Page) {
  const view = page.locator('[data-gen-id]');
  await expect(view).toHaveAttribute('data-gen-id', ta.id);
  const q = regenerate(ta.id);
  if (q.kind !== 'TA') throw new Error('TA attendue');
  const [yes, no] = taLabels(q.format);
  const items = view.locator('.statements > li');
  for (let i = 0; i < q.statements.length; i++) await items.nth(i).getByRole('radio', { name: q.statements[i]!.answer ? yes : no, exact: true }).tap();
  await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
}

test('révisions mixtes : une séance dans l’ordre de « À revoir », J+3 cochées si juste, cycle relancé si raté', async ({ page }) => {
  await setup(page);
  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: /À revoir \(5\)/ }).tap();
  await page.getByTestId('review-start').tap();
  // La ligne CSV sans graine ne se rejoue pas : on le dit.
  await expect(page.getByTestId('app-notice')).toContainText('1 révision sans question rejouable');
  await expect(page.getByTestId('player')).toBeVisible();

  await expect(page.getByTestId('q-ref')).toHaveText('OG 620');
  await page.locator('.answer-bar').getByRole('button', { name: keyOf(620), exact: true }).tap();
  await page.locator('.answer-bar').getByRole('button', { name: 'Valider' }).tap();
  await answerDrill(page, drillA.id, true); // juste : J+3 cochée
  await answerTA(page); // juste : J+3 cochée
  await answerDrill(page, drillB.id, false); // ratée : cycle relancé

  const out = page.getByTestId('review-outcome');
  await expect(out).toContainText('3 cochées');
  await expect(out).toContainText('1 relancée');
  await expect(page.getByTestId('score')).toHaveText('3 / 4');
  await expect(page.getByTestId('detail')).toContainText(drillB.display);

  // Carnet : seule la ligne CSV reste due ; l'erreur B relancée revient à J+3 (jeudi 10 déc.).
  await page.getByRole('button', { name: 'Retour' }).tap();
  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: /À revoir \(1\)/ }).tap();
  await expect(page.getByTestId('due-item')).toHaveCount(1);
  await expect(page.getByTestId('due-item')).toContainText('Entraîneur · Calcul — importé du Sheet');
  await page.getByText(/À venir/).tap();
  const lab = `Entraîneur · ${DRILL_LABEL[drillB.module]} — ${drillB.sub}`;
  await expect(page.getByTestId('review-list')).toContainText(`${lab} · J+3 le jeudi 10 déc.`);
  // A juste le 7 déc. : J+10 = max(2 + 10, 7 + 7) = 14 déc.
  await expect(page.getByTestId('review-list')).toContainText(`Entraîneur · ${DRILL_LABEL[drillA.module]} — ${drillA.sub} · J+10 le lundi 14 déc.`);

  // Aujourd'hui, même lanceur : la ligne CSV seule ne lance rien, et le dit (jamais sans effet).
  await page.goto('./#/aujourdhui');
  const rev = page.locator('[data-kind="reviews"]');
  await rev.getByRole('button', { name: 'Réviser (1)' }).tap();
  await expect(page.getByTestId('app-notice')).toContainText('Rien à rejouer');
  await expect(page.getByTestId('player')).toHaveCount(0);
});

test('sauvegarde du 7/12 : une séance déjà en cours → « Refaire » demande de l’abandonner ; refusé : message ; accepté : les révisions démarrent', async ({ page }) => {
  await setup(page);
  // Une séance en cours (questions générées), quittée sans la finir.
  await page.goto('./#/seance');
  await page.getByTestId('start-generated').tap();
  await expect(page.getByTestId('player')).toBeVisible();
  await page.goto('./#/erreurs');
  await page.getByRole('tab', { name: /À revoir \(5\)/ }).tap();

  page.once('dialog', (d) => void d.dismiss());
  await page.getByTestId('review-start').tap();
  await expect(page.getByTestId('app-notice')).toContainText('gardée en cours : reprends-la ou abandonne-la dans l’onglet Séance');
  await expect(page.getByTestId('player')).toHaveCount(0);

  let asked = '';
  page.once('dialog', (d) => void ((asked = d.message()), d.accept()));
  await page.getByTestId('review-start').tap();
  await expect(page.getByTestId('player')).toBeVisible();
  await expect(page.getByTestId('q-ref')).toHaveText('OG 620');
  expect(asked).toContain('L’abandonner pour démarrer celle-ci ?');
});
