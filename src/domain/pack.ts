// Pack privé : corrigés + index des livres officiels, importé localement sur chaque appareil.
// Ce module ne contient AUCUNE donnée du pack : seulement sa forme et ses contrôles.
//  - buildPack : construit le pack à partir des lignes extraites de l'atelier (script Node).
//  - validatePack : revalide un fichier de pack choisi par l'utilisateur (appli).

import {
  BOOK_SIZE,
  DUPLICATES,
  ERRATA,
  TYPES,
  rangeOf,
  refId,
  type AnswerKey,
  type BookId,
  type Diff,
  type QType,
  type Section,
} from './books.ts';

export const PACK_FORMAT = 'gmat-coach-pack';
export const PACK_FORMAT_VERSION = 1;

export interface PackRef {
  /** « og:741 » */
  ref: string;
  book: BookId;
  n: number;
  /** Bonne réponse dans CE livre (les options d'un doublon peuvent différer) ; null pour TPA. */
  key: AnswerKey | null;
  notion: string;
  family: string;
  explPage: number | null;
  /** Passage RC « og:456-458 », sinon absent. */
  passage?: string;
}

export interface PackQuestion {
  /** Identifiant stable = première référence (l'OG pour un doublon). */
  id: string;
  refs: PackRef[];
  section: Section;
  type: QType;
  diff: Diff;
  /** TPA OG : auto-correction, je déclare juste/faux par colonne. */
  selfGraded: boolean;
}

export interface PackCounts {
  /** Références (lignes de l'atelier). */
  rows: number;
  /** Questions distinctes (doublons fusionnés). */
  distinct: number;
  /** Questions distinctes avec corrigé. */
  keyed: number;
  /** Questions distinctes en auto-correction (TPA). */
  selfGraded: number;
  duplicatesMerged: number;
}

export interface Pack {
  format: typeof PACK_FORMAT;
  formatVersion: typeof PACK_FORMAT_VERSION;
  createdAt: string;
  source: { name: string; sha256: string };
  counts: PackCounts;
  /** Références auxquelles un erratum a été appliqué. */
  errata: string[];
  questions: PackQuestion[];
}

export interface Expectations {
  counts: Omit<PackCounts, 'duplicatesMerged'> & { duplicatesMerged: number };
  /** Exiger tous les numéros de chaque livre. */
  complete: boolean;
}

/** Totaux attendus pour le pack officiel (CLAUDE.md). */
export const OFFICIAL: Expectations = {
  // VRv 239 / OG 741 : deux entrées distinctes (décision du 3/12) → 1 297 distinctes, 1 249 corrigées.
  counts: { rows: 1298, distinct: 1297, keyed: 1249, selfGraded: 48, duplicatesMerged: 1 },
  complete: true,
};

const KEYS = new Set(['A', 'B', 'C', 'D', 'E']);
const isKey = (k: unknown): k is AnswerKey => typeof k === 'string' && KEYS.has(k);

// ---------------------------------------------------------------------------
// Construction (côté script)
// ---------------------------------------------------------------------------

export interface BuildInput {
  /** Lignes Q de l'atelier : [livre, n°, type, diff, notion, famille, réponse, page]. */
  rows: unknown[];
  /** Passages RC de l'atelier : { og: [[456, 458], …], vr: […] }. */
  passages: unknown;
  sourceName: string;
  sourceSha256: string;
  createdAt: string;
}

export interface BuildReport {
  read: number;
  rejected: Array<{ row: number; ref?: string; reason: string }>;
  fixes: string[];
}

