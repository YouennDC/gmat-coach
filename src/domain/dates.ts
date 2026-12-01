// Dates locales (contrainte n° 6) : tout raisonne en dates civiles d'Europe/Paris, au format
// « AAAA-MM-JJ ». On ne passe jamais par toISOString().slice(0, 10), qui donne la date UTC :
// une séance à 23 h 30 à Paris (22 h 30 UTC en hiver) doit compter pour le jour même.

export const PARIS = 'Europe/Paris';

/** Date civile « AAAA-MM-JJ ». */
export type LocalDate = string;

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function parts(instant: Date, timeZone: string) {
  const out: Record<string, string> = {};
  for (const p of formatter(timeZone).formatToParts(instant)) out[p.type] = p.value;
  return out;
}

/** Date civile à Paris (par défaut) d'un instant donné. */
export function localDateOf(instant: Date, timeZone: string = PARIS): LocalDate {
  if (Number.isNaN(instant.getTime())) throw new Error('Instant invalide');
  const p = parts(instant, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Heure locale « HH:MM » d'un instant. */
export function localTimeOf(instant: Date, timeZone: string = PARIS): string {
  const p = parts(instant, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** Date du jour à Paris. `now` est injectable pour les tests. */
export function today(now: Date = new Date(), timeZone: string = PARIS): LocalDate {
  return localDateOf(now, timeZone);
}

export function isLocalDate(s: unknown): s is LocalDate {
  if (typeof s !== 'string') return false;
  const m = LOCAL_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function toUtcNoon(d: LocalDate): Date {
  if (!isLocalDate(d)) throw new Error(`Date locale invalide : ${String(d)}`);
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  // Arithmétique purement calendaire, sur un instant UTC fictif : aucun fuseau n'intervient.
  return new Date(Date.UTC(y, m - 1, day, 12));
}

function fromUtc(t: Date): LocalDate {
  const y = t.getUTCFullYear();
  const m = String(t.getUTCMonth() + 1).padStart(2, '0');
  const d = String(t.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(d: LocalDate, n: number): LocalDate {
  const t = toUtcNoon(d);
  t.setUTCDate(t.getUTCDate() + n);
  return fromUtc(t);
}

/** Nombre de jours de `a` à `b` (positif si b est après a). */
export function daysBetween(a: LocalDate, b: LocalDate): number {
  return Math.round((toUtcNoon(b).getTime() - toUtcNoon(a).getTime()) / 86_400_000);
}

/** Jour de la semaine ISO : 1 = lundi … 7 = dimanche. */
export function isoWeekday(d: LocalDate): number {
  const w = toUtcNoon(d).getUTCDay();
  return w === 0 ? 7 : w;
}

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** « samedi 12 déc. 2026 » (sans passer par Intl, pour un rendu identique partout). */
export function formatFr(d: LocalDate, withYear = true): string {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return `${JOURS[isoWeekday(d) - 1]} ${day} ${MOIS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

export function compareLocal(a: LocalDate, b: LocalDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
