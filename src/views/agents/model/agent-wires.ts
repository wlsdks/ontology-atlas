/**
 * Geometry of the wires that join each agent row to the folder tile, in the wire column's own
 * coordinates: x runs from the rows' right edge (0) to the folder tile's left edge (`widthPx`).
 * Each wire leaves its row level and arrives level, so its ends read as plugs. O(rows).
 */

/** Gap between neighbouring wire ends at the folder, so n ends stay within ±(n − 1)·3px of its centre. */
const END_SPREAD_PX = 6;
/** Where the curve turns, as a share of the column width: past the middle, so the bend sits near the folder. */
const BEND_AT = 0.55;

/** Where each of `count` wires meets the folder: fanned evenly around its centre, in row order. */
export function wireEnds(count: number, folderCentreY: number): number[] {
  return Array.from({ length: count }, (_, index) => folderCentreY + (index - (count - 1) / 2) * END_SPREAD_PX);
}

/** One wire from a row centre at `fromY` to the folder at `toY`. */
export function wirePath(fromY: number, toY: number, widthPx: number): string {
  const bendX = round(widthPx * BEND_AT);
  return `M 0 ${round(fromY)} C ${bendX} ${round(fromY)} ${bendX} ${round(toY)} ${round(widthPx)} ${round(toY)}`;
}

/** One path per row centre, each ending at its own fanned point on the folder. */
export function wirePaths(rowCentresY: readonly number[], folderCentreY: number, widthPx: number): string[] {
  const ends = wireEnds(rowCentresY.length, folderCentreY);
  return rowCentresY.map((fromY, index) => wirePath(fromY, ends[index]!, widthPx));
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
