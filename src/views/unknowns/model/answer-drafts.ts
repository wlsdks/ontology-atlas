import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { statementKey } from './settle-batch';

/** Answers typed and not sent, by `answerDraftKey`. Memory only: the leave question asks before they go. */
export type AnswerDrafts = Readonly<Record<string, string>>;

const folderPrefix = (rootPath: string | null) => `${rootPath ?? ''}\u0000`;

/**
 * Where a half-written answer belongs: its folder, its document and the question's own words. Not its
 * line, which moves when an agent writes another answer into the same document.
 */
export function answerDraftKey(rootPath: string | null, row: Pick<RecordedUnknown, 'slug' | 'statement'>): string {
  return folderPrefix(rootPath) + statementKey(row);
}

/**
 * Whether leaving would lose an answer. In the open folder one whose question is gone does not count:
 * no field shows it, so the person could neither send nor clear it.
 */
export function hasUnsentAnswer(drafts: AnswerDrafts, rootPath: string | null, rows: readonly RecordedUnknown[]): boolean {
  const typed = Object.keys(drafts).filter((key) => drafts[key]!.trim() !== '');
  if (typed.length === 0) return false;
  const standing = new Set(rows.map((row) => answerDraftKey(rootPath, row)));
  return typed.some((key) => standing.has(key) || !key.startsWith(folderPrefix(rootPath)));
}
