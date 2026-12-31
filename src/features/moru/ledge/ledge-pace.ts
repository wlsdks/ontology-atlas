const WALK_FROM_MS = 180;
const WALK_MS_PER_PX = 0.75;
const WALK_AT_MOST_MS = 1000;

/** A far week is walked to faster than a near one, and none keeps a person waiting. */
export const walkMs = (px: number): number => Math.min(WALK_AT_MOST_MS, WALK_FROM_MS + Math.abs(px) * WALK_MS_PER_PX);
