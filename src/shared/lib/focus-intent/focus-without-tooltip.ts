const focusSetByTheApp = new WeakSet<Element>();

/**
 * Hands focus to a control without opening its tooltip. Focus the app sets is not the person arriving
 * there: the hint would stand over what just opened, and an open tooltip is the top dismissable layer,
 * which takes the next Escape from the map's dismissal order.
 */
export function focusWithoutTooltip(element: HTMLElement | null | undefined, options?: FocusOptions) {
  if (!element) return;
  focusSetByTheApp.add(element);
  try {
    element.focus(options);
  } finally {
    focusSetByTheApp.delete(element);
  }
}

/** Asked while the focus event of `element` runs. */
export const isFocusSetByTheApp = (element: Element) => focusSetByTheApp.has(element);
