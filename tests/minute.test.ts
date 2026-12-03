import { describe, expect, it } from 'vitest';
import { afterItem, emptyMinuteState, minuteTotals, minutesLabel, nextKind, weakestModule, type MinuteRecord } from '../src/domain/minute';
import type { DrillRecord } from '../src/domain/drills';
import { emptyData, mergeData } from '../src/domain/backup';

let n = 0;
const drill = (over: Partial<DrillRecord>): DrillRecord => ({
  id: `d${++n}`,
  ref: 'x',
  module: 'calc',
  sub: 's',
  level: 1,
  at: '2026-12-18T10:00:00Z',
  localDate: '2026-12-18',
  given: '1',
  correct: true,
  seconds: 5,
  target: 8,
  mode: 'minute',
  runId: 'r',
  retry: false,
  levelBefore: 1,
  levelAfter: 1,
  ...over,
});

describe('mode Minute : ordre de choix', () => {
  it('carte due → calcul (3 de suite) → 1 générée (TA puis GI) → recommence', () => {
    let s = emptyMinuteState();
    expect(nextKind(s, 2, null)).toBe('card');
    s = afterItem(s, 'card');
    const seq: string[] = [];
    for (let i = 0; i < 9; i++) {
      const k = nextKind(s, 0, null);
      seq.push(k === 'gen' ? `gen-${s.nextGen}` : k);
      s = afterItem(s, k);
    }
    expect(seq).toEqual(['drill', 'drill', 'drill', 'gen-TA', 'drill', 'drill', 'drill', 'gen-GI', 'drill']);
  });

  it('raccourcis : calcul seul, règles puis calcul quand il n’y en a plus, une TA', () => {
    const s = { ...emptyMinuteState(), drillsInARow: 3 };
    expect(nextKind(s, 5, 'calc')).toBe('drill');
    expect(nextKind(s, 1, 'regles')).toBe('card');
    expect(nextKind(s, 0, 'regles')).toBe('drill');
    expect(nextKind(emptyMinuteState(), 4, 'ta')).toBe('gen');
  });

  it('module le plus faible : taux d’erreur sur 14 jours, au moins 5 réponses ; sinon rotation', () => {
    const list = [
      ...Array.from({ length: 5 }, (_, i) => drill({ module: 'pct', correct: i > 1 })), // 40 %
      ...Array.from({ length: 6 }, (_, i) => drill({ module: 'num', correct: i > 0 })), // 17 %
      ...Array.from({ length: 4 }, () => drill({ module: 'alg', correct: false })), // 4 : insuffisant
      ...Array.from({ length: 6 }, () => drill({ module: 'stat', correct: false, localDate: '2026-11-01' })), // trop ancien
    ];
    expect(weakestModule(list, new Set(), '2026-12-20', ['pct', 'num', 'alg', 'stat'], 0)).toEqual({ module: 'pct', why: 'weak', rate: 0.4 });
    expect(weakestModule(list, new Set(), '2026-12-20', ['alg', 'stat'], 3)).toEqual({ module: 'stat', why: 'rotation', rate: null });
    // Questions douteuses exclues : pct tombe sous 5 réponses → num.
    const ex = new Set(list.filter((r) => r.module === 'pct').slice(0, 1).map((r) => r.id));
    expect(weakestModule(list, ex, '2026-12-20', ['pct', 'num'], 0).module).toBe('num');
  });
});

describe('mode Minute : minutes grappillées', () => {
  const rec = (localDate: string, seconds: number): MinuteRecord => ({ id: `m${++n}`, at: `${localDate}T10:00:00Z`, localDate, kind: 'drill', seconds, ref: 'x' });
  it('aujourd’hui et semaine (lundi → dimanche), à part des heures du plan', () => {
    // 20 déc. 2026 = dimanche ; semaine du lundi 14.
    const list = [rec('2026-12-20', 90), rec('2026-12-20', 45), rec('2026-12-14', 60), rec('2026-12-13', 600)];
    expect(minuteTotals(list, '2026-12-20')).toEqual({ today: 135, week: 195 });
    expect(minutesLabel(135)).toBe('2 min 15');
    expect(minutesLabel(120)).toBe('2 min');
    expect(minutesLabel(40)).toBe('40 s');
  });

  it('sauvegarde : union sans doublon', () => {
    const a = rec('2026-12-20', 30);
    const b = rec('2026-12-20', 40);
    const merged = mergeData({ ...emptyData(), minutes: [a] }, { ...emptyData(), minutes: [a, b] }).data.minutes;
    expect(merged.map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
  });
});
