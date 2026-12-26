import type { Box, MoruSize, Point, WindowSize } from './body';
import { nearestClearSpot } from './clear-spot';
import { placeInCorner, placeInWindow, type KeptPlace, type MoruCorner } from './kept-place';

const SMALLEST: MoruSize = 32;
/** Farther than this from where he was put he would seem lost, so he goes to the corner he is known in. */
const NEAR_HIS_PLACE = 96;

export interface MoruSpot {
  feet: Point;
  /** What he is drawn at here: the chosen size, or the smallest where that one has no room. */
  size: MoruSize;
}

export interface Screen {
  window: WindowSize;
  corner: MoruCorner;
  controls: readonly Box[];
}

/**
 * Where he stands on this screen, clear of its controls: where he was put; there, but small, or small
 * and at most {@link NEAR_HIS_PLACE} away; else in his corner, or beside it. What was chosen and kept is
 * only read, so the next screen asks again from the start. O(c³) at worst against c controls.
 */
export function standingSpot(kept: KeptPlace | null, chosen: MoruSize, { window, corner, controls }: Screen): MoruSpot {
  const near = (feet: Point, size: MoruSize, within: number): MoruSpot | null => {
    const clear = nearestClearSpot(feet, size, window, controls, within);
    return clear && { feet: clear, size };
  };
  const put = kept && (near(placeInWindow(kept, chosen, window), chosen, 0) ?? near(placeInWindow(kept, SMALLEST, window), SMALLEST, NEAR_HIS_PLACE));
  if (put) return put;
  const small = placeInCorner(corner, SMALLEST, window);
  // Nobody chose the corner, so there his size counts for more than a few steps.
  return near(placeInCorner(corner, chosen, window), chosen, NEAR_HIS_PLACE) ?? near(small, SMALLEST, Infinity) ?? { feet: small, size: SMALLEST };
}
