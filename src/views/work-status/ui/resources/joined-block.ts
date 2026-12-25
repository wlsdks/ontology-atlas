/** Parts joined into one body, as a resource bar is: thin lines between them and round corners only outside. */
export const JOINED_BLOCK_CLASS = 'grid gap-px overflow-hidden rounded-card';

/** Inside the part's edge, so the block's round corners cut nothing off, and above what fills the part. */
export const PART_FOCUS_CLASS = 'relative outline-hidden focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0.5 focus-visible:after:rounded-chip focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[color:var(--color-indigo-focus-ring)]';
