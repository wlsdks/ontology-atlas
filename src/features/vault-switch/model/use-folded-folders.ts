import { useEffect, useRef, useState } from 'react';

/** Folders a list shows before its Show all row; the rest wait behind it, never unsaid. */
export const FOLDERS_SHOWN = 5;

/**
 * The first five of a folder list, and all of them once Show all is pressed: focus goes to the sixth
 * row, and the scroller, which `scrollerRef` names, keeps the height it had and scrolls inside, so
 * nothing under the list moves. A list drawn again starts folded.
 */
export function useFoldedFolders<T>(listed: readonly T[]) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  /** The height the scroller keeps while every folder is shown; null while folded. */
  const [heldHeight, setHeldHeight] = useState<number | null>(null);
  const folds = listed.length > FOLDERS_SHOWN;
  const allShown = folds && heldHeight !== null;

  useEffect(() => {
    if (!allShown) return;
    scrollerRef.current?.querySelectorAll<HTMLElement>('[data-testid="recent-vault-open"]')[FOLDERS_SHOWN]?.focus();
  }, [allShown]);

  return {
    scrollerRef,
    shown: folds && !allShown ? listed.slice(0, FOLDERS_SHOWN) : listed,
    scrollerStyle: allShown && heldHeight > 0 ? { height: heldHeight } : undefined,
    fold: folds
      ? { allShown, count: listed.length, toggle: () => setHeldHeight(allShown ? null : (scrollerRef.current?.offsetHeight ?? 0)) }
      : null,
  };
}

export type FolderFold = NonNullable<ReturnType<typeof useFoldedFolders>['fold']>;
