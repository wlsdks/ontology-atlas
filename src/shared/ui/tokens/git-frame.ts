/** Git's text edge, where the folder's name in the title bar and the names of the sidebar's places start, and the sidebar's width from it. */
export const GIT_EDGE =
  "[--git-edge:max(2.5rem,min(4.5rem,calc((100cqw-var(--page-max))/2+2.5rem)))] [--git-side:calc(var(--git-edge)+var(--git-side-w))] @min-[1836px]/git:[--git-side:calc(var(--git-edge)+var(--git-side-w-wide))]" as const;

/** The list of whatever the sidebar has open, one width, so another entry moves no edge. Needs `GIT_EDGE` over it. */
export const GIT_LIST_COLUMN =
  "flex w-(--git-list-w) shrink-0 flex-col pl-6 @max-[1036px]/git:w-(--git-list-w-narrow) @min-[1836px]/git:w-(--git-list-w-wide) @max-fold/page:w-full @max-fold/page:pl-(--git-edge)" as const;
