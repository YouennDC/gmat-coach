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
import { addAttempt, doneMap, failedSet, getAttempts, getInProgressSession, saveSession, splitStored } from '../src/db/db';
import { DB_VERSION, eraseRecord, getFlags, getLogEntries, getMinuteState, putFlag, readAllData, setLogDoubtful } from '../src/db/db';
import { emptyData, mergeData } from '../src/domain/backup';
import type { Attempt, SessionRecord } from '../src/domain/session';
import { defaultSettings, withDefaults } from '../src/domain/settings';
import { fakePack } from './fixtures/fakeAtelier';

beforeEach(() => {
  // Base vierge pour chaque test.
  globalThis.indexedDB = new IDBFactory();
});

describe('IndexedDB — pack', () => {
  it('importe 1 297 questions et retrouve un doublon par ses deux références', async () => {
    const db = await openCoachDb();
    const info = await importPack(db, fakePack(), new Date('2026-11-30T20:00:00Z'));
    expect(info.counts.distinct).toBe(1297);
    expect(await countQuestions(db)).toBe(1297);
    expect((await getQuestionByRef(db, 'vr:155'))?.id).toBe('og:667');
    expect((await getQuestionByRef(db, 'vr:239'))?.id).toBe('vr:239');
    expect((await getQuestionByRef(db, 'og:741'))?.id).toBe('og:741');
    expect((await getPackInfo(db))?.importedAt).toBe('2026-11-30T20:00:00.000Z');
  });

  it('un 2e import ne crée aucun doublon', async () => {
    const db = await openCoachDb();
    await importPack(db, fakePack(1));
    await importPack(db, fakePack(2));
    expect(await countQuestions(db)).toBe(1297);
  });

  it('les données survivent à la fermeture de la base', async () => {
    const db = await openCoachDb();
    await importPack(db, fakePack());
    db.close();
    const again = await openCoachDb();
    expect(await countQuestions(again)).toBe(1297);
  });
});

