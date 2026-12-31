import type { ProposedEdit } from '@/features/library-rounds';
import { writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

/**
 * What a person typed in place of an agent's words, with the edits they typed over: those stay in the form
 * when the agent reads on or the code moves under it.
 */
export interface OwnWordsDraft {
  edits: readonly ProposedEdit[];
  /** By place in `edits`. */
  words: readonly string[];
}

export const ownWordsFor = (edits: readonly ProposedEdit[]): OwnWordsDraft => ({ edits, words: edits.map(({ replacement }) => replacement) });
/** Whether the words are the person's, and not the proposal as it came. */
export const isTyped = (draft: OwnWordsDraft | null): boolean => draft !== null && draft.words.some((each, at) => each !== draft.edits[at]?.replacement);

export const ownWordsKey = (rootPath: string | null, slug: string | null) => (rootPath === null || slug === null ? null : `review-own-words:${rootPath}:${slug}`);

/** Once the document is answered, nothing of it waits to be sent. */
export function forgetOwnWords(rootPath: string | null, slug: string): void {
  const key = ownWordsKey(rootPath, slug);
  if (key !== null) writeArrivalMemory<OwnWordsDraft | null>(key, null);
}
