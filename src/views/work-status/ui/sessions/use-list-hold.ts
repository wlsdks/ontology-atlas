import { useEffect, useState, type FocusEvent, type RefObject } from 'react';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** Rows that waited for the pointer take their places this long after it leaves. */
export const RELEASE_AFTER_MS = 1000;

export interface ListHold {
  held: boolean;
  /** Lets the rows take their places once now, though the pointer is still here. */
  release: () => void;
  handlers: {
    onFocus: () => void;
    onBlur: (event: FocusEvent<HTMLElement>) => void;
  };
}

/**
 * Whether the person's pointer or focus is in the list, so no row may move; it ends a second after
 * both have left. `report` tells the page, which holds the rows' groups and words.
 */
export function useListHold(list: RefObject<HTMLElement | null>, report: (held: boolean) => void): ListHold {
  const [pointer, setPointer] = useState(false);
  const [focus, setFocus] = useState(false);
  const [held, setHeld] = useState(false);
  const inside = pointer || focus;
  const hold = (next: boolean) => {
    setHeld(next);
    report(next);
  };
  // After a release under the hand the list holds again as soon as the rows have moved.
  useTimeout(() => hold(inside), inside === held ? null : { after: inside ? 0 : RELEASE_AFTER_MS });
  useEffect(() => () => report(false), [report]);
  // The element's own events: React misses a leave when what was under the pointer has been removed.
  const latestHold = useLatestRef(hold);
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const enter = () => {
      setPointer(true);
      latestHold.current(true);
    };
    const leave = () => setPointer(false);
    element.addEventListener('pointerenter', enter);
    element.addEventListener('pointerleave', leave);
    return () => {
      element.removeEventListener('pointerenter', enter);
      element.removeEventListener('pointerleave', leave);
    };
  }, [latestHold, list]);
  // A focused button that leaves the page sends no blur.
  useEffect(() => {
    if (!focus || !list.current) return;
    const watch = new MutationObserver(() => {
      if (!list.current?.contains(document.activeElement)) setFocus(false);
    });
    watch.observe(list.current, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [focus, list]);

  return {
    held,
    release: () => hold(false),
    handlers: {
      onFocus: () => {
        setFocus(true);
        hold(true);
      },
      onBlur: event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocus(false);
      },
    },
  };
}
