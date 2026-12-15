// A stage list is one grid: every group, its rows and Push times are subgrids of it, so a column
// starts at one x in every row of the stage, whatever group the row is in.

/**
 * Edit, Commit and Push: a name as wide as the widest up to 15rem, what it runs, and whether a pull
 * request's CI runs it too.
 */
export const PAIR_GRID = 'grid grid-cols-[fit-content(15rem)_minmax(0,1fr)_6rem] gap-x-3';
/** Pull request and After merge: a job or workflow, then its file. */
export const END_GRID = 'grid grid-cols-[minmax(0,24rem)_minmax(0,1fr)] gap-x-3';
/** A group, list or row inside the stage's grid. */
export const SUBGRID = 'col-span-full grid grid-cols-subgrid';
/** Push times after its name, across the command and CI tracks: last push, range in words, range as a mark. */
export const PUSH_TIMES_TAIL = 'col-span-2 grid grid-cols-[minmax(0,17rem)_minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-x-3';
