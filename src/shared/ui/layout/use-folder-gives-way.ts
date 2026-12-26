import { useLayoutEffect, type RefObject } from 'react';

const NAME_AWAY = 'data-folder-name-away';
const FACT_AWAY = 'data-fact-away';

const px = (length: string) => Number.parseFloat(length) || 0;

/** The width a cut text inside `box` would take besides what it has. */
function cutIn(box: Element): number {
  return [...box.querySelectorAll<HTMLElement>('[data-gives-way]')].reduce((sum, part) => sum + Math.max(0, part.scrollWidth - part.clientWidth), 0);
}

/** Whether the row's children fit at their natural widths. */
function fits(row: HTMLElement): boolean {
  const style = getComputedStyle(row);
  const children = [...row.children];
  const wanted = children.reduce((sum, child) => sum + Math.max(child.getBoundingClientRect().width, child.scrollWidth) + cutIn(child), 0);
  return wanted + px(style.paddingLeft) + px(style.paddingRight) + px(style.columnGap) * (children.length - 1) <= row.clientWidth + 0.5;
}

/**
 * On a page too narrow for its list, the folder's name is the first of the title bar to go: its chip keeps
 * the picture. Written on the row itself, before paint, so what gives way next measures the room it left.
 * A fact that may not be cut leaves whole when it does not fit even so, the name comes back where
 * that made the room, and `onFactAway` hears of it.
 */
export function useFolderGivesWay(row: RefObject<HTMLElement | null>, isAsked: boolean, onFactAway?: (isAway: boolean) => void) {
  useLayoutEffect(() => {
    const element = row.current;
    if (!element || !isAsked || typeof ResizeObserver === 'undefined') return undefined;
    const settle = () => {
      if (element.clientWidth === 0) return;
      element.removeAttribute(NAME_AWAY);
      element.removeAttribute(FACT_AWAY);
      if (!fits(element)) element.setAttribute(NAME_AWAY, '');
      if (!onFactAway) return;
      const isAway = !fits(element);
      if (isAway) {
        element.setAttribute(FACT_AWAY, '');
        element.removeAttribute(NAME_AWAY);
        if (!fits(element)) element.setAttribute(NAME_AWAY, '');
      }
      onFactAway(isAway);
    };
    const observer = new ResizeObserver(settle);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    settle();
    return () => {
      observer.disconnect();
      element.removeAttribute(NAME_AWAY);
      element.removeAttribute(FACT_AWAY);
      onFactAway?.(false);
    };
  }, [row, isAsked, onFactAway]);
}
