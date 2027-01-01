import { hexGutter } from "../model/board/face/hex-bands";
import { HEX_TYPE, type HexMeasure } from "../model/board/face/hex-tile-text";
import type { HexTile } from "../model/board/hex-board-shapes";
import { SQRT3 } from "../model/board/hex-grid";

const MIN_RADIUS_PX = 6;
const MAX_RADIUS_PX = 10;
const GAP_PX = 1.5;
/** Half the way to the next column of tiles, where a disc is as far from that column's counts as from its own. */
const HALF_COLUMN = 0.75;

export const checkFirstRadius = (R: number) => Math.max(MIN_RADIUS_PX, Math.min(MAX_RADIUS_PX, R * 0.22));
/** How far a "check first" number reaches from its centre on a cell of radius `R`. */
export const checkFirstReach = (R: number) => checkFirstRadius(R) + GAP_PX;

/** The baseline of a count that stands alone on its face, under the face's centre. */
export const BARE_NUMBER_PX = 4;

/** Half the width of the widest count on a board whose highest is `max`. */
export const halfWidestCount = (max: number, measure: HexMeasure) => measure("8".repeat(String(max).length), "plateMeta") / 2;

/**
 * Where a "check first" number stands from the centre of its tile's face: astride the top edge, left of the
 * counts. A tile's own count and those of the tiles behind and before it share one column, so beside that
 * column it covers none of them, however high each tile stands.
 */
export function checkFirstPlace(R: number, c: number, halfCount: number): { dx: number; dy: number } {
  return { dx: -Math.min(HALF_COLUMN * R, checkFirstReach(R) + halfCount + 1), dy: -((R - hexGutter(R)) * SQRT3 * c) / 2 };
}

const NONE: ReadonlySet<string> = new Set();

/**
 * The tiles whose bare count would lie under a "check first" number, which then goes unwritten: only on a
 * board too small for a wide count and a disc between two columns. `faceAt` is a face's centre on screen.
 */
export function countsUnderCheckFirst(R: number, c: number, halfCount: number, ordered: readonly HexTile[], tiles: readonly HexTile[], faceAt: (t: HexTile) => { x: number; y: number }): ReadonlySet<string> {
  const reach = checkFirstReach(R);
  if (ordered.length === 0 || HALF_COLUMN * R >= reach + halfCount) return NONE;
  const place = checkFirstPlace(R, c, halfCount);
  const discs = ordered.map((t) => ({ x: faceAt(t).x + place.dx, y: faceAt(t).y + place.dy }));
  const under = new Set<string>();
  for (const t of tiles) {
    const { x, y } = faceAt(t);
    const middle = y + BARE_NUMBER_PX - HEX_TYPE.plateMeta / 2;
    if (discs.some((disc) => Math.abs(disc.x - x) < reach + halfCount && Math.abs(disc.y - middle) < reach + HEX_TYPE.plateMeta / 2)) under.add(t.id);
  }
  return under;
}
