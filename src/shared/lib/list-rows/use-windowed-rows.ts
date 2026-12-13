import { RowHeightIndex } from "./row-height-index";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * Only the rows in view are in the DOM: rows intersecting the scroller plus an overscan, padded with
 * measured or estimated heights; the cost was the elements, not their pixels. The scroller is the
 * nearest vertically scrolling ancestor; the list does not own it.
 */

export interface WindowedRows {
  start: number;
  end: number;
  before: number;
  after: number;
}

/**
 * The pure part: which rows a viewport sees, given every row's height (measured or
 * estimated) and the gap the list draws between rows. `viewportTop` is measured from the
 * first row's top edge.
 */
export function windowRows(
  heights: ArrayLike<number>,
  gap: number,
  viewportTop: number,
  viewportHeight: number,
  overscan: number,
): WindowedRows {
  const count = heights.length;
  if (count === 0) return { start: 0, end: 0, before: 0, after: 0 };
  let start = 0;
  let y = 0;
  while (start < count && y + heights[start] + gap <= viewportTop) {
    y += heights[start] + gap;
    start += 1;
  }
  let end = start;
  let yEnd = y;
  while (end < count && yEnd < viewportTop + viewportHeight) {
    yEnd += heights[end] + gap;
    end += 1;
  }
  start = Math.max(0, start - overscan);
  end = Math.min(count, end + overscan);
  let before = 0;
  for (let i = 0; i < start; i += 1) before += heights[i] + gap;
  let after = 0;
  for (let i = end; i < count; i += 1) after += heights[i] + gap;
  return { start, end, before, after };
}

export function rowTop(heights: ArrayLike<number>, gap: number, index: number): number {
  let y = 0;
  for (let i = 0; i < Math.min(index, heights.length); i += 1) y += heights[i] + gap;
  return y;
}

function scrollParent(node: HTMLElement | null): HTMLElement | null {
  for (let element = node?.parentElement ?? null; element; element = element.parentElement) {
    const overflowY = getComputedStyle(element).overflowY;
    if (overflowY === "auto" || overflowY === "scroll") return element;
  }
  return null;
}

const INITIAL_ROWS = 64;

const EVERYTHING = (count: number): WindowedRows => ({ start: 0, end: count, before: 0, after: 0 });

function sameWindow(a: WindowedRows, b: WindowedRows): boolean {
  return a.start === b.start && a.end === b.end && a.before === b.before && a.after === b.after;
}

