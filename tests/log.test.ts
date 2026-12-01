import { describe, expect, it } from 'vitest';
import { localDateOf } from '../src/domain/dates';
import {
  dueReviews,
  entryFromAttempt,
  fitReviews,
  j10Due,
  j3Due,
  missingRule,
  pending,
  syncLog,
  tickStep,
  upcomingReviews,
  type LogEntry,
} from '../src/domain/log';
import { statusOf, type Attempt } from '../src/domain/session';
import { defaultSettings } from '../src/domain/settings';

const settings = defaultSettings(new Date('2026-11-30T12:00:00Z'));
const NOW = new Date('2026-12-01T12:00:00Z');
const info = (ref: string) => ({ notion: `Notion ${ref}`, family: 'fam' });

let seq = 0;
function att(p: Partial<Attempt> & { at: string }): Attempt {
  const correct = p.correct ?? false;
  const guessed = p.guessed ?? false;
  const seconds = p.seconds ?? 60;
  return {
    id: p.id ?? `a${++seq}`,
    questionId: p.questionId ?? 'og:620',
    ref: p.ref ?? p.questionId ?? 'og:620',
    sessionId: 's',
    localDate: localDateOf(new Date(p.at)),
    answer: 'A',
    correct,
    guessed,
    seconds,
    targetSec: 117,
    status: statusOf(correct, guessed, seconds, 117),
    type: 'CR',
    diff: 'E',
    ...p,
  };
}

const sync = (entries: LogEntry[], attempts: Attempt[]) => {
  const changed = syncLog(entries, attempts, info, settings, NOW);
  const m = new Map(entries.map((e) => [e.id, e]));
  for (const c of changed) m.set(c.id, c);
  return [...m.values()];
};

describe('création des lignes', () => {
  it('une ligne pour faux, deviné ou > 180 s ; aucune pour un simple dépassement de la cible', () => {
    const attempts = [
      att({ id: 'f', at: '2026-12-01T08:00:00Z', correct: false }),
      att({ id: 'g', at: '2026-12-01T08:01:00Z', correct: true, guessed: true, questionId: 'og:621' }),
      att({ id: 's', at: '2026-12-01T08:02:00Z', correct: true, seconds: 181, questionId: 'og:622' }),
      att({ id: 't', at: '2026-12-01T08:03:00Z', correct: true, seconds: 150, questionId: 'og:623' }), // > cible 117 s
      att({ id: 'o', at: '2026-12-01T08:04:00Z', correct: true, seconds: 60, questionId: 'og:624' }),
    ];
    const e = sync([], attempts);
    expect(e.map((x) => x.attemptId).sort()).toEqual(['f', 'g', 's']);
    const by = Object.fromEntries(e.map((x) => [x.attemptId, x]));
    expect(by.f!.result).toBe('Faux');
    expect(by.g!.result).toBe('Juste au hasard');
    expect(by.s!.result).toBe('Juste mais lent');
    expect(by.s!.cause).toBe('Temps'); // pré-rempli, modifiable
    expect(by.f!.cause).toBeNull();
    expect(by.s!.minutes).toBe(3); // 181 s → 3,0 min
    expect(by.f!).toMatchObject({ book: 'OG 2024-2025', n: 620, section: 'Verbal', type: 'CR', notion: 'Notion og:620', source: 'official' });
  });

  it('re-calcul idempotent : aucun doublon', () => {
    const attempts = [att({ id: 'f', at: '2026-12-01T08:00:00Z' })];
    const once = sync([], attempts);
    expect(syncLog(once, attempts, info, settings, NOW)).toEqual([]);
    expect(sync(once, attempts)).toHaveLength(1);
  });

  it('séance à 23 h 30 (Paris) : la ligne et J+3 partent du jour même', () => {
    const [e] = sync([], [att({ at: '2026-12-01T22:30:00Z' })]);
    expect(e!.date).toBe('2026-12-01');
    expect(j3Due(e!)).toBe('2026-12-04');
  });
});

describe('échéances J+3 / J+10', () => {
  const base = entryFromAttempt(att({ at: '2026-12-28T09:00:00Z' }), info('og:620'), NOW);

  it('J+3 = tentative + 3 j, y compris au passage de l’année', () => {
    expect(j3Due(base)).toBe('2026-12-31');
    expect(j3Due({ date: '2026-12-30' })).toBe('2027-01-02');
  });

  it('J+10 = max(tentative + 10 j, J+3 fait + 7 j), seulement une fois J+3 coché', () => {
    expect(j10Due(base)).toBeNull();
    expect(pending(base)).toEqual({ step: 'J+3', due: '2026-12-31' });
    // J+3 fait à l'heure : tentative + 10 j l'emporte.
    expect(j10Due({ ...base, j3DoneAt: '2026-12-31' })).toBe('2027-01-07');
    // J+3 fait en retard (5 janv.) : J+3 fait + 7 j l'emporte.
    expect(j10Due({ ...base, j3DoneAt: '2027-01-05' })).toBe('2027-01-12');
    expect(pending({ ...base, j3DoneAt: '2026-12-31', j10DoneAt: '2027-01-07' })).toBeNull();
  });

  it('cocher à la main l’étape en attente', () => {
    const t1 = tickStep(base, '2026-12-31', NOW);
    expect(t1).toMatchObject({ j3DoneAt: '2026-12-31', j3By: 'manual', j10DoneAt: null });
    const t2 = tickStep(t1, '2027-01-07', NOW);
    expect(t2).toMatchObject({ j10DoneAt: '2027-01-07', j10By: 'manual' });
    expect(tickStep(t2, '2027-01-08', NOW)).toBe(t2);
  });
});

