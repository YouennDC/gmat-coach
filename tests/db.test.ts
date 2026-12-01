import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  countQuestions,
  getPackInfo,
  getQuestionByRef,
  getCatalog,
  getPlanState,
  getSettings,
  importPack,
  openCoachDb,
  savePlanState,
  saveSettings,
} from '../src/db/db';
import { markItemDone } from '../src/domain/schedule';
import { addAttempt, doneMap, failedSet, getAttempts, getInProgressSession, saveSession } from '../src/db/db';
import type { Attempt, SessionRecord } from '../src/domain/session';
import { defaultSettings, withDefaults } from '../src/domain/settings';
import { fakePack } from './fixtures/fakeAtelier';

beforeEach(() => {
  // Base vierge pour chaque test.
  globalThis.indexedDB = new IDBFactory();
});

describe('IndexedDB — pack', () => {
  it('importe 1 296 questions et retrouve un doublon par ses deux références', async () => {
    const db = await openCoachDb();
    const info = await importPack(db, fakePack(), new Date('2026-11-30T20:00:00Z'));
    expect(info.counts.distinct).toBe(1296);
    expect(await countQuestions(db)).toBe(1296);
    expect((await getQuestionByRef(db, 'vr:239'))?.id).toBe('og:741');
    expect((await getQuestionByRef(db, 'og:741'))?.id).toBe('og:741');
    expect((await getPackInfo(db))?.importedAt).toBe('2026-11-30T20:00:00.000Z');
  });

  it('un 2e import ne crée aucun doublon', async () => {
    const db = await openCoachDb();
    await importPack(db, fakePack(1));
    await importPack(db, fakePack(2));
    expect(await countQuestions(db)).toBe(1296);
  });

  it('les données survivent à la fermeture de la base', async () => {
    const db = await openCoachDb();
    await importPack(db, fakePack());
    db.close();
    const again = await openCoachDb();
    expect(await countQuestions(again)).toBe(1296);
  });
});

describe('réglages', () => {
  it('valeurs par défaut de CLAUDE.md', async () => {
    const s = await getSettings(await openCoachDb());
    expect(s.targetSec).toEqual({ PS: 128, DS: 135, TPA: 135, RC: 117, CR: 117 });
    expect(s.slowLogSec).toBe(180); // ligne au carnet au-delà de 3 min
    expect(s.format.sections.Quant).toMatchObject({ questions: 21, minutes: 45, calculator: false });
    expect(s.format.sections.DI.calculator).toBe(true);
    expect(s.week[1].reviewsOnly).toBe(true); // lundi sur site
    expect(s.week[2]).toMatchObject({ kind: 'remote', minMinutes: 90, minutes: 120 });
    expect(s.week[6].minutes).toBe(210);
    expect(s.week[7].minutes).toBe(120);
    expect(s.blackout).toEqual(['2026-12-24', '2026-12-25']);
    expect(s.thresholds.mock1).toEqual({ scenarioA: 625, keepFeb: 585 });
    expect(s.thresholds.mock2).toEqual({ test: 645, safety: 615 });
    // 21 min 20 par bloc de 10 en Quant, 19 min 30 en Verbal, 22 min 30 en DI.
    expect(s.targetSec.PS * 10).toBe(21 * 60 + 20);
    expect(s.targetSec.CR * 10).toBe(19 * 60 + 30);
    expect(s.targetSec.DS * 10).toBe(22 * 60 + 30);
  });

  it('enregistre une modification et complète un ancien enregistrement', async () => {
    const db = await openCoachDb();
    const s = await getSettings(db);
    s.targetSec.PS = 120;
    await saveSettings(db, s);
    expect((await getSettings(db)).targetSec.PS).toBe(120);
    const partial = withDefaults({ targetSec: { PS: 100 } } as never);
    expect(partial.targetSec.PS).toBe(100);
    expect(partial.targetSec.CR).toBe(117);
    expect(partial.blackout).toEqual(defaultSettings().blackout);
  });
});

