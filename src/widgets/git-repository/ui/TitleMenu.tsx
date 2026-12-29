import { RowMenuPress } from "./acts/RowMenuPress";

/** On the title: its cut stands left of the press while that is seen. */
export const TITLE_UNDER_MENU = "group-hover/row:pr-8 group-has-focus-visible/row:pr-8 group-data-menu-open/row:pr-8";

/** The menu of a commit's row: over the end of its title, before what stands beside it. It takes no room of its own. */
export function TitleMenu() {
  return (
    <span className="relative -ml-3.5 h-7 w-0 shrink-0">
      <RowMenuPress className="top-0 right-0 bg-[color:var(--git-row-press)]" />
    </span>
  );
}
