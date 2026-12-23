import type { Box, Point } from "../../dial/dial-shapes";

export interface TagSize { w: number; h: number }

/** From a mark's rim to its tag: past the ring, with air. */
const TAG_GAP_PX = 13;
/** Air kept round a name, px. */
const NAME_AIR_PX = 3;
/** What a step down the order of places costs, in px² of covered name: a small overlap is not worth a stranger place. */
const ORDER_COST = 30;
const OUTSIDE_COST = 1e5;
/** Beside a neighbour's name rather than away from its own mark: further up or down it would seem to speak for the next one. */
const ASIDE_PX = 26;
const FURTHER_PX = 22;
const EDGE_INSET_PX = 8;
const HIDDEN_ABOVE_KEY_PX = 16;

export const boxAt = (at: Point, { w, h }: TagSize): Box => ({ minX: at.x, minY: at.y, maxX: at.x + w, maxY: at.y + h });

const covered = (a: Box, b: Box, air: number): number =>
  Math.max(0, Math.min(a.maxX, b.maxX + air) - Math.max(a.minX, b.minX - air)) * Math.max(0, Math.min(a.maxY, b.maxY + air) - Math.max(a.minY, b.minY - air));

const within = (box: Box, room: Box): boolean => box.minX >= room.minX && box.maxX <= room.maxX && box.minY >= room.minY && box.maxY <= room.maxY;
const meets = (box: Box, others: readonly Box[], air = 0): boolean => others.some((other) => covered(box, other, air) > 0);

/** The offsets from a mark's centre its tag may stand at, the ones read most easily first. */
function spots(r: number, { w, h }: TagSize): Point[] {
  const gap = r + TAG_GAP_PX;
  return [
    { x: -w / 2, y: -gap - h },
    { x: -w / 2, y: gap },
    { x: -w - 8, y: -gap - h + 4 },
    { x: 8, y: -gap - h + 4 },
    { x: -w - 8, y: gap - 4 },
    { x: 8, y: gap - 4 },
    { x: ASIDE_PX, y: -gap - h + 4 },
    { x: ASIDE_PX, y: gap - 4 },
    { x: -w - ASIDE_PX, y: -gap - h + 4 },
    { x: -w - ASIDE_PX, y: gap - 4 },
    { x: -w / 2, y: -gap - h - FURTHER_PX },
    { x: -w / 2, y: gap + FURTHER_PX },
  ];
}

/**
 * Where a tag stands beside its mark, as an offset from the mark's centre: the place that covers the
 * least of the names drawn round it, inside the free map and off the chrome over it. O(names).
 */
export function tagOffset(mark: { x: number; y: number; r: number }, size: TagSize, room: Box, names: readonly Box[], chrome: readonly Box[]): Point {
  let best: Point | null = null;
  let least = Infinity;
  spots(mark.r, size).forEach((offset, order) => {
    const box = boxAt({ x: mark.x + offset.x, y: mark.y + offset.y }, size);
    let cost = order * ORDER_COST;
    if (!within(box, room) || meets(box, chrome)) cost += OUTSIDE_COST;
    for (const name of names) cost += covered(box, name, NAME_AIR_PX);
    if (cost < least) {
      least = cost;
      best = offset;
    }
  });
  return best!;
}

/** Whether a tag still stands where a person can read it. */
export function tagFits(at: Point, size: TagSize, room: Box, chrome: readonly Box[]): boolean {
  const box = boxAt(at, size);
  return within(box, room) && !meets(box, chrome);
}

/**
 * Where the tag of a concept out of view stands: at the edge of the free map, where the straight line
 * from its middle to the concept leaves it, slid along that edge off any chrome. `angle` points from
 * the tag to the concept, radians.
 */
export function edgePlace(concept: Point, size: TagSize, room: Box, chrome: readonly Box[]): Point & { angle: number } {
  const middle = { x: (room.minX + room.maxX) / 2, y: (room.minY + room.maxY) / 2 };
  const reachX = Math.max(0, (room.maxX - room.minX - size.w) / 2 - EDGE_INSET_PX);
  const reachY = Math.max(0, (room.maxY - room.minY - size.h) / 2 - EDGE_INSET_PX);
  const dx = concept.x - middle.x;
  const dy = concept.y - middle.y;
  const share = Math.min(dx === 0 ? Infinity : reachX / Math.abs(dx), dy === 0 ? Infinity : reachY / Math.abs(dy));
  const onSide = dx !== 0 && reachX / Math.abs(dx) <= (dy === 0 ? Infinity : reachY / Math.abs(dy));
  const centre = { x: middle.x + dx * share, y: middle.y + dy * share };
  const place = (slide: number): Point => ({
    x: Math.min(middle.x + reachX, Math.max(middle.x - reachX, centre.x + (onSide ? 0 : slide))) - size.w / 2,
    y: Math.min(middle.y + reachY, Math.max(middle.y - reachY, centre.y + (onSide ? slide : 0))) - size.h / 2,
  });
  const step = size.h / 2;
  const furthest = 2 * Math.max(reachX, reachY);
  let at = place(0);
  for (let slide = step; meets(boxAt(at, size), chrome, EDGE_INSET_PX) && slide <= furthest; slide += step) {
    at = [place(slide), place(-slide)].find((candidate) => !meets(boxAt(candidate, size), chrome, EDGE_INSET_PX)) ?? at;
  }
  return { ...at, angle: Math.atan2(concept.y - (at.y + size.h / 2), concept.x - (at.x + size.w / 2)) };
}

/** Where the tag of a concept the map does not draw stands: low in the middle, above whatever chrome is there. */
export function hiddenPlace(size: TagSize, room: Box, chrome: readonly Box[]): Point {
  const x = (room.minX + room.maxX - size.w) / 2;
  let y = room.maxY - HIDDEN_ABOVE_KEY_PX - size.h;
  for (const box of [...chrome].sort((a, b) => b.minY - a.minY)) {
    if (meets(boxAt({ x, y }, size), [box], HIDDEN_ABOVE_KEY_PX)) y = box.minY - HIDDEN_ABOVE_KEY_PX - size.h;
  }
  return { x, y: Math.max(room.minY, y) };
}
