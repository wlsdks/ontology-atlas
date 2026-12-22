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
