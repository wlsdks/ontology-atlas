/**
 * Git's text edge, the sidebar's width, and `--git-name`: where the sidebar's names start, under the folder's name in
 * the title bar, with their marks under the page's. The title bar moves with no width, so neither does this.
 */
export const GIT_EDGE =
  "[--git-name:3.8125rem] [--git-edge:max(2.5rem,min(4.5rem,calc((100cqw-var(--page-max))/2+2.5rem)))] [--git-side:var(--git-side-w)] @min-[1664px]/git:[--git-side:var(--git-side-w-wide)]" as const;

/** The sidebar and the page. */
export const GIT_PAGE_GROUND = "bg-[color:var(--color-canvas)]" as const;
/** The list between them. */
export const GIT_LIST_GROUND = "bg-[color:var(--git-list-ground)]" as const;
/**
 * The line at a column's right edge. A shadow under what the column holds, so the open row, which takes
 * the ground of the column beside it, runs over the line into it.
 */
export const GIT_COLUMN_LINE = "shadow-[inset_-1px_0_0_var(--color-border-strong)]" as const;

/** The list's width, which the head over it takes too while no sidebar stands beside them. */
export const GIT_LIST_WIDTH =
  "w-(--git-list-w) @max-[1036px]/git:w-(--git-list-w-narrow) @min-[1036px]/git:@max-[1536px]/git:w-(--git-list-w-mid) @min-[1664px]/git:w-(--git-list-w-wide)" as const;

/** The list of whatever the sidebar has open, one width, so another entry moves no edge. Needs `GIT_EDGE` over it. */
export const GIT_LIST_COLUMN =
  `flex shrink-0 flex-col bg-[color:var(--git-list-ground)] pl-5 shadow-[inset_-1px_0_0_var(--color-border-strong)] ${GIT_LIST_WIDTH} @max-fold/page:w-full @max-fold/page:pl-(--git-edge) @max-fold/page:shadow-none` as const;

/** The open row of the list: the page's ground, over the column's line and into the page. */
export const GIT_ROW_OPEN = "rounded-l-card rounded-r-none bg-[color:var(--color-canvas)] pr-5" as const;
