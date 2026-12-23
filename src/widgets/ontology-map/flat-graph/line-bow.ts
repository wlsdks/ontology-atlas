import type { Point } from "../dial/dial-shapes";

/** A project's name and disc about its centre, in screen px: what a line between two domains passes beside. */
export interface HubBlock {
  id: string; at: Point; halfWidthPx: number; upPx: number; downPx: number;
  /** How much of `upPx` and `downPx` the disc has gained since the least zoom, where it draws smallest. */
  gainedPx?: number;
}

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

/** The bows from `from` to `to` that run into `hub` at `scale`; false when it stands beside neither, or when no bow within `limit` either way reaches it. `atLeastZoom` reads the disc as small as it draws there. O(1). */
function heldBows(into: HeldBows, from: Point, to: Point, scale: number, hub: HubBlock, limit: number, atLeastZoom: boolean): boolean {
  const gained = atLeastZoom ? hub.gainedPx ?? 0 : 0;
  const [upPx, downPx] = [hub.upPx - gained, hub.downPx - gained];
  const dx = (to.x - from.x) * scale;
  const dy = (to.y - from.y) * scale;
  const square = dx * dx + dy * dy;
  const hx = (hub.at.x - from.x) * scale;
  const hy = (hub.at.y - from.y) * scale;
  const share = (hx * dx + hy * dy) / square;
  if (!(share > 0 && share < 1)) return false;
  const off = (hy * dx - hx * dy) / square;
  // A corner asks for at least twice its distance off the chord, so most blocks go without reading one.
  const reach = ((hub.halfWidthPx + HUB_AIR_PX) * Math.abs(dy) + (Math.max(upPx, downPx) + HUB_AIR_PX) * Math.abs(dx)) / square;
  if (2 * (Math.abs(off) - reach) > limit) return false;
  into.centre = off / (2 * share * (1 - share));
  into.least = Infinity;
  into.most = -Infinity;
  for (let corner = 0; corner < 4; corner += 1) {
    const x = hx + (corner % 2 === 0 ? -1 : 1) * (hub.halfWidthPx + HUB_AIR_PX);
    const y = hy + (corner < 2 ? -upPx - HUB_AIR_PX : downPx + HUB_AIR_PX);
    const t = Math.min(1 - END_SHARE, Math.max(END_SHARE, (x * dx + y * dy) / square));
    const needed = (y * dx - x * dy) / square / (2 * t * (1 - t));
    into.least = Math.min(into.least, needed);
    into.most = Math.max(into.most, needed);
  }
  return into.least <= limit && into.most >= -limit;
}

const held: HeldBows[] = [];
/** For each block of `held` once swept, the most any up to it touches and the least any after it does. */
const mostUpTo: number[] = [];
const leastFrom: number[] = [];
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

/** Reads into `held` the blocks of `hubs` a bow within `limit` could meet, and says which they are in `which`. O(blocks). */
function readBlocks(from: Point, to: Point, scale: number, hubs: readonly HubBlock[], limit: number, which: number[]): number {
  let kept = 0;
  for (let i = 0; i < hubs.length; i += 1) {
    if (held.length === kept) held.push({ centre: 0, least: 0, most: 0 });
    if (!heldBows(held[kept]!, from, to, scale, hubs[i]!, limit, true)) continue;
    which[kept] = i;
    kept += 1;
  }
  which.length = kept;
  return kept;
}

/** Orders the first `count` of `held` by centre and reads what lies on either side of each. O(count log count). */
function sweepBlocks(count: number): void {
  const some = held.slice(0, count).sort((a, b) => a.centre - b.centre);
  for (let i = 0; i < count; i += 1) {
    held[i] = some[i]!;
    mostUpTo[i] = Math.max(i > 0 ? mostUpTo[i - 1]! : -Infinity, some[i]!.most);
  }
  leastFrom[count] = Infinity;
  for (let i = count - 1; i >= 0; i -= 1) leastFrom[i] = Math.min(leastFrom[i + 1]!, some[i]!.least);
}

/** The gap a line runs through at every zoom: a bow inside it, and the blocks it could meet, by index. */
export interface LineGap { side: number; near: number[] }

/**
 * The gap that asks least of the usual bow, at the least zoom, where blocks stand closest together;
 * where none has the air, the one that lacks least. `scale` is the least zoom's. O(blocks + near log near).
 */
export function gapPastHubs(from: Point, to: Point, scale: number, hubs: readonly HubBlock[], bow: number, into: LineGap = { side: bow, near: [] }): LineGap {
  into.side = bow;
  into.near.length = 0;
  if (from.x === to.x && from.y === to.y) return into;
  const most = BOW_MAX * Math.abs(bow);
  const count = readBlocks(from, to, scale, hubs, most, into.near);
  if (count === 0) return into;
  sweepBlocks(count);
  let least = Infinity;
  const weigh = (at: number) => {
    const taken = bowInGap(bow);
    // A gap too narrow for the air costs more than any that has it, by how much it lacks.
    const cost = Math.abs(taken) > most ? Infinity : gap.low <= gap.high ? Math.abs(taken - bow) : 2 * most + gap.low - gap.high;
    if (cost < least) {
      least = cost;
      into.side = at;
    }
  };
  // The gap the usual bow is in, then the one under them all and the ones just over each block.
  gapAt(count, bow);
  weigh(bow);
  for (let i = -1; i < count && least > 0; i += 1) {
    const over = i < 0 ? held[0]!.centre - SIDE_STEP : held[i]!.centre + SIDE_STEP;
    if (i >= 0 && i + 1 < count && held[i + 1]!.centre < over) continue;
    gap.low = i < 0 ? -Infinity : mostUpTo[i]!;
    gap.high = leastFrom[i + 1]!;
    weigh(over);
  }
  return into;
}

/** The bow nearest the usual one inside `through` as the blocks stand at `scale`. They shrink against the chord as the map zooms in, so none it left out is met. O(near). */
export function bowThroughGap(from: Point, to: Point, scale: number, hubs: readonly HubBlock[], bow: number, through: LineGap): number {
  if (through.near.length === 0) return bow;
  const block = held[0]!;
  gap.low = -Infinity;
  gap.high = Infinity;
  for (let i = 0; i < through.near.length; i += 1) {
    if (!heldBows(block, from, to, scale, hubs[through.near[i]!]!, Infinity, false)) continue;
    if (block.centre < through.side) gap.low = Math.max(gap.low, block.most);
    else gap.high = Math.min(gap.high, block.least);
  }
  const most = BOW_MAX * Math.abs(bow);
  return Math.max(-most, Math.min(most, bowInGap(bow)));
}

/**
 * The bow a line takes past every project's block. One project keeps `bowPastHub`; of several, the
 * line runs in the gap `gapPastHubs` chose at the least zoom (`floorShare` of `scale`). Which blocks a
 * gap lies between is the same at every zoom, so zooming never throws a line across a name.
 */
export function bowPastHubs(from: Point, to: Point, scale: number, hubs: readonly HubBlock[], bow: number, floorShare = 1): number {
  if (hubs.length === 0) return bow;
  if (hubs.length === 1) return bowPastHub(from, to, scale, hubs[0]!, bow);
  return bowThroughGap(from, to, scale, hubs, bow, gapPastHubs(from, to, scale * floorShare, hubs, bow));
}
