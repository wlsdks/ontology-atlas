/** Above what fills the row, a little outside its words. */
export const PART_FOCUS_CLASS = 'relative outline-hidden focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:-inset-x-2 focus-visible:after:inset-y-0 focus-visible:after:rounded-card focus-visible:after:ring-2 focus-visible:after:ring-[color:var(--color-indigo-focus-ring)]';

/** Who listens, the ports, for how long, and the press: one set of columns down the whole list. */
export const PORT_COLUMNS_CLASS = 'grid min-h-7.5 grid-cols-[minmax(0,1fr)_9.25rem_5.25rem_4rem] items-center gap-x-3 whitespace-nowrap';
export const PORT_AGE_CLASS = 'truncate text-right tabular-nums text-[color:var(--color-text-tertiary)]';
export const PORT_GROUP_CLASS = 'flex h-8 min-w-0 items-center gap-2 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
