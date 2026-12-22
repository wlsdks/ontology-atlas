/**
 * The map's coverage fact as the bottom-left legend draws it: a ten-step meter of code features on
 * the map, and whether the fact stands whole beside the legend's keys and the camera group.
 */

export const COVERAGE_METER_STEPS = 10;

/**
 * Filled steps of the meter, O(1). Any mapped feature fills at least one step and anything short of
 * all of them leaves one empty, so the meter never reads as none or all when the count does not.
 */
export function coverageMeterSteps(mapped: number, total: number, steps = COVERAGE_METER_STEPS): number {
  if (!(total > 0) || !(mapped > 0)) return 0;
  if (mapped >= total) return steps;
  return Math.min(steps - 1, Math.max(1, Math.round((mapped / total) * steps)));
}

export interface BottomRowWidths {
  /** The row the legend and the camera group share. */
  rowPx: number;
  rowGapPx: number;
  /** The camera group without its scope line; zero while it is not drawn. */
  cameraPx: number;
  /** The camera group's scope line with its divider; zero while it says nothing. */
  scopePx: number;
  /** The legend surface's own padding and border. */
  legendChromePx: number;
  /** The keys laid out on one line. */
  keysPx: number;
  /** The coverage fact with its divider, on one line. */
  coveragePx: number;
}

/**
 * What the bottom row has room for, O(1). The keys and the camera controls always stand; the scope
 * line comes next, then the coverage fact, each whole or not drawn at all, so the keys stay on one line.
 */
export function bottomRowRoom(widths: BottomRowWidths): { scope: boolean; coverage: boolean } {
  const camera = widths.cameraPx > 0 ? widths.cameraPx + widths.rowGapPx : 0;
  const base = widths.legendChromePx + widths.keysPx + camera;
  const scope = base + widths.scopePx <= widths.rowPx;
  return { scope, coverage: base + (scope ? widths.scopePx : 0) + widths.coveragePx <= widths.rowPx };
}
