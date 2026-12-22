import { statementKey } from '@/features/question-answer';
import type { RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';

import type { ForYouKeptRow, ForYouQuestionRow } from './for-you-row';

/** Questions by `statementKey`, each as it stood when its answer was sent. */
export type SentQuestions = ReadonlyMap<string, ForYouQuestionRow>;

/**
 * The documents' rows with every answered question kept in its place: one the document still asks
 * remembers how it stood, and one it no longer asks stays as `left`, over the document as it now
 * reads. Without this a written answer would take its own result off the screen. O(rows).
 */
export function withAnsweredRows(
  rows: readonly (ForYouKeptRow | ForYouQuestionRow)[],
  sent: SentQuestions,
  documents: ReadonlyMap<string, RowDocument>,
): readonly (ForYouKeptRow | ForYouQuestionRow)[] {
  if (sent.size === 0) return rows;
  const asked = new Set<string>();
  const merged = rows.map((row) => {
    const asSent = row.kind === 'question' ? sent.get(statementKey(row)) : undefined;
    if (!asSent) return row;
    asked.add(statementKey(asSent));
    return { ...row, asSent };
  });
  const left = [...sent].flatMap(([key, asSent]) =>
    asked.has(key) ? [] : [{ ...asSent, asSent, left: true, document: documents.get(asSent.slug) ?? asSent.document }],
  );
  return [...merged, ...left];
}

/** A question as its half-written answer remembers it: by its document and its own words. */
export type DraftedQuestion = Pick<ForYouQuestionRow, 'slug' | 'statement'>;

/**
 * The rows with each question its document asks nowhere marked `gone`, and one more for every such
 * question the person has words typed for. Without it nothing on screen leads to those words any more,
 * though quitting still asks about them. A question a kept document still asks, or a line only
 * Unverified answers, is not gone: its words go on from there. `reread` is false while the rows are
 * older than the latest answer's end, when an undone question may be back. O(rows + drafts).
 */
export function withGoneQuestions(
  rows: readonly (ForYouKeptRow | ForYouQuestionRow)[],
  drafted: readonly DraftedQuestion[],
  documents: ReadonlyMap<string, RowDocument>,
  reread = true,
): readonly (ForYouKeptRow | ForYouQuestionRow)[] {
  const words = new Set(drafted.map(statementKey));
  const inKept = new Set(rows.flatMap((row) => (row.kind === 'kept' ? row.questions.map(({ statement }) => statementKey({ slug: row.slug, statement })) : [])));
  const stands = (question: DraftedQuestion) =>
    inKept.has(statementKey(question)) || documents.get(question.slug)?.unverified.some((line) => line.statement === question.statement) === true;
  const told = rows.map((row) =>
    reread && row.kind === 'question' && row.left && !stands(row) ? { ...row, gone: words.has(statementKey(row)) ? ('words' as const) : ('empty' as const) } : row,
  );
  const shown = new Set(rows.flatMap((row) => (row.kind === 'question' ? [statementKey(row)] : [])));
  const concepts = new Map(rows.map(({ slug, name, domain }) => [slug, { name, domain }]));
  const held = drafted
    .filter((question) => !shown.has(statementKey(question)) && !stands(question))
    .map(({ slug, statement }): ForYouQuestionRow => ({
      kind: 'question', slug, line: null, statement, name: null, domain: null, ...concepts.get(slug), document: documents.get(slug) ?? null, left: true, gone: 'words',
    }));
  return [...told, ...held];
}