describe('révisions refaites', () => {
  const first = att({ id: 'a0', at: '2026-12-01T08:00:00Z' });

  it('refaite juste à J+3 : cochée ; refaite trop tôt : ne compte pas', () => {
    let e = sync([], [first]);
    const early = att({ id: 'early', at: '2026-12-02T08:00:00Z', correct: true });
    e = sync(e, [first, early]);
    expect(e[0]!.j3DoneAt).toBeNull();
    const ok = att({ id: 'ok', at: '2026-12-04T08:00:00Z', correct: true });
    e = sync(e, [first, early, ok]);
    expect(e[0]).toMatchObject({ j3DoneAt: '2026-12-04', j3By: 'redo' });
    expect(pending(e[0]!)).toEqual({ step: 'J+10', due: '2026-12-11' });
  });

  it('refaite et encore fausse : nouvelle ligne et cycle relancé depuis ce jour', () => {
    let e = sync([], [first]);
    const again = att({ id: 'again', at: '2026-12-04T09:00:00Z', correct: false });
    e = sync(e, [first, again]);
    expect(e).toHaveLength(2);
    const old = e.find((x) => x.attemptId === 'a0')!;
    const neu = e.find((x) => x.attemptId === 'again')!;
    expect(old).toMatchObject({ supersededBy: 'log-again', supersededOn: '2026-12-04', j3DoneAt: null });
    expect(pending(old)).toBeNull();
    expect(pending(neu)).toEqual({ step: 'J+3', due: '2026-12-07' });
    // La ligne relancée n'apparaît plus dans À revoir ; la nouvelle, si.
    expect(dueReviews(e, '2026-12-07', settings).map((d) => d.entry.attemptId)).toEqual(['again']);
  });

  it('refaite juste mais devinée : compte comme ratée (relance)', () => {
    const e = sync([], [first, att({ id: 'g', at: '2026-12-04T09:00:00Z', correct: true, guessed: true })]);
    expect(e.find((x) => x.attemptId === 'a0')!.supersededBy).toBe('log-g');
  });

  it('cycle complet J+3 puis J+10 par révisions refaites', () => {
    const attempts = [
      first,
      att({ id: 'r3', at: '2026-12-05T08:00:00Z', correct: true }),
      att({ id: 'r10', at: '2026-12-12T08:00:00Z', correct: true }),
    ];
    const e = sync([], attempts);
    expect(e[0]).toMatchObject({ j3DoneAt: '2026-12-05', j10DoneAt: '2026-12-12' });
    expect(pending(e[0]!)).toBeNull();
  });
});

describe('retards et créneau du jour', () => {
  const entries = sync(
    [],
    ['2026-11-28', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'].map((d, i) =>
      att({ id: `x${i}`, questionId: `og:${630 + i}`, at: `${d}T09:00:00Z` }),
    ),
  );

  it('jamais supprimés, triés du plus ancien au plus récent', () => {
    const due = dueReviews(entries, '2026-12-05', settings);
    expect(due.map((d) => d.due)).toEqual(['2026-12-01', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(due[0]!.late).toBe(4);
    expect(due.at(-1)!.late).toBe(0);
    // Un mois plus tard, toujours là.
    expect(dueReviews(entries, '2027-01-05', settings)).toHaveLength(5);
    expect(upcomingReviews(entries, '2026-12-05').map((u) => u.due)).toEqual(['2026-12-06']);
  });

  it('à échéance égale : ordre du livre, quel que soit l’identifiant', () => {
    const two = sync([], [att({ id: 'zzz', questionId: 'og:700', at: '2026-12-01T09:00:00Z' }), att({ id: 'aaa', questionId: 'og:701', at: '2026-12-01T09:05:00Z' })]);
    const rev = sync([], [att({ id: 'aaa', questionId: 'og:700', at: '2026-12-01T09:00:00Z' }), att({ id: 'zzz', questionId: 'og:701', at: '2026-12-01T09:05:00Z' })]);
    expect(dueReviews(two, '2026-12-04', settings).map((d) => d.entry.ref)).toEqual(['og:700', 'og:701']);
    expect(dueReviews(rev, '2026-12-04', settings).map((d) => d.entry.ref)).toEqual(['og:700', 'og:701']);
  });

  it('ce qui tient dans le créneau du jour, dans l’ordre ; le reste est reporté', () => {
    const due = dueReviews(entries, '2026-12-05', settings); // CR : 2 × 117 s ≈ 4 min chacune
    expect(due[0]!.minutes).toBe(4);
    const f = fitReviews(due, 10);
    expect(f.fit.map((d) => d.due)).toEqual(['2026-12-01', '2026-12-03']);
    expect(f.carried).toHaveLength(2);
    expect(f.fitMinutes).toBe(8);
    expect(fitReviews(due, 0).carried).toHaveLength(4);
  });
});

describe('correction / règle', () => {
  it('« règle manquante » seulement pour Concept et Piège sans règle', () => {
    expect(missingRule({ cause: 'Concept', rule: '' })).toBe(true);
    expect(missingRule({ cause: 'Piège', rule: '  ' })).toBe(true);
    expect(missingRule({ cause: 'Piège', rule: 'Tester x = 0' })).toBe(false);
    expect(missingRule({ cause: 'Lecture', rule: '' })).toBe(false);
    expect(missingRule({ cause: null, rule: '' })).toBe(false);
  });
});
