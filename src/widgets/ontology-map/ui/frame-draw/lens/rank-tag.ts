import type { Box } from "../../../dial/dial-shapes";

/** A rank tag's side against the name size: the figure with a pad of ground on each side. */
export const RANK_TAG_PER_NAME_PX = 1.3;

export interface TagSpot {
  x: number;
  y: number;
}

/** Half a rank tag's side for names of `namePx`. */
export function rankTagHalf(namePx: number): number {
  return (namePx * RANK_TAG_PER_NAME_PX) / 2;
}

/**
 * Where a rank tag may stand round its mark, relative to the mark's centre, in the order it tries
 * them: opposite the side the name leans on, then the two sides across from it (upper or left
 * first), then the two corners away from the name. Never on the name's own side. `lean` is the
 * name's centre against the mark; null (no name drawn) puts the tag before the mark, as a list
 * reads. `reach` is from the mark's centre to the tag's. O(1).
 */
export function rankTagSpots(lean: TagSpot | null, reach: number): readonly TagSpot[] {
  const cx = lean?.x ?? 1;
  const cy = lean?.y ?? 0;
  const across = Math.abs(cx) >= Math.abs(cy);
  const away = -Math.sign((across ? cx : cy) || 1) * reach;
  return across
    ? [{ x: away, y: 0 }, { x: 0, y: -reach }, { x: 0, y: reach }, { x: away, y: -reach }, { x: away, y: reach }]
    : [{ x: 0, y: away }, { x: -reach, y: 0 }, { x: reach, y: 0 }, { x: -reach, y: away }, { x: reach, y: away }];
}

/** The tag of half side `half` standing at `spot` from a mark at (`x`, `y`). */
export function rankTagBox(spot: TagSpot, half: number, x = 0, y = 0): Box {
  return { minX: x + spot.x - half, maxX: x + spot.x + half, minY: y + spot.y - half, maxY: y + spot.y + half };
}