describe('migrations et état du plan', () => {
  it('migration v1 → v6 : le pack et les réglages importés en V1.1 sont conservés', async () => {
    const v1 = await openCoachDb('gmat-coach', 1);
    await importPack(v1, fakePack());
    await saveSettings(v1, { ...(await getSettings(v1)), exportReminderDays: 5 });
    expect(v1.objectStoreNames.contains('plan')).toBe(false);
    v1.close();
    const v2 = await openCoachDb();
    expect(v2.version).toBe(6);
    expect(v2.objectStoreNames.contains('tombstones')).toBe(true);
    expect(v2.objectStoreNames.contains('logEntries')).toBe(true);
    expect(v2.objectStoreNames.contains('mocks')).toBe(true);
    expect(v2.objectStoreNames.contains('decisions')).toBe(true);
    expect((await getSettings(v2)).schoolPriority).toBeNull(); // nouveau réglage, complété par défaut
    expect(v2.objectStoreNames.contains('attempts')).toBe(true);
    expect(v2.objectStoreNames.contains('sessions')).toBe(true);
    expect(v2.objectStoreNames.contains('plan')).toBe(true);
    expect(await countQuestions(v2)).toBe(1296);
    expect((await getSettings(v2)).exportReminderDays).toBe(5);
    expect((await getSettings(v2)).slowLogSec).toBe(180);
    expect((await getPlanState(v2)).scenario).toBe('undecided');
  });

  it('enregistre l’état du plan (scénario non décidé par défaut, éléments cochés)', async () => {
    const db = await openCoachDb();
    const st = markItemDone(await getPlanState(db), 'S1-COURS-OG2', '2026-11-30', true);
    await savePlanState(db, st);
    expect((await getPlanState(db)).doneItems).toEqual({ 'S1-COURS-OG2': '2026-11-30' });
  });

  it('catalogue : ordre du livre, sans réponse', async () => {
    const db = await openCoachDb();
    expect(await getCatalog(db)).toBeNull();
    await importPack(db, fakePack());
    const cat = (await getCatalog(db))!;
    expect(cat).toHaveLength(1296);
    expect(cat[0]!.id).toBe('og:1');
    expect(JSON.stringify(cat)).not.toMatch(/"key"/);
  });
});

describe('tentatives et séances (v3)', () => {
  const a = (id: string, q: string, at: string, correct: boolean, guessed = false): Attempt => ({
    id, questionId: q, ref: q, sessionId: 's1', at, localDate: at.slice(0, 10), answer: 'A', correct, guessed,
    seconds: 60, targetSec: 117, status: correct ? (guessed ? 'hasard' : 'ok') : 'faux', type: 'CR', diff: 'E',
  });

  it('migration v2 → v3 : l’état du plan est conservé', async () => {
    const v2 = await openCoachDb('gmat-coach', 2);
    await savePlanState(v2, markItemDone(await getPlanState(v2), 'S1-COURS-OG2', '2026-11-30', true));
    v2.close();
    const v3 = await openCoachDb();
    expect((await getPlanState(v3)).doneItems['S1-COURS-OG2']).toBe('2026-11-30');
    expect((await getPlanState(v3)).reserveRefs).toEqual([]); // champ ajouté, complété par défaut
  });

  it('ajout seul : une tentative existante ne peut pas être réécrite', async () => {
    const db = await openCoachDb();
    await addAttempt(db, a('x1', 'og:620', '2026-12-01T08:00:00Z', false));
    await expect(addAttempt(db, a('x1', 'og:620', '2026-12-01T08:00:00Z', true))).rejects.toThrow();
    expect(await getAttempts(db)).toHaveLength(1);
  });

  it('questions faites (1re date) et ratées (dernière tentative fausse ou devinée)', async () => {
    const db = await openCoachDb();
    await addAttempt(db, a('1', 'og:620', '2026-12-01T08:00:00Z', false));
    await addAttempt(db, a('2', 'og:620', '2026-12-05T08:00:00Z', true));
    await addAttempt(db, a('3', 'og:621', '2026-12-02T08:00:00Z', true, true));
    const all = await getAttempts(db);
    expect(doneMap(all).get('og:620')).toBe('2026-12-01');
    expect([...failedSet(all)]).toEqual(['og:621']);
  });

  it('séance en cours retrouvée pour la reprise', async () => {
    const db = await openCoachDb();
    const rec: SessionRecord = {
      id: 's1', label: 'CR OG 620–634', refs: ['og:620'], mode: 'end', startedAt: '2026-12-01T08:00:00Z',
      localDate: '2026-12-01', state: 'in-progress', current: 0, currentSeconds: 42, answers: {}, updatedAt: '2026-12-01T08:00:00Z',
    };
    await saveSession(db, rec);
    expect((await getInProgressSession(db))?.currentSeconds).toBe(42);
    await saveSession(db, { ...rec, state: 'done' });
    expect(await getInProgressSession(db)).toBeUndefined();
  });
});
