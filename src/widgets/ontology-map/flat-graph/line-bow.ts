import type { Point } from "../dial/dial-shapes";

/** A project's name and disc about its centre, in screen px: what a line between two domains passes beside. */
export interface HubBlock { id: string; at: Point; halfWidthPx: number; upPx: number; downPx: number }

/** Air, px, between a domain line and the project's block. */
const HUB_AIR_PX = 6;
/** The most a line bends to pass the block, as a multiple of the usual bow. */
const BOW_MAX = 3;
/** The nearest to either end, as a share of the chord, a corner may ask for a bow: past it the bow runs away. */
const END_SHARE = 0.12;
/** How far over or under a block's own bow a gap beside it is read: under any difference a line shows. */
const SIDE_STEP = 1e-6;

/**
 * The bow a line from `from` to `to` takes to pass beside the project's block rather than through its
 * name: the usual one where that clears it, else the least that does. It passes on the side of the
 * project's disc the usual curve already runs on, which no zoom changes, so zooming never throws a
 * line across the name. `from` and `to` are in the units `scale` turns into screen px. O(1).
 */
function bowPastHub(from: Point, to: Point, scale: number, hub: HubBlock, bow: number): number {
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

/** One block as bows: the bow through its disc's centre, and the least and most that touch it. */
interface HeldBows { centre: number; least: number; most: number }

/** The bows from `from` to `to` that run into `hub` at `scale`; false when it stands beside neither. O(1). */
function heldBows(into: HeldBows, from: Point, to: Point, scale: number, hub: HubBlock): boolean {
  const dx = (to.x - from.x) * scale;
  const dy = (to.y - from.y) * scale;
  const square = dx * dx + dy * dy;
  const hx = (hub.at.x - from.x) * scale;
  const hy = (hub.at.y - from.y) * scale;
  const share = (hx * dx + hy * dy) / square;
  if (!(share > 0 && share < 1)) return false;
  into.centre = (hy * dx - hx * dy) / square / (2 * share * (1 - share));
  into.least = Infinity;
  into.most = -Infinity;
  for (let corner = 0; corner < 4; corner += 1) {
    const x = hx + (corner % 2 === 0 ? -1 : 1) * (hub.halfWidthPx + HUB_AIR_PX);
    const y = hy + (corner < 2 ? -hub.upPx - HUB_AIR_PX : hub.downPx + HUB_AIR_PX);
    const t = Math.min(1 - END_SHARE, Math.max(END_SHARE, (x * dx + y * dy) / square));
    const needed = (y * dx - x * dy) / square / (2 * t * (1 - t));
    into.least = Math.min(into.least, needed);
    into.most = Math.max(into.most, needed);
  }
  return true;
}

const held: HeldBows[] = [];
/** The free bows of the gap `gapAt` read last: from `gap.low` to `gap.high`, none when they cross. */
const gap = { low: 0, high: 0 };

/** The gap between the blocks whose centre bows lie under `side` and those over it. O(blocks). */
function gapAt(count: number, side: number): void {
  gap.low = -Infinity;
  gap.high = Infinity;
  for (let i = 0; i < count; i += 1) {
    const { centre, least, most } = held[i]!;
    if (centre < side) gap.low = Math.max(gap.low, most);
    else gap.high = Math.min(gap.high, least);
  }
}

/** The bow in the gap nearest the usual one, or midway between two blocks that leave the air no room. */
function bowInGap(bow: number): number {
  return gap.low <= gap.high ? Math.min(gap.high, Math.max(gap.low, bow)) : (gap.low + gap.high) / 2;
}

function readBlocks(from: Point, to: Point, scale: number, hubs: readonly HubBlock[]): number {
  let count = 0;
  for (let i = 0; i < hubs.length; i += 1) {
    if (held.length === count) held.push({ centre: 0, least: 0, most: 0 });
    if (heldBows(held[count]!, from, to, scale, hubs[i]!)) count += 1;
  }
  return count;
}

/**
 * The bow a line takes past every project's block. One project keeps `bowPastHub`; of several, the
 * line runs in the gap between two blocks that asks least of the usual bow, chosen at the least zoom
 * (`floorShare` of `scale`), where blocks stand closest together; where none has the air, in
 * the one that lacks least. Which blocks a gap lies between is
 * the same at every zoom, so zooming never throws a line across a name. O(blocks²).
 */
export function bowPastHubs(from: Point, to: Point, scale: number, hubs: readonly HubBlock[], bow: number, floorShare = 1): number {
  if (hubs.length === 0) return bow;
  if (hubs.length === 1) return bowPastHub(from, to, scale, hubs[0]!, bow);
  if (from.x === to.x && from.y === to.y) return bow;
  const count = readBlocks(from, to, scale * floorShare, hubs);
  if (count === 0) return bow;
  const most = BOW_MAX * Math.abs(bow);
  let side = bow;
  let least = Infinity;
  for (let k = -1; k < 2 * count; k += 1) {
    // The gap the usual bow is in, then the ones just under and just over each block.
    const centre = k < 0 ? bow : held[k >> 1]!.centre;
    const at = k < 0 ? bow : centre + (k % 2 === 0 ? -1 : 1) * SIDE_STEP;
    gapAt(count, at);
    const taken = bowInGap(bow);
    // A gap too narrow for the air costs more than any that has it, by how much it lacks.
    const cost = Math.abs(taken) > most ? Infinity : gap.low <= gap.high ? Math.abs(taken - bow) : 2 * most + gap.low - gap.high;
    if (cost < least) {
      least = cost;
      side = at;
    }
  }
  gapAt(readBlocks(from, to, scale, hubs), side);
  return Math.max(-most, Math.min(most, bowInGap(bow)));
}
