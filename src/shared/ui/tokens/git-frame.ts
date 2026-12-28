/** Git's text edge: the folder's name in the title bar, and where the text of both tabs' lists starts. */
export const GIT_EDGE =
  "[--git-edge:max(2.5rem,min(4.5rem,calc((100cqw-var(--page-max))/2+2.5rem)))]" as const;

/** The list beside the page in both of Git's tabs, one width, so a change of tab moves no edge. Needs `GIT_EDGE` over it. */
export const GIT_LIST_COLUMN =
  "flex w-[calc(var(--git-edge)+var(--git-list-w))] shrink-0 flex-col pl-(--git-edge) @max-[1036px]/git:w-[calc(var(--git-edge)+var(--git-list-w-narrow))] @min-[1636px]/git:w-[calc(var(--git-edge)+var(--git-list-w-wide))] @max-fold/page:w-full" as const;
