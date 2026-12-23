import type { Box, Point } from "../../dial/dial-shapes";

export interface TagSize { w: number; h: number }

/** What a frame drew that a tag may cover: `domain` a domain's or the project's mark or name, `dot` an element's. */
export interface TagObstacle { box: Box; kind: "domain" | "name" | "mark" | "dot" }

/** Which side of its mark a tag stands on, and how many steps further out than the nearest place. */
export interface TagSide { x: -1 | 0 | 1; y: -1 | 0 | 1; out: number }

/** From a mark's rim to its tag: past the ring, with air. */
const TAG_GAP_PX = 13;
/** Air kept round what is drawn, px. */
const AIR_PX = 3;
const OUT_STEP_PX = 22;
/** How far past its mark's middle a corner tag starts, so a corner is not a side over again. */
const CORNER_PX = 8;
/** Below and above first, where a name is rarely set; the corners last. */
const SIDES: readonly (readonly [TagSide["x"], TagSide["y"]])[] = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const CHOICES: readonly TagSide[] = [0, 1, 2].flatMap((out) => SIDES.map(([x, y]) => ({ x, y, out })));
/** What a place later in the order costs. A free place two steps out still costs less than most covered ones. */
const ORDER_COST = 30;
/** What touching each kind costs, beside its covered px²; a domain is covered only where nothing else is left. */
const TOUCH_COST: Record<TagObstacle["kind"], number> = { domain: 1e6, name: 500, mark: 500, dot: 60 };
const OUTSIDE_COST = 1e8;
const EDGE_INSET_PX = 8;
const HIDDEN_ABOVE_KEY_PX = 16;

export const boxAt = (at: Point, { w, h }: TagSize): Box => ({ minX: at.x, minY: at.y, maxX: at.x + w, maxY: at.y + h });

const covered = (a: Box, b: Box, air: number): number =>
  Math.max(0, Math.min(a.maxX, b.maxX + air) - Math.max(a.minX, b.minX - air)) * Math.max(0, Math.min(a.maxY, b.maxY + air) - Math.max(a.minY, b.minY - air));

const within = (box: Box, room: Box): boolean => box.minX >= room.minX && box.maxX <= room.maxX && box.minY >= room.minY && box.maxY <= room.maxY;
const meets = (box: Box, others: readonly Box[], air = 0): boolean => others.some((other) => covered(box, other, air) > 0);

/** Where the tag's corner stands on `side`, as an offset from the mark's centre. */
export function sideOffset({ x, y, out }: TagSide, r: number, { w, h }: TagSize): Point {
  const gap = r + TAG_GAP_PX + out * OUT_STEP_PX;
  const along = y === 0 ? gap : CORNER_PX;
  return {
    x: x === 0 ? -w / 2 : x > 0 ? along : -along - w,
    y: y === 0 ? -h / 2 : y > 0 ? gap : -gap - h,
  };
}

function costOf(box: Box, room: Box, drawn: readonly TagObstacle[], chrome: readonly Box[]): number {
  let cost = !within(box, room) || meets(box, chrome) ? OUTSIDE_COST : 0;
  for (const { box: other, kind } of drawn) {
    const area = covered(box, other, AIR_PX);
    if (area > 0) cost += TOUCH_COST[kind] + area;
  }
  return cost;
}

/**
 * The side of its mark a tag stands on: the first free one, else the one that covers the least, a
 * domain least of all. The side it `held` stays while the person reads, whatever comes to lie under
 * it, unless the room ran out there or it came over a domain that another side clears. O(drawn).
 */
export function tagSide(mark: { x: number; y: number; r: number }, size: TagSize, room: Box, drawn: readonly TagObstacle[], chrome: readonly Box[], held: TagSide | null = null): TagSide {
  const costAt = (side: TagSide): number => {
    const offset = sideOffset(side, mark.r, size);
    return costOf(boxAt({ x: mark.x + offset.x, y: mark.y + offset.y }, size), room, drawn, chrome);
  };
  const heldCost = held ? costAt(held) : Infinity;
  if (held && heldCost < TOUCH_COST.domain) return held;
  let best = CHOICES[0]!;
  let least = Infinity;
  CHOICES.forEach((side, order) => {
    const cost = costAt(side) + order * ORDER_COST;
    if (cost < least) {
      least = cost;
      best = side;
    }
  });
  return held && heldCost < OUTSIDE_COST && least >= TOUCH_COST.domain ? held : best;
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
