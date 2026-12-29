import { RowMenuPress } from "./acts/RowMenuPress";

/** The menu of a commit's row: over the end of its title, before what stands beside it. It takes no room of its own. */
export function TitleMenu() {
  return (
    <span className="relative -ml-3.5 h-7 w-0 shrink-0">
      <RowMenuPress className="top-0 right-0 bg-[color:var(--git-row-press)]" />
    </span>
  );
}