export function buildPack(input: BuildInput): { pack: Pack; report: BuildReport } {
  const report: BuildReport = { read: input.rows.length, rejected: [], fixes: [] };
  const refs = new Map<string, PackRef & { type: QType; diff: Diff }>();
  const passageIndex = indexPassages(input.passages, report);

  input.rows.forEach((raw, i) => {
    const reject = (reason: string, ref?: string) => report.rejected.push({ row: i + 1, ref, reason });
    if (!Array.isArray(raw) || raw.length !== 8) return reject('ligne mal formée (8 champs attendus)');
    const [book, n, type, diff, notion, family, key, page] = raw as unknown[];
    if (book !== 'og' && book !== 'qr' && book !== 'vr') return reject(`livre inconnu : ${String(book)}`);
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > BOOK_SIZE[book]) {
      return reject(`numéro hors livre : ${String(n)}`);
    }
    const id = refId(book, n as number);
    const range = rangeOf(book, n as number);
    if (!range) return reject('numéro hors des plages connues', id);
    if (type !== range.type) return reject(`type ${String(type)} ≠ ${range.type} attendu pour cette plage`, id);
    if (diff !== range.diff) return reject(`difficulté ${String(diff)} ≠ ${range.diff} attendue pour cette plage`, id);
    if (typeof notion !== 'string' || !notion.trim()) return reject('notion absente', id);
    if (typeof family !== 'string' || !family.trim()) return reject('famille absente', id);
    let k: AnswerKey | null;
    if (range.type === 'TPA') {
      if (key !== '' && key !== null) return reject('une TPA ne doit pas avoir de corrigé (auto-correction)', id);
      k = null;
    } else {
      if (!isKey(key)) return reject(`bonne réponse invalide : ${JSON.stringify(key)}`, id);
      k = key;
    }
    const fix = ERRATA[id];
    if (fix && k !== fix) {
      report.fixes.push(`${id} : ${String(k)} → ${fix} (erratum)`);
      k = fix;
    }
    if (refs.has(id)) return reject('référence en double', id);
    const entry: PackRef & { type: QType; diff: Diff } = {
      ref: id,
      book,
      n: n as number,
      key: k,
      notion: notion.trim(),
      family: family.trim(),
      explPage: Number.isInteger(page) ? (page as number) : null,
      type: range.type,
      diff: range.diff,
    };
    if (range.type === 'RC') {
      const p = passageIndex.get(id);
      if (!p) return reject('question RC sans passage', id);
      entry.passage = p;
    }
    refs.set(id, entry);
  });

  // Fusion des doublons : une seule entrée, deux références, chacune avec sa propre réponse.
  const grouped = new Map<string, string[]>();
  for (const id of refs.keys()) grouped.set(id, [id]);
  let merged = 0;
  for (const [a, b] of DUPLICATES) {
    const ra = refs.get(a);
    const rb = refs.get(b);
    if (!ra || !rb) continue;
    if (ra.type !== rb.type) {
      report.rejected.push({ row: 0, ref: `${a}+${b}`, reason: `doublon de types différents (${ra.type}/${rb.type})` });
      continue;
    }
    grouped.set(a, [a, b]);
    grouped.delete(b);
    merged++;
  }

  const questions: PackQuestion[] = [];
  for (const [id, ids] of grouped) {
    const list = ids.map((x) => refs.get(x)!);
    const head = list[0]!;
    questions.push({
      id,
      refs: list.map(({ type: _t, diff: _d, ...rest }) => rest),
      section: TYPES[head.type].section,
      type: head.type,
      diff: head.diff,
      selfGraded: head.type === 'TPA',
    });
  }
  questions.sort(compareQuestions);

  const pack: Pack = {
    format: PACK_FORMAT,
    formatVersion: PACK_FORMAT_VERSION,
    createdAt: input.createdAt,
    source: { name: input.sourceName, sha256: input.sourceSha256 },
    counts: countOf(questions, merged),
    errata: Object.keys(ERRATA).filter((id) => refs.has(id)),
    questions,
  };
  return { pack, report };
}

