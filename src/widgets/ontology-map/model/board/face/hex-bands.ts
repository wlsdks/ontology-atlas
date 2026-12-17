import type { HexBoardLayout } from "../hex-board-shapes";

/** Largest cell size at rest (spec §1). */
const HEX_MAX_FIT_RADIUS = 60;
/** The zoom clamp (spec §6). */
export const HEX_MIN_RADIUS = 8;
export const HEX_MAX_RADIUS = 96;
/** Semantic zoom thresholds (spec §7). */
export const HEX_BAND_TILES = 28;
export const HEX_BAND_NAMES = 44;

export function fitHexRadius(bounds: HexBoardLayout["bounds"], room: { width: number; height: number }): number {
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  const r = Math.floor(Math.min(room.width / w, room.height / h));
  return Math.max(HEX_MIN_RADIUS, Math.min(HEX_MAX_FIT_RADIUS, r));
}

/** Routes run in the 2·GUT gap between faces. */
export function hexGutter(R: number): number {
  return R >= 44 ? 4 : R >= 28 ? 3 : 1.5;
}

export type HexBand = "regions" | "tiles" | "names";

export function hexBandFor(R: number, namesFrom: number): HexBand {
  if (R >= namesFrom) return "names";
  if (R >= HEX_BAND_TILES) return "tiles";
  return "regions";
}
