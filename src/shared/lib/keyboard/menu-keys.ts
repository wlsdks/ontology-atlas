const MENU_ITEM = '[role="menuitem"]:not([disabled])';

/** The item an arrow, Home or End moves to in an open `role="menu"`; null for any other key. */
export function menuItemForKey(menu: HTMLElement | null, key: string): HTMLElement | null {
  // An item the menu's width hides takes no focus, so the arrows would stop at it.
  const items = [...(menu?.querySelectorAll<HTMLElement>(MENU_ITEM) ?? [])].filter((item) => item.checkVisibility?.() ?? true);
  const at = items.indexOf(document.activeElement as HTMLElement);
  switch (key) {
    case 'ArrowDown':
      return items[(at + 1) % items.length] ?? null;
    case 'ArrowUp':
      return items[at <= 0 ? items.length - 1 : at - 1] ?? null;
    case 'Home':
      return items[0] ?? null;
    case 'End':
      return items.at(-1) ?? null;
    default:
      return null;
  }
}
