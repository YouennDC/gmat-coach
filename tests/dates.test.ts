import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  formatFr,
  isLocalDate,
  isoWeekday,
  localDateOf,
  localTimeOf,
  today,
} from '../src/domain/dates';

describe('dates locales Europe/Paris', () => {
  it('une séance à 23 h 30 (heure de Paris, hiver) compte pour le jour même', () => {
    const at = new Date('2026-11-29T22:30:00Z'); // 23:30 à Paris (UTC+1)
    expect(at.toISOString().slice(0, 10)).toBe('2026-11-29');
    expect(localDateOf(at)).toBe('2026-11-29');
    expect(localTimeOf(at)).toBe('23:30');
  });

  it('une séance à 23 h 30 (heure d’été) compte pour le jour même alors que la date UTC est la même', () => {
    const at = new Date('2027-06-15T21:30:00Z'); // 23:30 à Paris (UTC+2)
    expect(localDateOf(at)).toBe('2027-06-15');
  });

  it('à 0 h 30 à Paris, la date UTC est encore la veille : on retient la date de Paris', () => {
    const at = new Date('2026-12-12T23:30:00Z'); // 00:30 le 13 à Paris
    expect(at.toISOString().slice(0, 10)).toBe('2026-12-12');
    expect(localDateOf(at)).toBe('2026-12-13');
    expect(today(at)).toBe('2026-12-13');
  });

  it('changement d’heure du 28 mars 2027 (2 h → 3 h)', () => {
    expect(localDateOf(new Date('2027-03-27T23:30:00Z'))).toBe('2027-03-28'); // 00:30 CET
    expect(localTimeOf(new Date('2027-03-28T00:59:00Z'))).toBe('01:59'); // dernière minute CET
    expect(localTimeOf(new Date('2027-03-28T01:00:00Z'))).toBe('03:00'); // 1re minute CEST
    expect(localDateOf(new Date('2027-03-28T21:30:00Z'))).toBe('2027-03-28'); // 23:30 CEST
    expect(localDateOf(new Date('2027-03-28T22:30:00Z'))).toBe('2027-03-29'); // 00:30 CEST le 29
    expect(addDays('2027-03-27', 1)).toBe('2027-03-28');
    expect(addDays('2027-03-28', 1)).toBe('2027-03-29');
    expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2);
  });

  it('changement d’heure d’automne (31 oct. 2027) sans décalage de date', () => {
    expect(addDays('2027-10-30', 2)).toBe('2027-11-01');
    expect(localDateOf(new Date('2027-10-31T22:59:00Z'))).toBe('2027-10-31'); // 23:59 CET
  });

  it('jalons : jours de la semaine conformes au plan', () => {
    const sat = 6;
    expect(isoWeekday('2026-11-28')).toBe(sat); // début S1
    expect(isoWeekday('2026-12-12')).toBe(sat); // mock 1
    expect(isoWeekday('2026-12-13')).toBe(7); // analyse / réservation au plus tard
    expect(isoWeekday('2027-01-02')).toBe(sat); // mock 2
    expect(isoWeekday('2027-01-05')).toBe(2); // mock 3 (A), mardi
    expect(isoWeekday('2027-01-09')).toBe(sat); // test A
    expect(isoWeekday('2027-01-16')).toBe(sat); // mock 3 (B)
    expect(isoWeekday('2027-01-23')).toBe(sat); // mock 4
    expect(isoWeekday('2027-01-30')).toBe(sat); // mock 5
    expect(isoWeekday('2027-02-06')).toBe(sat); // test B
    expect(isoWeekday('2026-12-24')).toBe(4);
  });

  it('arithmétique calendaire : passages de mois et d’année', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays('2026-11-29', 3)).toBe('2026-12-02'); // J+3
    expect(addDays('2026-11-29', 10)).toBe('2026-12-09'); // J+10
    expect(daysBetween('2026-11-28', '2027-02-06')).toBe(70);
  });

  it('valide le format AAAA-MM-JJ', () => {
    expect(isLocalDate('2026-12-12')).toBe(true);
    expect(isLocalDate('2027-02-29')).toBe(false);
    expect(isLocalDate('2026-13-01')).toBe(false);
    expect(isLocalDate('12/12/2026')).toBe(false);
    expect(() => addDays('2026-02-30', 1)).toThrow();
  });

  it('formate en français', () => {
    expect(formatFr('2026-12-12')).toBe('samedi 12 déc. 2026');
    expect(formatFr('2027-02-06', false)).toBe('samedi 6 févr.');
  });
});
