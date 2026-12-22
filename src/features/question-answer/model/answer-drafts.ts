import { useSyncExternalStore } from 'react';

import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { statementKey } from '../lib/statement-key';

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
const listeners = new Set<() => void>();

function readDrafts(): AnswerDrafts {
  return readArrivalMemory<AnswerDrafts>(MEMORY) ?? NONE;
}

/** The only write of the drafts. While one holds words, quitting asks. */
function writeDrafts(drafts: AnswerDrafts): void {
  writeArrivalMemory(MEMORY, drafts, hasWords(drafts));
  for (const listener of [...listeners]) listener();
}

function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function updateDrafts(change: (drafts: AnswerDrafts) => AnswerDrafts): void {
  writeDrafts(change(readDrafts()));
}

/**
 * The half-written answers of both screens, kept for the app's run. The update applies to the newest
 * drafts, not the drawn ones, and works after its screen is gone: a turn that ends later still clears
 * the answer it wrote.
 */
export function useAnswerDrafts(): [AnswerDrafts, (change: (drafts: AnswerDrafts) => AnswerDrafts) => void] {
  return [useSyncExternalStore(subscribeDrafts, readDrafts, () => NONE), updateDrafts];
}
