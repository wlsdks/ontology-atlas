import { cn } from "@/shared/lib/cn";
import { GIT_EDGE } from "@/shared/ui/tokens/git-frame";

/** The list and the page of one entry of the sidebar, on the list's ground, which the page's corner is cut from. */
export const LIST_AND_PAGE = cn(
  "flex min-h-0 min-w-0 flex-1 rounded-tl-card bg-[color:var(--color-panel)] @max-fold/page:flex-col @max-fold/page:rounded-none @fold/page:@max-[1036px]/git:[--git-code-gutter:var(--git-code-gutter-narrow)] @max-fold/page:[--git-code-gutter:--spacing(17)]",
  GIT_EDGE,
);

/** The room at the right of what stands over the list; on a narrow page the column has the page's edge. */
export const LIST_END = "pr-5 @max-fold/page:pr-0";

/** The page while nothing is open in it. */
export const EMPTY_PAGE = "min-w-0 flex-1 rounded-tl-card bg-[color:var(--color-elevated)] @max-fold/page:rounded-none";
