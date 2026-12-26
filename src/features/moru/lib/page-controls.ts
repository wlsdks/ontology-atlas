import type { Box, WindowSize } from '../model/body';

const CONTROL = 'a[href], button, input, select, textarea, summary, [role="button"], [role="tab"], [role="link"], [role="slider"], [role="switch"]';

const isScroller = (element: Element): boolean => {
  if (element.scrollHeight <= element.clientHeight) return false;
  const { overflowY } = getComputedStyle(element);
  return overflowY === 'auto' || overflowY === 'scroll';
};

/**
 * The controls a person can see and press on the screen now, as boxes. In a list that scrolls each
 * column of controls is one box as tall as the list, so what scrolls under him never moves him.
 * O(controls × depth); read on arrival, on a drop and on a resize, never on a scroll.
 */
export function readPageControls(window: WindowSize, isHis: (element: Element) => boolean): Box[] {
  const boxes = new Map<string, Box>();
  const scrollerOf = new Map<Element, Element | null>();
  const findScroller = (element: Element | null): Element | null => {
    if (!element || element === document.body) return null;
    const known = scrollerOf.get(element);
    if (known !== undefined) return known;
    const found = isScroller(element) ? element : findScroller(element.parentElement);
    scrollerOf.set(element, found);
    return found;
  };
  for (const control of document.querySelectorAll(CONTROL)) {
    if (isHis(control) || control.closest('[inert], [aria-hidden="true"]')) continue;
    const box = control.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1 || !isSeen(control)) continue;
    const scroller = findScroller(control.parentElement)?.getBoundingClientRect();
    const shown: Box = {
      left: Math.max(0, box.left, scroller?.left ?? 0),
      right: Math.min(window.width, box.right, scroller?.right ?? window.width),
      top: Math.max(0, scroller ? scroller.top : box.top),
      bottom: Math.min(window.height, scroller ? scroller.bottom : box.bottom),
    };
    if (shown.right <= shown.left || shown.bottom <= shown.top) continue;
    boxes.set([shown.left, shown.top, shown.right, shown.bottom].join(), shown);
  }
  return [...boxes.values()];
}

function isSeen(control: Element): boolean {
  if (typeof control.checkVisibility !== 'function') return true;
  return control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
}
