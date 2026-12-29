import { cn } from "@/shared/lib/cn";

import { GIT_LIST_WIDTH } from "../tokens/git-frame";
import { areaClass } from "./area";

/**
 * The list of whatever the sidebar has open: the one area of the page (`areaClass`), one width, so another entry
 * moves no edge. Needs `GIT_EDGE` over it. Its words start 20 from the sidebar or, with none beside it, 20 from the
 * sheet, under the branch's name; `--git-row-out` is how far the box of a row reaches out before them.
 */
export function gitListColumn(isSideFolded: boolean): string {
  return cn(areaClass({ top: "bar", left: isSideFolded ? "sheet" : "pane", right: "fold" }), "shrink-0", isSideFolded ? "pl-3 [--git-row-out:0.5rem]" : "pl-5", GIT_LIST_WIDTH, "@max-fold/page:w-auto @max-fold/page:pl-[calc(var(--git-edge)-var(--area-gap))]");
}
