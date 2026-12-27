// « Question douteuse » (V2.1e, décisions du 3/12) : sur toute question générée (TA, GI, MSR, entraîneur).
//  - la question sort des statistiques et du calcul du niveau (70/50 des générateurs, règle de l'entraîneur) ;
//  - sa ligne de carnet est gardée mais marquée « douteuse » et sort de « À revoir » ;
//  - marquée avant de répondre : la question est passée sans être comptée ;
//  - liste « À examiner » dans Plus (graine, modèle, ma réponse, réponse attendue, texte), « Tout copier ».
// Les marquages se fusionnent entre appareils (la modification la plus récente l'emporte ; « Retirer »
// laisse une trace d'effacement).

export type FlagKind = 'TA' | 'GI' | 'MSR' | 'DS' | 'TPA' | 'DRILL';

export interface Flag {
  /** « flag:<tentative> », « flag:<réponse de l'entraîneur> » ou « flag:skip:<séance>:<rang> ». */
  id: string;
  ref: string;
  kind: FlagKind;
  /** Tentative (TA, GI, MSR) ou réponse de l'entraîneur concernée ; null si marquée avant de répondre. */
  attemptId: string | null;
  drillId: string | null;
  sessionId: string | null;
  skipped: boolean;
  myAnswer: string;
  expected: string;
  /** Texte de la question (généré par le code : aucun contenu officiel). */
  question: string;
  at: string;
  updatedAt: string;
}

export const flagIdFor = (target: { attemptId?: string | null; drillId?: string | null; sessionId?: string | null; index?: number }) =>
  target.attemptId ? `flag:${target.attemptId}` : target.drillId ? `flag:${target.drillId}` : `flag:skip:${target.sessionId}:${target.index}`;

/** Identifiants exclus des statistiques (tentatives et réponses de l'entraîneur). */
export function excludedIds(flags: Flag[]): Set<string> {
  const s = new Set<string>();
  for (const f of flags) {
    if (f.attemptId) s.add(f.attemptId);
    if (f.drillId) s.add(f.drillId);
  }
  return s;
}

/** « gen:msr:1:4:123:2 » → modèle, version, niveau, graine (affichage). */
export function describeRef(ref: string): { model: string; version: string; level: string; seed: string } {
  const p = ref.split(':');
  if (p[1] === 'drill') return { model: `drill/${p[2]}`, version: p[3] ?? '', level: p[4] ?? '', seed: p[5] ?? '' };
  return { model: p[1] ?? '', version: p[2] ?? '', level: p[3] ?? '', seed: `${p[4] ?? ''}${p[5] !== undefined ? ` (question ${Number(p[5]) + 1}/3)` : ''}` };
}

/** Texte de la liste « À examiner », à coller dans Claude pour un diagnostic. */
export function flagsReport(flags: Flag[]): string {
  const sorted = [...flags].sort((a, b) => b.at.localeCompare(a.at));
  const blocks = sorted.map((f, i) => {
    const d = describeRef(f.ref);
    return [
      `#${i + 1} — ${f.kind} — marquée le ${f.at.slice(0, 10)}${f.skipped ? ' (avant de répondre)' : ''}`,
      `Identifiant : ${f.ref}`,
      `Modèle : ${d.model} · version ${d.version} · niveau ${d.level} · graine ${d.seed}`,
      `Ma réponse : ${f.myAnswer || '—'}`,
      `Réponse attendue : ${f.expected}`,
      'Question :',
      f.question,
    ].join('\n');
  });
  return [`GMAT Coach — questions générées à examiner (${flags.length})`, '', ...blocks].join('\n\n');
}
