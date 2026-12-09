import type { SetupSectionId } from '../model/harness-setup';

/**
 * How the Setup loop composes for the width it is given. `stack` puts the stages under each other;
 * `compact` and `regular` put the strip above the item list and the detail; `wide` puts every item
 * under its own stage and the detail in a column of its own, so no list pane is drawn.
 */
export type LoopTier = 'stack' | 'compact' | 'regular' | 'wide';

/** In rem, so text zoomed past the window drops to the next narrower composition. */
const COMPACT_FROM_REM = 45;
const REGULAR_FROM_REM = 72;
const WIDE_FROM_REM = 115;

/** O(1). `widthPx` is the Setup slot's own width, not the window's. */
export function loopTier(widthPx: number, remPx: number): LoopTier {
  const rem = widthPx / (remPx || 16);
  if (rem < COMPACT_FROM_REM) return 'stack';
  if (rem < REGULAR_FROM_REM) return 'compact';
  if (rem < WIDE_FROM_REM) return 'regular';
  return 'wide';
}

/**
 * The strip's columns: three stages sized by how many cells each holds (8 : 2 : 4), joined by two
 * arrow gutters. `wide` lays the items under the same columns, so a stage and its items share x.
 */
export const LOOP_COLUMNS: Readonly<Record<Exclude<LoopTier, 'stack'>, string>> = Object.freeze({
  compact: 'minmax(0,3.2fr) 1.5rem minmax(0,1.35fr) 1.5rem minmax(0,1.7fr)',
  regular: 'minmax(0,4fr) 2rem minmax(0,1.15fr) 2rem minmax(0,2fr)',
  wide: 'minmax(0,3.4fr) 2rem minmax(0,1.5fr) 2rem minmax(0,1.8fr)',
});

/** The list beside the detail; `wide` has no list, its detail column is fixed. */
export const WORK_COLUMNS: Readonly<Record<Exclude<LoopTier, 'stack'>, string>> = Object.freeze({
  compact: '18.75rem minmax(0,1fr)',
  regular: 'minmax(18.75rem,25rem) minmax(0,1fr)',
  wide: 'minmax(0,1fr) 1.5rem 46.25rem',
});

/** Cells per row inside a stage: Context's eight in two rows of four, Guardrails' two stacked. */
export const STAGE_CELL_COLUMNS: Readonly<Record<SetupSectionId, number>> = Object.freeze({
  context: 4,
  guardrails: 1,
  verification: 2,
});

/** Tools the folded filter keeps as segments beside All; the rest go under one menu. */
const FOLDED_SEGMENTS = 2;

/**
 * At `compact` and narrower the filter keeps the first tools and folds the rest under one menu, but
 * never folds a single tool: a menu of one is a segment that hides. O(tools).
 */
export function splitToolFilter<T>(tools: readonly T[], tier: LoopTier): { shown: T[]; folded: T[] } {
  const folds = (tier === 'compact' || tier === 'stack') && tools.length > FOLDED_SEGMENTS + 1;
  return folds
    ? { shown: tools.slice(0, FOLDED_SEGMENTS), folded: tools.slice(FOLDED_SEGMENTS) }
    : { shown: [...tools], folded: [] };
}

/** A session-start read never draws narrower than a visible sliver. */
export const LOAD_MIN_FILL_PX = 3;

/**
 * Where a tool's session-start read sits on one scale, the Codex cap, so the two meters compare
 * and the cap tick is the track's end. O(1).
 */
export function loadFraction(bytes: number, capBytes: number): number {
  if (capBytes <= 0) return 1;
  return Math.min(1, Math.max(0, bytes / capBytes));
}