function indexPassages(passages: unknown, report: BuildReport): Map<string, string> {
  const out = new Map<string, string>();
  if (!passages || typeof passages !== 'object') return out;
  for (const [book, list] of Object.entries(passages as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    for (const pair of list) {
      if (!Array.isArray(pair) || !Number.isInteger(pair[0]) || !Number.isInteger(pair[1]) || pair[0] > pair[1]) {
        report.rejected.push({ row: 0, reason: `passage mal formé (${book}) : ${JSON.stringify(pair)}` });
        continue;
      }
      const label = `${book}:${pair[0]}-${pair[1]}`;
      for (let n = pair[0]; n <= pair[1]; n++) out.set(`${book}:${n}`, label);
    }
  }
  return out;
}

const BOOK_ORDER: Record<string, number> = { og: 0, qr: 1, vr: 2 };
function compareQuestions(a: PackQuestion, b: PackQuestion): number {
  const ra = a.refs[0]!;
  const rb = b.refs[0]!;
  return (BOOK_ORDER[ra.book]! - BOOK_ORDER[rb.book]!) || ra.n - rb.n;
}

function countOf(questions: PackQuestion[], duplicatesMerged: number): PackCounts {
  const selfGraded = questions.filter((q) => q.selfGraded).length;
  return {
    rows: questions.reduce((s, q) => s + q.refs.length, 0),
    distinct: questions.length,
    keyed: questions.length - selfGraded,
    selfGraded,
    duplicatesMerged,
  };
}

// ---------------------------------------------------------------------------
// Validation (côté appli, sur un fichier fourni par l'utilisateur)
// ---------------------------------------------------------------------------

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  /** Nombre de questions lues dans le fichier. */
  read: number;
  counts: PackCounts | null;
  pack: Pack | null;
}

const MAX_ERRORS = 50;

export function validatePack(data: unknown, expected: Expectations | null = OFFICIAL): ValidationResult {
  const errors: string[] = [];
  const push = (e: string) => {
    if (errors.length < MAX_ERRORS) errors.push(e);
    else if (errors.length === MAX_ERRORS) errors.push('… (autres erreurs non affichées)');
  };
  const fail = (read = 0): ValidationResult => ({ ok: false, errors, read, counts: null, pack: null });

  if (!data || typeof data !== 'object') {
    push('Ce fichier n’est pas un pack GMAT Coach (objet JSON attendu).');
    return fail();
  }
  const d = data as Partial<Pack>;
  if (d.format !== PACK_FORMAT) {
    push('Ce fichier n’est pas un pack GMAT Coach (champ « format » absent ou différent).');
    return fail();
  }
  if (d.formatVersion !== PACK_FORMAT_VERSION) {
    push(`Version de pack non prise en charge : ${String(d.formatVersion)} (attendue : ${PACK_FORMAT_VERSION}).`);
    return fail();
  }
  if (!Array.isArray(d.questions)) {
    push('Liste « questions » absente.');
    return fail();
  }

  const ids = new Set<string>();
  const seenRefs = new Map<string, string>();
  d.questions.forEach((q, i) => checkQuestion(q, i, ids, seenRefs, push));

  // Doublons : si les deux références sont là, elles doivent être dans la même entrée.
  for (const [a, b] of DUPLICATES) {
    const qa = seenRefs.get(a);
    const qb = seenRefs.get(b);
    if (qa && qb && qa !== qb) push(`Doublon non fusionné : ${a} et ${b} doivent former une seule entrée.`);
  }

  // Erratum.
  for (const [ref, key] of Object.entries(ERRATA)) {
    const q = d.questions.find((x) => x?.refs?.some?.((r) => r?.ref === ref));
    const r = q?.refs.find((x) => x.ref === ref);
    if (r && r.key !== key) push(`Erratum non appliqué : ${ref} doit avoir la réponse ${key}.`);
  }

  if (errors.length) return fail(d.questions.length);

  const questions = d.questions as PackQuestion[];
  const counts = countOf(questions, questions.filter((q) => q.refs.length > 1).length);
  const declared = d.counts;
  if (!declared || (['rows', 'distinct', 'keyed', 'selfGraded'] as const).some((k) => declared[k] !== counts[k])) {
    push('Les totaux déclarés dans le fichier ne correspondent pas à son contenu (fichier modifié ou tronqué ?).');
  }
  if (expected) {
    for (const k of ['rows', 'distinct', 'keyed', 'selfGraded', 'duplicatesMerged'] as const) {
      if (counts[k] !== expected.counts[k]) push(`Total « ${LABEL[k]} » : ${counts[k]} au lieu de ${expected.counts[k]}.`);
    }
    if (expected.complete) {
      for (const book of Object.keys(BOOK_SIZE) as BookId[]) {
        const missing: number[] = [];
        for (let n = 1; n <= BOOK_SIZE[book]; n++) if (!seenRefs.has(refId(book, n))) missing.push(n);
        if (missing.length) push(`${book.toUpperCase()} : ${missing.length} numéro(s) manquant(s), dont ${missing.slice(0, 5).join(', ')}.`);
      }
    }
  }
  if (errors.length) return { ok: false, errors, read: questions.length, counts, pack: null };
  return { ok: true, errors, read: questions.length, counts, pack: d as Pack };
}

