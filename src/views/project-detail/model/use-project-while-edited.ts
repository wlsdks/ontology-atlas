import { useState, useSyncExternalStore } from 'react';

import { hasUnsavedText, subscribeUnsavedText } from '@/shared/lib/navigation/unsaved-text';

/**
 * The project of the page and its note. Once the note left the folder they are the last ones read, for as
 * long as an editor on the page holds words: the page goes once the words are copied or discarded, never
 * under them.
 */
export function useProjectWhileEdited<P extends { slug: string }, N>(
  inFolder: P | null,
  noteInFolder: N | null | undefined,
  slug: string | undefined,
  holdsInPlace: boolean,
): { project: P | null; note: N | null | undefined; isGone: boolean } {
  const holdsUnsaved = useSyncExternalStore(subscribeUnsavedText, hasUnsavedText, () => false);
  const [last, setLast] = useState({ project: inFolder, note: noteInFolder });
  if (inFolder && (inFolder !== last.project || noteInFolder !== last.note)) setLast({ project: inFolder, note: noteInFolder });
  const isGone = inFolder === null && last.project?.slug === slug && (holdsInPlace || holdsUnsaved);
  return isGone ? { ...last, isGone } : { project: inFolder, note: noteInFolder, isGone };
}
