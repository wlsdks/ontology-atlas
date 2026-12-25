/** Parts joined into one body, as a resource bar is: thin lines between them and round corners only outside. */
export const JOINED_BLOCK_CLASS = 'grid gap-px overflow-hidden rounded-card';

/** Inside the part's edge, so the block's round corners cut nothing off, and above what fills the part. A press elsewhere that leads here shows it too, by mouse as well (`data-arrived`). */
export const PART_FOCUS_CLASS = 'relative outline-hidden [&:is(:focus-visible,[data-arrived]:focus)]:after:pointer-events-none [&:is(:focus-visible,[data-arrived]:focus)]:after:absolute [&:is(:focus-visible,[data-arrived]:focus)]:after:inset-0.5 [&:is(:focus-visible,[data-arrived]:focus)]:after:rounded-chip [&:is(:focus-visible,[data-arrived]:focus)]:after:ring-2 [&:is(:focus-visible,[data-arrived]:focus)]:after:ring-inset [&:is(:focus-visible,[data-arrived]:focus)]:after:ring-[color:var(--color-indigo-focus-ring)]';
