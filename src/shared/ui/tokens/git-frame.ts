/**
 * Git's text edge, the sidebar's width, and `--git-name`: where the sidebar's names start, under the folder's name in
 * the title bar, with their marks under the page's. The title bar moves with no width, so neither does this.
 */
export const GIT_EDGE =
  "[--git-name:3.8125rem] [--git-edge:max(2.5rem,min(4.5rem,calc((100cqw-var(--page-max))/2+2.5rem)))] [--git-side:var(--git-side-w)] @min-[1664px]/git:[--git-side:var(--git-side-w-wide)]" as const;

/** The sidebar and the page. */
export const GIT_PAGE_GROUND = "bg-[color:var(--color-canvas)]" as const;
/** The list between them. */
export const GIT_LIST_GROUND = "bg-[color:var(--color-elevated)]" as const;
/** The line under a head of the page: it ends where the boxes of the files do, clear of the list. */
export const GIT_HEAD_LINE =
  "relative after:pointer-events-none after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-[color:var(--color-divider)] @max-fold/page:after:inset-x-[calc(var(--git-edge)-0.75rem)]" as const;

/** The list's width, which the head over it takes too while no sidebar stands beside them. */
export const GIT_LIST_WIDTH =
  "w-(--git-list-w) @max-[1036px]/git:w-(--git-list-w-narrow) @min-[1036px]/git:@max-[1536px]/git:w-(--git-list-w-mid) @min-[1664px]/git:w-(--git-list-w-wide)" as const;

/** The open row of the list: a box of the page's ground, whole inside its column like every other row, so the line beside it runs on. */
export const GIT_ROW_OPEN = "rounded-card bg-[color:var(--color-canvas)]" as const;
