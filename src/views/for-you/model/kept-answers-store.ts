import { useSyncExternalStore } from 'react';

import type { AnswerPassage } from '@/features/question-answer';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

/** What a person wrote into a document only they decide, kept for the app's run so its Undo stays. */
export interface LandedAnswer {
  /** The whole file before the press, a byte order mark included, which Undo writes back over `after` alone. */
  before: string;
  after: string;
  typed: string;
  /** The question answered; `null` for the document as a whole. */
  question: string | null;
  /** Null when the document, read again after the save, did not show the answer: it is not called written. */
  passage: AnswerPassage | null;
}

/**
 * Why a press wrote nothing. `changed`: the document is no longer the one that was shown.
 * `undoChanged` and `undoFailed`: the same of an Undo, whose answer stays in the document.
 */
export type KeptRefusal = 'gone' | 'changed' | 'failed' | 'undoChanged' | 'undoFailed';

/** One folder's answers, by document. */
export interface KeptState {
  landed: Readonly<Record<string, LandedAnswer>>;
  /** The documents being written: one press at a time for each. */
  busy: ReadonlySet<string>;
  refused: Readonly<Record<string, KeptRefusal>>;
}

const NOTHING: KeptState = { landed: {}, busy: new Set(), refused: {} };
const listeners = new Set<() => void>();
const memoryOf = (folder: string) => `for-you:kept-answers:${folder}`;

/**
 * Held outside any screen, and changed from its newest value alone: a save outlives the screen that
 * began it, and two of them run side by side.
 */
export const keptAnswers = {
  read: (folder: string): KeptState => readArrivalMemory<KeptState>(memoryOf(folder)) ?? NOTHING,
  change(folder: string, next: (now: KeptState) => Partial<KeptState>): void {
    const now = keptAnswers.read(folder);
    writeArrivalMemory(memoryOf(folder), { ...now, ...next(now) });
    for (const listener of [...listeners]) listener();
  },
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useKeptState(folder: string): KeptState {
  const read = () => keptAnswers.read(folder);
  return useSyncExternalStore(subscribe, read, read);
}
