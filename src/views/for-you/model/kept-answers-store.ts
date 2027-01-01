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
  /** The document stopped waiting since: one that waits again with another text holds another decision. */
  isDecided?: boolean;
  /** The text with the answer in it as the document last waited, where somebody edited it since. */
  waited?: string;
}

/**
 * Why a press wrote nothing. `changed`: the document is no longer the one that was shown.
 * `undoChanged` and `undoFailed`: the same of an Undo, whose answer stays in the document.
 */
export type KeptRefusal = 'gone' | 'changed' | 'failed' | 'undoChanged' | 'undoFailed';

/** One folder's answers, by document. A folder is told by its path, so leaving it and coming back keeps them. */
export interface KeptState {
  landed: Readonly<Record<string, LandedAnswer>>;
  /** The documents being written: one press at a time for each. */
  busy: ReadonlySet<string>;
  refused: Readonly<Record<string, KeptRefusal>>;
}

const NOTHING: KeptState = { landed: {}, busy: new Set(), refused: {} };
const listeners = new Set<() => void>();
const MEMORY = 'for-you:kept-answers';
/** An answer holds its file twice over, so no more than these keep their Undo, the oldest let go first. */
const LANDED_MAX = 20;

interface Kept {
  folders: Readonly<Record<string, KeptState>>;
  /** Every landed answer, the oldest first. */
  order: readonly { folder: string; slug: string }[];
}
const EMPTY: Kept = { folders: {}, order: [] };
const held = () => readArrivalMemory<Kept>(MEMORY) ?? EMPTY;

/** What `from` holds for `slug` itself: a document may be called `constructor`. */
export const heldOf = <Value,>(from: Readonly<Record<string, Value>>, slug: string): Value | undefined => (Object.hasOwn(from, slug) ? from[slug] : undefined);

export const without = <Value,>(from: Readonly<Record<string, Value>>, slug: string) => Object.fromEntries(Object.entries(from).filter(([key]) => key !== slug)) as Record<string, Value>;

function hold(next: Kept): void {
  writeArrivalMemory(MEMORY, next);
  for (const listener of [...listeners]) listener();
}

/**
 * Held outside any screen, and changed from its newest value alone: a save outlives the screen that
 * began it, and two of them run side by side.
 */
export const keptAnswers = {
  read: (folder: string): KeptState => held().folders[folder] ?? NOTHING,
  change(folder: string, next: (now: KeptState) => Partial<KeptState>): void {
    const now = keptAnswers.read(folder);
    hold({ ...held(), folders: { ...held().folders, [folder]: { ...now, ...next(now) } } });
  },
  /** Holds `answer` as the newest one of all folders. */
  land(folder: string, slug: string, answer: LandedAnswer): void {
    const now = keptAnswers.read(folder);
    const folders = { ...held().folders, [folder]: { ...now, landed: { ...now.landed, [slug]: answer } } };
    const order = [...held().order.filter((each) => (each.folder !== folder || each.slug !== slug) && heldOf(folders[each.folder]?.landed ?? {}, each.slug)), { folder, slug }];
    for (const old of order.splice(0, order.length - LANDED_MAX)) {
      const state = folders[old.folder]!;
      folders[old.folder] = { ...state, landed: without(state.landed, old.slug) };
    }
    hold({ folders, order });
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