describe('réglages', () => {
  it('valeurs par défaut de CLAUDE.md', async () => {
    const s = await getSettings(await openCoachDb());
    // TA et GI (générés, Data Insights) : 2 min 15 comme les autres types DI.
    expect(s.targetSec).toEqual({ PS: 128, DS: 135, TPA: 135, RC: 117, CR: 117, TA: 135, GI: 135, MSR: 135 });
    expect(s.genLevels).toEqual({ TA: 1, GI: 1, MSR: 1, DS: 1, TPA: 1 });
    expect(s.msrReadBonusSec).toBe(60);
    // Réglages d'avant V2.1b : MSR complété par défaut, le reste conservé.
    const old = withDefaults({ targetSec: { TA: 150 }, genLevels: { TA: 3, GI: 2 } } as never);
    expect(old.targetSec.MSR).toBe(135);
    expect(old.genLevels).toEqual({ TA: 3, GI: 2, MSR: 1, DS: 1, TPA: 1 });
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
  it('migration v6 → v7 : VRv 239 / OG 741 séparées dans un pack importé avant le 3/12', async () => {
    // Pack « ancien » : og:741 et vr:239 fusionnées en une entrée (comme sur les appareils avant V2.1a).
    const old = fakePack();
    const og = old.questions.find((q) => q.id === 'og:741')!;
    const vrIdx = old.questions.findIndex((q) => q.id === 'vr:239');
    og.refs.push(old.questions[vrIdx]!.refs[0]!);
    old.questions.splice(vrIdx, 1);
    old.counts = { ...old.counts, distinct: 1296, keyed: 1248, duplicatesMerged: 2 };
    const v6 = await openCoachDb('gmat-coach', 6);
    await importPack(v6, old);
    expect((await getQuestionByRef(v6, 'vr:239'))?.id).toBe('og:741');
    const att = (id: string, ref: string) => ({ id, questionId: 'og:741', ref, sessionId: 's', at: '2026-12-01T08:00:00Z', localDate: '2026-12-01' }) as never;
    await addAttempt(v6, att('a1', 'vr:239'));
    await addAttempt(v6, att('a2', 'og:741'));
    await v6.put('logEntries', { id: 'l1', attemptId: 'a1', questionId: 'og:741', ref: 'vr:239', date: '2026-12-01' } as never);
    v6.close();

    const v7 = await openCoachDb();
    expect(v7.version).toBe(DB_VERSION);
    expect(await countQuestions(v7)).toBe(1297);
    const q741 = (await getQuestionByRef(v7, 'og:741'))!;
    const q239 = (await getQuestionByRef(v7, 'vr:239'))!;
    expect(q741.id).toBe('og:741');
    expect(q741.refIds).toEqual(['og:741']);
    expect(q239).toMatchObject({ id: 'vr:239', refIds: ['vr:239'], type: 'CR', diff: 'H', section: 'Verbal', selfGraded: false });
    expect((await getQuestionByRef(v7, 'vr:155'))?.id).toBe('og:667'); // le vrai doublon ne bouge pas
    const atts = await getAttempts(v7);
    expect(atts.find((a) => a.id === 'a1')!.questionId).toBe('vr:239');
    expect(atts.find((a) => a.id === 'a2')!.questionId).toBe('og:741');
    expect(((await v7.get('logEntries', 'l1')) as { questionId: string }).questionId).toBe('vr:239');
    expect((await getPackInfo(v7))!.counts).toMatchObject({ distinct: 1297, keyed: 1249, duplicatesMerged: 1 });
    // Idempotente : une réouverture ne change rien.
    v7.close();
    expect(await countQuestions(await openCoachDb())).toBe(1297);
  });

  it('splitStored : rien à séparer si la référence est seule', () => {
    const q = { id: 'og:1', refs: [{ ref: 'og:1' }], refIds: ['og:1'] } as never;
    expect(splitStored(q, 'og:1')).toBeNull();
    expect(splitStored(q, 'vr:9')).toBeNull();
  });

  it('migration v7 → v8 : stores entraîneur et questions douteuses créés, données conservées', async () => {
    const v7 = await openCoachDb('gmat-coach', 7);
    await importPack(v7, fakePack());
    await addAttempt(v7, { id: 'a1', questionId: 'og:620', ref: 'og:620', sessionId: 's', at: '2026-12-01T08:00:00Z', localDate: '2026-12-01' } as never);
    await saveSettings(v7, { ...(await getSettings(v7)), genLevels: { TA: 3, GI: 2 } });
    expect(v7.objectStoreNames.contains('drills')).toBe(false);
    v7.close();
    const v8 = await openCoachDb();
    expect(v8.version).toBe(DB_VERSION);
    expect(v8.objectStoreNames.contains('drills')).toBe(true);
    expect(v8.objectStoreNames.contains('flags')).toBe(true);
    expect(await countQuestions(v8)).toBe(1297);
    expect((await getAttempts(v8)).map((a) => a.id)).toEqual(['a1']);
    const s = await getSettings(v8);
    expect(s.genLevels).toEqual({ TA: 3, GI: 2, MSR: 1, DS: 1, TPA: 1 }); // réglages d'avant : complétés
    expect(s.drill.levels.calc).toBe(1);
    expect(s.drill.selected).toHaveLength(9);
  });

  it('migration v8 → v9 : store « Mes règles » créé, réponses de l’entraîneur conservées', async () => {
    const v8 = await openCoachDb('gmat-coach', 8);
    await v8.add('drills', { id: 'd1', localDate: '2026-12-01', module: 'calc' } as never);
    expect(v8.objectStoreNames.contains('cards')).toBe(false);
    v8.close();
    const v9 = await openCoachDb();
    expect(v9.version).toBe(DB_VERSION);
    expect(v9.objectStoreNames.contains('cards')).toBe(true);
    expect((await v9.getAll('drills')).map((x) => x.id)).toEqual(['d1']);
    expect((await getSettings(v9)).cardIntervals).toEqual([1, 3, 7, 14, 30]);
  });

  it('migration v9 → v10 : store « minutes » créé ; état de reprise du mode Minute par défaut', async () => {
    const v9 = await openCoachDb('gmat-coach', 9);
    await v9.put('cards', { id: 'card-e1' } as never);
    v9.close();
    const v10 = await openCoachDb();
    expect(v10.objectStoreNames.contains('minutes')).toBe(true);
    expect((await v10.getAll('cards')).map((c) => c.id)).toEqual(['card-e1']);
    expect(await getMinuteState(v10)).toMatchObject({ key: 'minute', current: null, drillsInARow: 0, nextGen: 'TA' });
    expect((await getSettings(v10)).badge).toBe(false); // badge désactivé par défaut
  });

  it('migration v1 → v10 : le pack et les réglages importés en V1.1 sont conservés', async () => {
    const v1 = await openCoachDb('gmat-coach', 1);
    await importPack(v1, fakePack());
    await saveSettings(v1, { ...(await getSettings(v1)), exportReminderDays: 5 });
    expect(v1.objectStoreNames.contains('plan')).toBe(false);
    v1.close();
    const v2 = await openCoachDb();
    expect(v2.version).toBe(DB_VERSION);
    expect(v2.objectStoreNames.contains('tombstones')).toBe(true);
    expect(v2.objectStoreNames.contains('logEntries')).toBe(true);
    expect(v2.objectStoreNames.contains('mocks')).toBe(true);
    expect(v2.objectStoreNames.contains('decisions')).toBe(true);
    expect((await getSettings(v2)).schoolPriority).toBeNull(); // nouveau réglage, complété par défaut
    expect(v2.objectStoreNames.contains('attempts')).toBe(true);
    expect(v2.objectStoreNames.contains('sessions')).toBe(true);
    expect(v2.objectStoreNames.contains('plan')).toBe(true);
    expect(await countQuestions(v2)).toBe(1297);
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
    expect(cat).toHaveLength(1297);
    expect(cat[0]!.id).toBe('og:1');
    expect(JSON.stringify(cat)).not.toMatch(/"key"/);
  });
});

describe('questions douteuses (v8)', () => {
  const flag = (updatedAt: string) =>
    ({ id: 'flag:a1', ref: 'gen:ta:1:2:3', kind: 'TA', attemptId: 'a1', drillId: null, sessionId: 's', skipped: false, myAnswer: '', expected: '', question: '', at: updatedAt, updatedAt }) as const;

  it('« Retirer » puis marquer de nouveau (même instant) : le marquage survit à la fusion avec un autre appareil', async () => {
    const d = await openCoachDb();
    const t = '2026-12-03T17:00:00.000Z';
    await putFlag(d, flag(t));
    await eraseRecord(d, 'flags', 'flag:a1', new Date(t));
    expect(await getFlags(d)).toHaveLength(0);
    await putFlag(d, flag(t)); // même milliseconde que l'effacement
    const local = await readAllData(d);
    expect(local.tombstones).toEqual([]); // la trace de « Retirer » est annulée par le nouveau marquage
    const other = mergeData(emptyData(), local).data;
    expect(other.flags.map((f) => f.id)).toEqual(['flag:a1']);
  });

  it('ligne de carnet : marquée puis démarquée « douteuse »', async () => {
    const d = await openCoachDb();
    await d.put('logEntries', { id: 'log-a1', attemptId: 'a1', questionId: 'q', ref: 'gen:ta:1:2:3', date: '2026-12-01', updatedAt: 'x' } as never);
    await setLogDoubtful(d, 'a1', true);
    expect((await getLogEntries(d))[0]!.doubtful).toBe(true);
    await setLogDoubtful(d, 'a1', false);
    expect((await getLogEntries(d))[0]!.doubtful).toBe(false);
    await setLogDoubtful(d, 'inconnue', true); // sans ligne : rien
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
