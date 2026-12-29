import { cn } from "@/shared/lib/cn";

import { areaClass } from "../surfaces/area";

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

/**
 * The list of whatever the sidebar has open: the one area of the page (`areaClass`), one width, so another entry
 * moves no edge. Needs `GIT_EDGE` over it. Its words start 20 from the sidebar or, with none beside it, 20 from the
 * sheet, under the branch's name; `--git-row-out` is how far the box of a row reaches out before them.
 */
export function gitListColumn(isSideFolded: boolean): string {
  return cn(areaClass({ top: "bar", left: isSideFolded ? "sheet" : "pane", right: "fold" }), "shrink-0", isSideFolded ? "pl-3 [--git-row-out:0.5rem]" : "pl-5", GIT_LIST_WIDTH, "@max-fold/page:w-auto @max-fold/page:pl-[calc(var(--git-edge)-var(--area-gap))]");
}

/** The open row of the list: a box of the page's ground, whole inside its column like every other row, so the line beside it runs on. */
export const GIT_ROW_OPEN = "rounded-card bg-[color:var(--color-canvas)]" as const;
