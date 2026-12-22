import { useCallback, useEffect, useState, type FocusEvent, type RefObject } from 'react';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

/** Rows that waited for the pointer take their places this long after it leaves. */
export const RELEASE_AFTER_MS = 1000;

export interface ListHold {
  held: boolean;
  /** Lets the rows take their places once now, though the pointer is still here. */
  release: () => void;
  handlers: {
    onPointerEnter: () => void;
    onPointerMove: () => void;
    onPointerLeave: () => void;
    onFocus: () => void;
    onBlur: (event: FocusEvent<HTMLElement>) => void;
  };
}

/**
 * Whether the person's pointer or focus is in the list, so no row may move; it ends a second after
 * both have left. `report` tells the page, which holds the rows' groups and lines.
 */
export function useListHold(list: RefObject<HTMLElement | null>, report: (held: boolean) => void): ListHold {
  const [pointer, setPointer] = useState(false);
  const [focus, setFocus] = useState(false);
  const [held, setHeld] = useState(false);
  const inside = pointer || focus;
  const set = useCallback((next: boolean) => {
    setHeld(next);
    report(next);
  }, [report]);

  useEffect(() => {
    if (inside && !held) set(true);
  }, [held, inside, set]);
  useTimeout(() => set(false), held && !inside ? { after: RELEASE_AFTER_MS } : null);
  // A focused button that leaves the page sends no blur.
  useEffect(() => {
    if (focus && !list.current?.contains(document.activeElement)) setFocus(false);
  });
  useEffect(() => () => report(false), [report]);

  return {
    held,
    release: () => set(false),
    handlers: {
      onPointerEnter: () => setPointer(true),
      onPointerMove: () => setPointer(true),
      onPointerLeave: () => setPointer(false),
      onFocus: () => setFocus(true),
      onBlur: event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocus(false);
      },
    },
  };
}
