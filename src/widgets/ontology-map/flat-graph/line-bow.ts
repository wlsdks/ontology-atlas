import type { Point } from "../dial/dial-shapes";

/** The project's name and disc about its centre, in screen px: what a line between two domains passes beside. */
export interface HubBlock { at: Point; halfWidthPx: number; upPx: number; downPx: number }

/** Air, px, between a domain line and the project's block. */
const HUB_AIR_PX = 6;
/** The most a line bends to pass the block, as a multiple of the usual bow. */
const BOW_MAX = 3;
/** The nearest to either end, as a share of the chord, a corner may ask for a bow: past it the bow runs away. */
const END_SHARE = 0.12;

/**
 * The bow a line from `from` to `to` takes to pass beside the project's block rather than through its
 * name: the usual one where that clears it, else the least that does. It passes on the side of the
 * project's disc the usual curve already runs on, which no zoom changes, so zooming never throws a
 * line across the name. `from` and `to` are in the units `scale` turns into screen px. O(1).
 */
export function bowPastHub(from: Point, to: Point, scale: number, hub: HubBlock | null, bow: number): number {
  if (hub === null) return bow;
  const dx = (to.x - from.x) * scale;
  const dy = (to.y - from.y) * scale;
  const square = dx * dx + dy * dy;
  if (square === 0) return bow;
  const hx = (hub.at.x - from.x) * scale;
  const hy = (hub.at.y - from.y) * scale;
  // Along the chord from 0 to 1, and off it as a multiple of its length, the way the bow is measured.
  const share = (hx * dx + hy * dy) / square;
  if (share <= 0 || share >= 1) return bow;
  const outside = (hy * dx - hx * dy) / square < 2 * share * (1 - share) * bow;
  let past = bow;
  for (let corner = 0; corner < 4; corner += 1) {
    const x = hx + (corner % 2 === 0 ? -1 : 1) * (hub.halfWidthPx + HUB_AIR_PX);
    const y = hy + (corner < 2 ? -hub.upPx - HUB_AIR_PX : hub.downPx + HUB_AIR_PX);
    const t = Math.min(1 - END_SHARE, Math.max(END_SHARE, (x * dx + y * dy) / square));
    const needed = (y * dx - x * dy) / square / (2 * t * (1 - t));
    past = outside ? Math.max(past, needed) : Math.min(past, needed);
  }
  return Math.max(-BOW_MAX * bow, Math.min(BOW_MAX * bow, past));
}
