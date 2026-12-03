// « Préparer un diagnostic IA » (V2.2a) : rassemble ce qui est connu d'une erreur pour la coller dans Claude.
// Question officielle : l'énoncé n'est jamais stocké (je l'ajoute moi-même). Question générée : texte inclus.

import { db, getQuestionByRef } from '../db/db';
import { refLabel } from '../domain/books';
import { diagnosticText } from '../domain/learning';
import { entryLabel, type LogEntry } from '../domain/log';
import { answerText, expectedText, questionText } from '../gen/describe';
import { regenerateDrill } from '../gen/drill';
import { isGenRef, regenerate } from '../gen/index';

export async function buildDiagnostic(e: LogEntry): Promise<string> {
  const d = await db();
  const attempt = await d.get('attempts', e.attemptId);
  let myAnswer = 'non enregistrée (ligne importée)';
  let expected = '';
  let question: string | undefined;
  try {
    if (e.ref && isGenRef(e.ref)) {
      const q = regenerate(e.ref);
      question = questionText(q);
      expected = expectedText(q);
      if (attempt?.response) myAnswer = answerText(q, attempt.response);
    } else if (!e.ref && e.questionId.startsWith('gen:drill:')) {
      const q = regenerateDrill(e.questionId);
      question = questionText(q);
      expected = q.display;
      myAnswer = /répondu (.*?), attendu/.exec(e.broke)?.[1] ?? myAnswer;
    } else if (e.ref) {
      const q = await getQuestionByRef(d, e.ref);
      const key = q?.refs.find((r) => r.ref === e.ref)?.key;
      expected = key ?? 'TPA : auto-correction (corrigé du livre)';
      if (attempt) myAnswer = attempt.answer ?? (attempt.tpa ? `colonne 1 ${attempt.tpa.col1 ? 'juste' : 'fausse'}, colonne 2 ${attempt.tpa.col2 ? 'juste' : 'fausse'}` : '—');
    }
  } catch {
    /* question d'une version antérieure : on garde ce qui est connu */
  }
  if (attempt?.guessed) myAnswer += ' (devinée)';
  return diagnosticText(e, { label: e.ref ? refLabel(e.ref) : entryLabel(e), myAnswer, expected, question });
}
