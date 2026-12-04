import { useCallback, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

const ITEM = '[data-chart-item]';

function regionItems(root: HTMLElement, region: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`[data-chart-region="${CSS.escape(region)}"] ${ITEM}`)];
}

/**
 * Each region of the chart (the goal strip, the floor, the tray) is one tab stop: its last focused
 * item, else its first. Arrows move to the previous or next item of the region in reading order,
 * Home and End to its ends; Enter presses the focused button natively. The tab stop is written on
 * the elements after each render, so React never resets it.
 */
export function useChartRovingFocus(rootRef: RefObject<HTMLElement | null>) {
  const activeRef = useRef(new Map<string, HTMLElement>());

  const settle = useCallback((root: HTMLElement, region: string) => {
    const items = regionItems(root, region);
    const remembered = activeRef.current.get(region);
    const active = remembered && items.includes(remembered) ? remembered : items[0];
    for (const item of items) item.tabIndex = item === active ? 0 : -1;
  }, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const regions = new Set([...root.querySelectorAll<HTMLElement>('[data-chart-region]')].map((element) => element.dataset.chartRegion!));
    for (const region of regions) settle(root, region);
  });

  const onFocus = useCallback((event: { target: EventTarget }) => {
    const root = rootRef.current;
    const item = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(ITEM) : null;
    const region = item?.closest<HTMLElement>('[data-chart-region]')?.dataset.chartRegion;
    if (!root || !item || !region) return;
    activeRef.current.set(region, item);
    settle(root, region);
  }, [rootRef, settle]);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    const root = rootRef.current;
    const item = event.target instanceof HTMLElement && event.target.matches(ITEM) ? event.target : null;
    const region = item?.closest<HTMLElement>('[data-chart-region]')?.dataset.chartRegion;
    if (!root || !item || !region) return;
    const items = regionItems(root, region);
    const at = items.indexOf(item);
    const next = event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? items[Math.min(items.length - 1, at + 1)]
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? items[Math.max(0, at - 1)]
        : event.key === 'Home'
          ? items[0]
          : event.key === 'End' ? items[items.length - 1] : null;
    if (!next) return;
    event.preventDefault();
    next.focus();
  }, [rootRef]);

  return { onFocus, onKeyDown };
}
