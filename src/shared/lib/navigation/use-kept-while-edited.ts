import { useState, useSyncExternalStore } from 'react';

import { hasUnsavedText, subscribeUnsavedText } from './unsaved-text';

/**
 * What a screen shows of the document `key` names. Once it left the folder (`inFolder` is null) that is
 * the last one read, for as long as an editor on the screen holds words: the screen lets go once the
 * words are copied or discarded, never under them. `inFolder` keeps its identity while nothing changed;
 * `holdsInPlace` is `onHoldsWords` of a field edited in place.
 */
export function useKeptWhileEdited<T>(inFolder: T | null, key: string | null | undefined, holdsInPlace: boolean): { shown: T | null; isGone: boolean } {
  const holdsUnsaved = useSyncExternalStore(subscribeUnsavedText, hasUnsavedText, () => false);
  const [last, setLast] = useState({ key, value: inFolder });
  if (inFolder !== null && (inFolder !== last.value || key !== last.key)) setLast({ key, value: inFolder });
  const isGone = inFolder === null && last.value !== null && last.key === key && (holdsInPlace || holdsUnsaved);
  return { shown: isGone ? last.value : inFolder, isGone };
}
