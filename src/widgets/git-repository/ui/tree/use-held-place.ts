import { useLayoutEffect, useRef, type RefObject } from "react";

import type { ListItem } from "../../lib/list-items";
import { movedBy } from "../../lib/tree/held-place";

/** Keeps the row being read where it stands when rows come or go over it. At the top a new commit shows itself. `over` is what lies over the first line in view. */
export function useHeldPlace(items: readonly ListItem[], scrollRef: RefObject<HTMLElement | null>, listRef: RefObject<HTMLElement | null>, over: number): void {
  const before = useRef(items);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = items;
    const scroller = scrollRef.current;
    if (was === items || !scroller || scroller.scrollTop === 0) return;
    const moved = movedBy(was, items, scroller.scrollTop - (listRef.current?.offsetTop ?? 0) + over);
    if (moved !== 0) scroller.scrollTop += moved;
  }, [items, scrollRef, listRef, over]);
}
