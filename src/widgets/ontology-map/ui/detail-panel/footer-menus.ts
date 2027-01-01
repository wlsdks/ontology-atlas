/**
 * The footer's two menus. A menu of one action stands as that action under its own name, and two such names
 * are wider than the panel, so they share the menu that is only a sign.
 */
export function footerMenus<Action>(edit: readonly Action[], more: readonly Action[]): { edit: readonly Action[]; more: readonly Action[] } {
  return edit.length === 1 && more.length === 1 ? { edit: [], more: [...edit, ...more] } : { edit, more };
}
