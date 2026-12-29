import { cn } from "@/shared/lib/cn";
import { GIT_EDGE, GIT_PAGE_GROUND } from "@/shared/ui/tokens/git-frame";

/** The list and the page of one entry of the sidebar. */
export const LIST_AND_PAGE = cn(
  "flex min-h-0 min-w-0 flex-1 @max-fold/page:flex-col @max-fold/page:[--git-code-gutter:--spacing(14)]",
  GIT_PAGE_GROUND,
  GIT_EDGE,
);

/** The list while no commit is open: it has the whole page, and its rows say more. */
export const LIST_ALONE = "w-auto min-w-0 flex-1 shadow-none @max-[1036px]/git:w-auto @min-[1036px]/git:@max-[1536px]/git:w-auto @min-[1664px]/git:w-auto";

/** The room at the right of what stands over the list; on a narrow page the column has the page's edge. */
export const LIST_END = "pr-5 @max-fold/page:pr-0";

/** The page while nothing is open in it. */
export const EMPTY_PAGE = "min-w-0 flex-1";
