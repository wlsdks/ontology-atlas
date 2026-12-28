// A stage list is one grid: every group, its rows and Push times are subgrids of it, so a column
// starts at one x in every row of the stage, whatever group the row is in.

/**
 * The space between a row's cells. A row button's own `gap` would override the subgrid's, so the
 * rows set this one too; at 24px a mono name never reads as the start of the command beside it.
 */
export const CELL_GAP = 'gap-x-6' as const;

/**
 * Edit, Commit and Push: a name as wide as the widest up to 15rem, what it runs up to 48rem, and
 * whether a pull request's CI runs it too, right after it: spare width stands at the row's end.
 */
export const PAIR_GRID = `grid grid-cols-[fit-content(15rem)_fit-content(48rem)_minmax(6rem,1fr)] ${CELL_GAP}`;
/** Pull request and After merge: a job or workflow, then its file. */
export const END_GRID = `grid grid-cols-[minmax(0,24rem)_minmax(0,1fr)] ${CELL_GAP}`;
/** What the checks missed: the kind in words, wrapped, then how often it was fixed. */
export const KIND_GRID = `grid grid-cols-[minmax(0,40rem)_minmax(6rem,1fr)] ${CELL_GAP}`;
/** A group, list or row inside the stage's grid. */
export const SUBGRID = 'col-span-full grid grid-cols-subgrid';
/** Push times after its name, across the command and CI tracks: last push, range in words, range as a mark. */
export const PUSH_TIMES_TAIL = 'col-span-2 grid grid-cols-[minmax(0,17rem)_minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-x-3';
