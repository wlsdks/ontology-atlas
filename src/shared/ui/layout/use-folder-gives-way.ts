import { useLayoutEffect, type RefObject } from 'react';

const NAME_AWAY = 'data-folder-name-away';
/** What leaves after the folder's name: the page's fact, or its presses for the one that holds them. */
export type LastToGive = 'data-fact-away' | 'data-actions-folded';

const px = (length: string) => Number.parseFloat(length) || 0;

/** The width a cut text inside `box` would take besides what it has. */
function cutIn(box: Element): number {
  return [...box.querySelectorAll<HTMLElement>('[data-gives-way]')].reduce((sum, part) => sum + Math.max(0, part.scrollWidth - part.clientWidth), 0);
}

/** The width such a text still has inside `box`. */
function leftToCut(box: Element): number {
  return [...box.querySelectorAll<HTMLElement>('[data-gives-way]')].reduce((sum, part) => sum + part.clientWidth, 0);
}

/** Whether the row's children fit with every text whole, or `cut` as far as it goes. */
function fits(row: HTMLElement, texts: 'whole' | 'cut' = 'whole'): boolean {
  const style = getComputedStyle(row);
  const children = [...row.children];
  const wanted = children.reduce((sum, child) => sum + Math.max(child.getBoundingClientRect().width, child.scrollWidth) + (texts === 'whole' ? cutIn(child) : -leftToCut(child)), 0);
  return wanted + px(style.paddingLeft) + px(style.paddingRight) + px(style.columnGap) * (children.length - 1) <= row.clientWidth + 0.5;
}

/**
 * On a page too narrow for its list, the folder's name is the first of the title bar to go: its chip keeps
 * the picture. Written on the row itself, before paint, so what gives way next measures the room it left.
 * When the rest does not fit even with its texts cut, `last` leaves whole, the name comes back where that
 * made the room, and `onLastAway` hears of it.
 */
export function useFolderGivesWay(row: RefObject<HTMLElement | null>, isAsked: boolean, last: LastToGive | null = null, onLastAway?: (isAway: boolean) => void) {
  useLayoutEffect(() => {
    const element = row.current;
    if (!element || !isAsked || typeof ResizeObserver === 'undefined') return undefined;
    const settle = () => {
      if (element.clientWidth === 0) return;
      element.removeAttribute(NAME_AWAY);
      if (last) element.removeAttribute(last);
      if (!fits(element)) element.setAttribute(NAME_AWAY, '');
      if (!last) return;
      const isAway = !fits(element, 'cut');
      if (isAway) {
        element.setAttribute(last, '');
        element.removeAttribute(NAME_AWAY);
        if (!fits(element)) element.setAttribute(NAME_AWAY, '');
      }
      onLastAway?.(isAway);
    };
    const observer = new ResizeObserver(settle);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    settle();
    return () => {
      observer.disconnect();
      element.removeAttribute(NAME_AWAY);
      if (last) element.removeAttribute(last);
      onLastAway?.(false);
    };
  }, [row, isAsked, last, onLastAway]);
}
