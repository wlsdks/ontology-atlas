import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";

import type { ListItem } from "../lib/list-items";

/** Drawn above and below the screen, so a fast scroll meets rows and not the ground. */
const OVERSCAN = 10;

/**
 * The lines of `items` near the screen of `scrollRef`, a positioned scroller other content shares. Every
 * height is known, so a jump to any row lands exactly. `kept` stays drawn wherever the scroller stands:
 * the row with the keyboard's focus, which would otherwise be lost with its element. `ceiling` and
 * `floor` are the heights of what stays over the list's first and last lines in view.
 */
export function useListWindow(items: readonly ListItem[], scrollRef: RefObject<HTMLElement | null>, kept: number | null, { floor = 0, ceiling = 0 }: { floor?: number; ceiling?: number } = {}) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const [above, setAbove] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every render: what stands above the list changes with no word to it, and an equal height sets nothing
  useLayoutEffect(() => {
    const top = listRef.current?.offsetTop ?? 0;
    if (top !== above) setAbove(top);
  });
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual owns its measurements; no memoized child receives the virtualizer.
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => items[index]!.height,
    // A new function for new items makes it measure again; the count alone does not say they changed.
    getItemKey: useCallback((index: number) => items[index]!.key, [items]),
    overscan: OVERSCAN,
    scrollMargin: above,
    scrollPaddingStart: ceiling,
    scrollPaddingEnd: floor,
    rangeExtractor: useCallback(
      (range: Range) => {
        const drawn = defaultRangeExtractor(range);
        if (kept === null || kept >= range.count || drawn.includes(kept)) return drawn;
        return [...drawn, kept].sort((a, b) => a - b);
      },
      [kept],
    ),
  });
  const isScrolled = useSyncExternalStore(
    useCallback((onChange) => {
      const scroller = scrollRef.current;
      scroller?.addEventListener("scroll", onChange, { passive: true });
      return () => scroller?.removeEventListener("scroll", onChange);
    }, [scrollRef]),
    () => (scrollRef.current?.scrollTop ?? 0) > above,
  );
  const { scrollToIndex, getOffsetForIndex } = virtual;
  // The virtualizer's own `auto` measures from its last scroll event, so of two jumps in a row the second could stay away.
  const showItem = useCallback(
    (index: number, align: "auto" | "center" = "auto") => {
      if (align === "center") return scrollToIndex(index, { align });
      const now = scrollRef.current?.scrollTop ?? 0;
      const highest = getOffsetForIndex(index, "start")?.[0] ?? now;
      const lowest = getOffsetForIndex(index, "end")?.[0] ?? now;
      if (now > highest) scrollToIndex(index, { align: "start" });
      else if (now < lowest) scrollToIndex(index, { align: "end" });
    },
    [scrollToIndex, getOffsetForIndex, scrollRef],
  );
  const drawn = virtual.getVirtualItems().map((each) => ({ item: items[each.index]!, key: each.key, top: each.start - above }));
  const rows = drawn.flatMap(({ item }) => (item.kind === "row" ? [item.index] : []));
  return {
    listRef,
    height: virtual.getTotalSize(),
    drawn,
    /** The place of the first line in view. */
    first: virtual.range?.startIndex ?? 0,
    /** The list's top has left the view, so that what stays over the list covers it. */
    isScrolled,
    /** The rows drawn now, for the list's one tab stop; not while a row away from them has the focus. */
    rendered: kept === null && rows.length > 0 ? { start: rows[0]!, end: rows.at(-1)! + 1 } : undefined,
    showItem,
  };
}
