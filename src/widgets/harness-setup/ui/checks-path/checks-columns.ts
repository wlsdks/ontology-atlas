/** The space between a row's cells. */
export const CELL_GAP = 'gap-x-4' as const;

/** A row's columns by what it lists; every row of a section wears the same ones, so its cells line up. */
export const ROW_COLUMNS = {
  /** A check, the command as written, where it runs. */
  command: 'grid-cols-[9.375rem_minmax(0,1fr)_4.5rem]',
  /** A hook, the file that holds it, when it runs. */
  hook: 'grid-cols-[minmax(0,16rem)_minmax(0,1fr)_minmax(0,18rem)] @max-fold/page:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_minmax(0,12rem)]',
  /** A CI job, its workflow's file, the system it runs on. */
  job: 'grid-cols-[minmax(0,1fr)_minmax(0,13.75rem)_4rem] @max-fold/page:grid-cols-[minmax(0,1fr)_minmax(0,9rem)_4rem]',
  /** A workflow and its file. */
  workflow: 'grid-cols-[minmax(0,1fr)_minmax(0,13.75rem)]',
  /** What the checks missed, and how often it was fixed. */
  missed: 'grid-cols-[minmax(0,1fr)_4.5rem]',
} as const;

/** Starts under the command: the name's column and the gap after it. */
export const UNDER_COMMAND = 'pl-[10.375rem]';