export function useWindowedRows<E extends HTMLElement = HTMLUListElement>({
  count,
  estimate,
  overscan = 8,
  initialRows,
}: {
  count: number;
  estimate: number;
  overscan?: number;
  initialRows?: number;
}): [WindowedRows, RefObject<E | null>, (index: number) => void] {
  const listRef = useRef<E | null>(null);
  /** The list the scroll listener is on: a caller may draw its list only later, or swap it for another. */
  const [attachedList, setAttachedList] = useState<E | null>(null);
  const heightsRef = useRef<number[]>([]);
  const heightIndexRef = useRef<RowHeightIndex | null>(null);
  const appliedBeforeRef = useRef(0);
  /**
   * A row asked for while it is not rendered yet. Heights past the window are estimates,
   * and the error adds up over a long jump, so the first scroll lands near the row, not on
   * it; once the row exists the browser's own `scrollIntoView` finishes the job exactly,
   * and while it does not, the scroll is retried with the heights measured on the way.
   */
  const pendingRef = useRef<{ index: number; tries: number } | null>(null);
  const [range, setRange] = useState<WindowedRows>(() => {
    const end = Math.min(count, initialRows ?? INITIAL_ROWS);
    return { start: 0, end, before: 0, after: (count - end) * estimate };
  });

  const compute = useCallback(() => {
    const list = listRef.current;
    const scroller = scrollParent(list);
    if (heightsRef.current.length !== count || !heightIndexRef.current) {
      const held = heightsRef.current;
      heightsRef.current = Array.from({ length: count }, (_, i) => held[i] ?? estimate);
      heightIndexRef.current = new RowHeightIndex(heightsRef.current);
    }
    let next: WindowedRows;
    if (!list) {
      // Nothing is drawn yet, so this is the window the list will mount with: never every row.
      const end = Math.min(count, initialRows ?? INITIAL_ROWS);
      next = { start: 0, end, before: 0, after: heightIndexRef.current.top(count, 0) - heightIndexRef.current.top(end, 0) };
    } else if (!scroller) {
      next = EVERYTHING(count);
    } else {
      const style = getComputedStyle(list);
      const gap = Number.parseFloat(style.rowGap) || 0;
      if (scroller.clientHeight === 0) {
        const end = Math.min(count, initialRows ?? INITIAL_ROWS);
        next = { start: 0, end, before: 0,
          after: heightIndexRef.current!.top(count, gap) - heightIndexRef.current!.top(end, gap) };
      } else {
        const basePadTop = (Number.parseFloat(style.paddingTop) || 0) - appliedBeforeRef.current;
        // The first row's top in the scroller's content coordinates.
        const rowsTop = list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop + basePadTop;
        next = heightIndexRef.current!.window(gap, scroller.scrollTop - rowsTop, scroller.clientHeight, overscan);
      }
    }
    setRange((previous) => (sameWindow(previous, next) ? previous : next));
  }, [count, estimate, overscan, initialRows]);

  /**
   * Bring row `index` into the scroller as `scrollIntoView({ block: "nearest" })` would if the row
   * existed: the scroller moves first and the window follows on scroll. Rendering a pinned row away
   * from the viewport would render every row between.
   */
  const scrollToRowRef = useRef<((index: number) => void) | null>(null);
  const scrollToRow = useCallback(
    (index: number) => {
      const list = listRef.current;
      const scroller = scrollParent(list);
      if (!list || !scroller || scroller.clientHeight === 0) return;
      // The exact finish, once the row exists; a row already rendered needs nothing else.
      const rendered = list.querySelector<HTMLElement>(`[data-row-index="${index}"]`);
      if (rendered) {
        pendingRef.current = null;
        rendered.scrollIntoView({ block: "nearest" });
        return;
      }
      if (!pendingRef.current || pendingRef.current.index !== index) pendingRef.current = { index, tries: 0 };
      const style = getComputedStyle(list);
      const gap = Number.parseFloat(style.rowGap) || 0;
      const basePadTop = (Number.parseFloat(style.paddingTop) || 0) - appliedBeforeRef.current;
      const rowsTop = list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop + basePadTop;
      const heights = heightsRef.current;
      const top = rowsTop + (heightIndexRef.current?.top(index, gap) ?? rowTop(heights, gap, index));
      const bottom = top + (heights[index] ?? estimate);
      if (top < scroller.scrollTop) scroller.scrollTop = top;
      else if (bottom > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = bottom - scroller.clientHeight;
      compute();
    },
    [compute, estimate],
  );

  useLayoutEffect(() => {
    appliedBeforeRef.current = range.before;
    const list = listRef.current;
    if (!list) return;
    const pending = pendingRef.current;
    if (pending) {
      const target = list.querySelector<HTMLElement>(`[data-row-index="${pending.index}"]`);
      if (target) {
        pendingRef.current = null;
        target.scrollIntoView({ block: "nearest" });
      } else if (pending.tries >= 6) {
        pendingRef.current = null;
      } else {
        pending.tries += 1;
        // Retried after this effect's own measuring below, on the next frame.
        requestAnimationFrame(() => scrollToRowRef.current?.(pending.index));
      }
    }
    // Read the rendered rows' heights; a change re-runs the window so the pads stay exact.
    let changed = false;
    const rows = list.children;
    for (let i = 0; i < rows.length; i += 1) {
      const index = range.start + i;
      if (index >= count) break;
      const height = (rows[i] as HTMLElement).getBoundingClientRect().height;
      if (height > 0 && Math.abs((heightsRef.current[index] ?? estimate) - height) > 0.5) {
        heightIndexRef.current?.update(index, heightsRef.current[index] ?? estimate, height);
        heightsRef.current[index] = height;
        changed = true;
      }
    }
    // A new row count recomputes before paint, or the old pads show for a frame.
    if (changed || heightsRef.current.length !== count) compute();
  });

  // After every render, as a ref's change starts none; before paint, so a late list never shows unwindowed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    setAttachedList(listRef.current);
  });

  useEffect(() => {
    compute();
    const scroller = scrollParent(attachedList);
    if (!scroller) return undefined;
    const onScroll = () => compute();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => compute());
    observer?.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, [attachedList, compute]);

  useEffect(() => {
    scrollToRowRef.current = scrollToRow;
  }, [scrollToRow]);

  return [range, listRef, scrollToRow];
}
