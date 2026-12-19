/** The control that had focus outside the panel when it opened, or none. */
export function openerToRemember(
  active: Element | null,
  panel: HTMLElement | null,
): HTMLElement | null {
  return active instanceof HTMLElement && active !== document.body && !panel?.contains(active)
    ? active
    : null;
}

/**
 * Whether focus already sits on a real control outside the panel when it closes: a close pressed on
 * the toolbar toggle leaves focus on that toggle, where it belongs.
 */
export function focusIsOutsidePanel(focused: Element | null, panel: HTMLElement | null): boolean {
  return Boolean(focused && focused !== document.body && !panel?.contains(focused));
}