const LABEL: Record<keyof PackCounts, string> = {
  rows: 'références',
  distinct: 'questions distinctes',
  keyed: 'questions avec corrigé',
  selfGraded: 'TPA en auto-correction',
  duplicatesMerged: 'doublons fusionnés',
};

function checkQuestion(
  q: unknown,
  i: number,
  ids: Set<string>,
  seenRefs: Map<string, string>,
  push: (e: string) => void,
): void {
  const where = `Question ${i + 1}`;
  if (!q || typeof q !== 'object') return push(`${where} : entrée invalide.`);
  const x = q as Partial<PackQuestion>;
  if (typeof x.id !== 'string' || !x.id) return push(`${where} : identifiant absent.`);
  const at = `${where} (${x.id})`;
  if (ids.has(x.id)) push(`${at} : identifiant en double.`);
  ids.add(x.id);
  if (!x.type || !(x.type in TYPES)) return push(`${at} : type inconnu « ${String(x.type)} ».`);
  if (x.section !== TYPES[x.type].section) push(`${at} : section incohérente avec le type.`);
  if (x.diff !== 'E' && x.diff !== 'M' && x.diff !== 'H') push(`${at} : difficulté invalide.`);
  if (x.selfGraded !== (x.type === 'TPA')) push(`${at} : seule une TPA est en auto-correction.`);
  if (!Array.isArray(x.refs) || x.refs.length === 0) return push(`${at} : aucune référence.`);
  if (x.refs[0]?.ref !== x.id) push(`${at} : l’identifiant doit être la première référence.`);

  x.refs.forEach((r, j) => {
    const rw = `${at}, référence ${j + 1}`;
    if (!r || typeof r !== 'object') return push(`${rw} : invalide.`);
    if (r.book !== 'og' && r.book !== 'qr' && r.book !== 'vr') return push(`${rw} : livre inconnu.`);
    if (!Number.isInteger(r.n) || r.ref !== refId(r.book, r.n)) return push(`${rw} : numéro ou référence invalide.`);
    if (seenRefs.has(r.ref)) push(`${rw} : ${r.ref} apparaît deux fois.`);
    seenRefs.set(r.ref, x.id!);
    const range = rangeOf(r.book, r.n);
    if (!range) return push(`${rw} : ${r.ref} hors des plages connues.`);
    if (range.type !== x.type) push(`${rw} : ${r.ref} est une ${range.type}, pas une ${x.type}.`);
    if (j === 0 && range.diff !== x.diff) push(`${rw} : ${r.ref} est ${range.diff}, pas ${String(x.diff)}.`);
    if (x.type === 'TPA') {
      if (r.key !== null) push(`${rw} : une TPA n’a pas de corrigé.`);
    } else if (!isKey(r.key)) {
      push(`${rw} : bonne réponse invalide.`);
    }
    if (typeof r.notion !== 'string' || !r.notion) push(`${rw} : notion absente.`);
    if (typeof r.family !== 'string' || !r.family) push(`${rw} : famille absente.`);
    if (x.type === 'RC' && (typeof r.passage !== 'string' || !r.passage.startsWith(`${r.book}:`))) {
      push(`${rw} : passage RC absent.`);
    }
  });
}

/** Lit les données `const D={…}` d'atelier-gmat.html (JSON.parse, jamais eval). */
export function parseAtelierHtml(html: string): { rows: unknown[]; passages: unknown } {
  const line = html.split('\n').find((l) => l.startsWith('const D='));
  if (!line) throw new Error('Bloc « const D= » introuvable dans le fichier de l’atelier.');
  const data = JSON.parse(line.replace(/^const D=/, '').replace(/;\s*$/, '')) as { Q?: unknown; P?: unknown };
  if (!Array.isArray(data.Q)) throw new Error('Champ Q absent ou invalide.');
  return { rows: data.Q, passages: data.P ?? {} };
}
