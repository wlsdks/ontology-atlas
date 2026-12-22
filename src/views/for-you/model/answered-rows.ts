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
 * The rows, and one more for every question that was reworded, removed or set aside while the person
 * had words typed for it. Without it nothing on screen leads to those words any more, though
 * quitting still asks about them. A line only Unverified answers holds its words there. O(rows + drafts).
 */
export function withDraftedRows(
  rows: readonly (ForYouKeptRow | ForYouQuestionRow)[],
  drafted: readonly DraftedQuestion[],
  documents: ReadonlyMap<string, RowDocument>,
): readonly (ForYouKeptRow | ForYouQuestionRow)[] {
  if (drafted.length === 0) return rows;
  const asked = new Set(rows.flatMap((row) => (row.kind === 'question' ? [statementKey(row)] : [])));
  const concepts = new Map(rows.map(({ slug, name, domain }) => [slug, { name, domain }]));
  const held = drafted.flatMap(({ slug, statement }): ForYouQuestionRow[] => {
    const document = documents.get(slug) ?? null;
    if (asked.has(statementKey({ slug, statement })) || document?.unverified.some((line) => line.statement === statement)) return [];
    return [{ kind: 'question', slug, line: null, statement, name: null, domain: null, ...concepts.get(slug), document, left: true }];
  });
  return held.length > 0 ? [...rows, ...held] : rows;
}
