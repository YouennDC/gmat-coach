// Textes bruts d'une question générée et des réponses (liste « À examiner », V2.1e).
// Contenu généré par le code : aucune donnée des livres officiels.

import { plainText, type DrillQuestion } from './drill.ts';
import { msrLabels } from './msr.ts';
import { taLabels } from './ta.ts';
import type { GenResponse, GeneratedQuestion } from './types.ts';

const cell = (v: number, d: number) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

export function questionText(q: GeneratedQuestion | DrillQuestion): string {
  if (q.kind === 'DRILL') return plainText(q.text) + (q.hint ? ` (${q.hint})` : '');
  if (q.kind === 'TA') {
    const head = [q.rowHeader, ...q.columns.map((c) => c.label)].join(' | ');
    const rows = q.rows.map((r, i) => [q.rowLabels[i], ...r.map((v, k) => cell(v, q.columns[k]!.decimals))].join(' | '));
    return [q.title, head, ...rows, q.instructions, ...q.statements.map((s, i) => `${i + 1}. ${s.text}`)].join('\n');
  }
  if (q.kind === 'GI') {
    const c = q.chart;
    const data =
      c.type === 'scatter'
        ? (c.points ?? []).map(([x, y]) => `(${x}, ${y})`).join(' ')
        : c.series.map((s) => `${s.name}: ${s.values.map((v, i) => `${c.categories[i]} ${v}`).join(', ')}`).join('\n');
    return [`${c.title} (${c.type}, ${c.yLabel}${c.unit ? `, ${c.unit}` : ''})`, data, ...q.blanks.map((b, i) => `${i + 1}. ${b.text.replace('{}', `[${b.options.join(' / ')}]`)}`)].join('\n');
  }
  if (q.kind === 'DS') return [q.stem, ...q.statements.map((s, i) => `(${i + 1}) ${s}`), ...q.options.map((o, k) => `${'ABCDE'[k]}. ${o}`)].join('\n');
  if (q.kind === 'TPA') return [q.stem, q.ask, `${q.columns[0]} | ${q.columns[1]}`, ...q.options.map((o) => `- ${o}`)].join('\n');
  const tabs = q.tabs.map((t) => {
    const lines = [`[${t.title}]`, ...(t.meta ?? []), ...t.paragraphs];
    if (t.table) {
      lines.push([t.table.rowHeader, ...t.table.columns.map((c) => c.label)].join(' | '));
      t.table.rows.forEach((r, i) => lines.push([t.table!.rowLabels[i], ...r.map((v, k) => (t.table!.columns[k]!.prefix ?? '') + cell(v, t.table!.columns[k]!.decimals))].join(' | ')));
    }
    return lines.join('\n');
  });
  const it = q.item;
  const body = it.format === 'mc' ? it.options.map((o, k) => `${'ABCDE'[k]}. ${o}`) : it.statements.map((s, i) => `${i + 1}. ${s.text}`);
  return [...tabs, `Question ${q.index + 1}/3: ${it.prompt}`, ...body].join('\n');
}

/** Réponse donnée (ou attendue si `r` vaut null et `expected`). */
export function answerText(q: GeneratedQuestion, r: GenResponse | null): string {
  if (!r) return '';
  if (q.kind === 'TA' && r.kind === 'TA') {
    const [y, n] = taLabels(q.format);
    return r.answers.map((a, i) => `${i + 1}. ${a === null ? '—' : a ? y : n}`).join(' ; ');
  }
  if (q.kind === 'GI' && r.kind === 'GI') return r.answers.map((a, i) => `${i + 1}. ${a === null ? '—' : q.blanks[i]!.options[a]}`).join(' ; ');
  if (q.kind === 'MSR' && r.kind === 'MSR') {
    const it = q.item;
    if (it.format === 'mc') return typeof r.answers[0] === 'number' ? `${'ABCDE'[r.answers[0]]}. ${it.options[r.answers[0]]}` : '—';
    const [y, n] = msrLabels(it.format);
    return r.answers.map((a, i) => `${i + 1}. ${a === null ? '—' : a ? y : n}`).join(' ; ');
  }
  if (q.kind === 'DS' && r.kind === 'DS') return typeof r.answers[0] === 'number' ? `${'ABCDE'[r.answers[0]]}. ${q.options[r.answers[0]]}` : '—';
  if (q.kind === 'TPA' && r.kind === 'TPA') return q.columns.map((c, i) => `${c} : ${typeof r.answers[i] === 'number' ? q.options[r.answers[i]!] : '—'}`).join(' ; ');
  return '';
}

export function expectedText(q: GeneratedQuestion | DrillQuestion): string {
  if (q.kind === 'DRILL') return q.display;
  if (q.kind === 'TA') {
    const [y, n] = taLabels(q.format);
    return q.statements.map((s, i) => `${i + 1}. ${s.answer ? y : n}`).join(' ; ');
  }
  if (q.kind === 'GI') return q.blanks.map((b, i) => `${i + 1}. ${b.options[b.answer]}`).join(' ; ');
  if (q.kind === 'TPA') return q.columns.map((c, i) => `${c} : ${q.options[q.answers[i]!]}`).join(' ; ');
  if (q.kind === 'DS') return `${'ABCDE'[q.answer]}. ${q.options[q.answer]}`;
  const it = q.item;
  if (it.format === 'mc') return `${'ABCDE'[it.answer]}. ${it.options[it.answer]}`;
  const [y, n] = msrLabels(it.format);
  return it.statements.map((s, i) => `${i + 1}. ${s.answer ? y : n}`).join(' ; ');
}
