import { useCallback } from 'react';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { readArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { statementKey } from './settle-batch';

/** Answers typed and not sent, by `answerDraftKey`. Memory only. */
export type AnswerDrafts = Readonly<Record<string, string>>;

/**
 * Where a half-written answer belongs: its folder, its document and the question's own words. Not its
 * line, which moves when an agent writes another answer into the same document.
 */
export function answerDraftKey(rootPath: string | null, row: Pick<RecordedUnknown, 'slug' | 'statement'>): string {
  return `${rootPath ?? ''}\u0000${statementKey(row)}`;
}

const MEMORY = 'unknowns:answer-drafts';
const NONE: AnswerDrafts = {};
const hasWords = (drafts: AnswerDrafts) => Object.values(drafts).some((draft) => draft.trim() !== '');

/**
 * The half-written answers, kept for the app's run, so a person who leaves to read the document or to
 * connect an agent finds them again. The update is applied to the newest drafts, not the drawn ones: a
 * turn that ends after the screen is gone still clears the answer it wrote.
 */
export function useAnswerDrafts(): [AnswerDrafts, (update: (drafts: AnswerDrafts) => AnswerDrafts) => void] {
  const [drafts, remember] = useArrivalMemory<AnswerDrafts>(MEMORY, NONE, hasWords);
  const update = useCallback((change: (drafts: AnswerDrafts) => AnswerDrafts) => {
    remember(change(readArrivalMemory<AnswerDrafts>(MEMORY) ?? NONE));
  }, [remember]);
  return [drafts, update];
}
