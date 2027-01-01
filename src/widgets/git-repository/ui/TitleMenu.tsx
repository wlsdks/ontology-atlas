import { RowMenuPress } from "./acts/RowMenuPress";

/** On what a commit's row says: its cut stands left of the press while that is seen. */
export const WORDS_UNDER_TITLE_MENU = "@max-[44rem]/list:group-hover/row:pr-8 @max-[44rem]/list:group-has-focus-visible/row:pr-8 @max-[44rem]/list:group-data-menu-open/row:pr-8";
/** The same on the author's column of a wide list, so that only the name gives way. */
export const AUTHOR_UNDER_TITLE_MENU = "@min-[44rem]/list:group-hover/row:pr-8 @min-[44rem]/list:group-has-focus-visible/row:pr-8 @min-[44rem]/list:group-data-menu-open/row:pr-8";

/** The menu of a commit's row: over the end of what it says, before its hash. It takes no room of its own. */
export function TitleMenu() {
  return (
    <span className="relative h-7 w-0 shrink-0">
      <RowMenuPress className="top-0 right-0 bg-[color:var(--git-row-press)]" />
    </span>
  );
}
