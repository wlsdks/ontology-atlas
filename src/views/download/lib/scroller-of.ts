/** The site's page scrolls in a frame of its own, not in the window. */
export function scrollerOf(element: Element): Element | null {
  for (let each = element.parentElement; each; each = each.parentElement) if (/auto|scroll/.test(getComputedStyle(each).overflowY)) return each;
  return null;
}
