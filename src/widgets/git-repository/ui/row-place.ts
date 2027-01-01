/**
 * Where the words of History's lists stand. Before the lines is the time, `--spacing(9.5)` wide and 12 from them; a
 * list names the room of its lines in `--git-lanes`, and 14 after them every sentence and every name starts.
 */
export const AFTER_LINES = "pl-[calc(--spacing(16)+var(--git-lanes))]";
/** The same in a row, whose box starts `--git-row-out` further left. */
export const AFTER_LINES_IN_ROW = "pl-[calc(var(--git-row-out)+--spacing(16)+var(--git-lanes))]";
/** The lines themselves. */
export const AFTER_TIME = "left-12.5";

/** The box of a row: 14 out at the left, 6 in at the right. */
export const ROW_LINE = "-left-(--git-row-out) right-0";
export const ROW_BOX = "mr-1.5 min-w-0 flex-1 text-body";

/** What leaves a row while a commit is open beside the list, and what stands there only then. */
export const ALONE_ONLY = "@max-[30rem]/list:hidden";
export const BESIDE_ONLY = "@min-[30rem]/list:hidden";
