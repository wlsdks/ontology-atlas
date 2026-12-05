import type { MapPoint } from './organization-map-input';

/**
 * Lines that bend clear of marks and words. Each line is one quadratic curve from its source's
 * centre to its target's; its control point is `along` of the way from source to target, pushed
 * sideways by `bend` times the line's length (`bend` 0 is straight). Routing tries the candidates
 * in `CANDIDATES` order, the straightest first, and keeps the first whose path keeps `clear` from
 * every mark but its own two ends' and from every title box (its own ends' titles included); with
 * none clear, the one that comes near the fewest times. Two or more lines between the same pair
 * are routed together and part by `PART` each.
 *
 * Routing runs when positions change (a read, a drop), never as part of drawing a frame: the
 * painter keeps each line's `bend` and `along` and recomputes the control point from where its
 * ends are drawn, so a dragged node's lines follow it with the shape they had. The map routes in
 * slices (`createLineRouter`), a few milliseconds of each frame until done, so a large folder's
 * routing never holds a frame.
 *
 * Cost, for L lines, K candidates (`CANDIDATES.length`), S samples and o obstacles in the cells a
 * sample segment covers: O(L · K · S · o) at worst, O(L · S · o) when the straight line is clear.
 * Obstacles sit in a grid of `CELL` world units, built once per routing, O(obstacles).
 */

export interface LineRoute {
  /** The control point's share of the way from source to target. */
  along: number;
  /** How far the control point stands to the left of the source-to-target direction, as a share of the length. */
  bend: number;
  /** Whether every candidate came near something and this is the least bad. */
  blocked: boolean;
}

export interface RouteMark {
  owner: string;
  x: number;
  y: number;
  /** How far the mark reaches from its centre. */
  reach: number;
}

export interface RouteBox {
  owner: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface RouteLink {
  from: string;
  to: string;
}

/** How many straight pieces a curve is checked in. */
export const ROUTE_SAMPLES = 24;
/** How far apart two lines between the same pair stand, as a share of their length. */
const PART = 0.14;
const CELL = 64;
const STRAIGHT: Readonly<LineRoute> = { along: 0.5, bend: 0, blocked: false };

/** The candidates, straightest first: a bend each side, growing, at the middle and then a third in from either end. */
const CANDIDATES: ReadonlyArray<{ along: number; bend: number }> = (() => {
  const sizes = [0.12, 0.22, 0.34, 0.48, 0.65, 0.85, 1.1];
  const bends = [0, ...sizes.flatMap((size) => [size, -size])];
  const alongs = [0.5, 0.33, 0.67, 0.15, 0.85];
  const all: Array<{ along: number; bend: number }> = [];
  for (const bend of bends) for (const along of alongs) if (bend !== 0 || along === 0.5) all.push({ along, bend });
  return all.sort((a, b) => Math.abs(a.bend) + Math.abs(a.along - 0.5) * 0.6 - (Math.abs(b.bend) + Math.abs(b.along - 0.5) * 0.6));
})();

/** The control point of a line from `from` to `to` routed as `route`, written into `out`. */
export function controlOf(from: MapPoint, to: MapPoint, route: Readonly<LineRoute>, out: MapPoint): MapPoint {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  out.x = from.x + dx * route.along - dy * route.bend;
  out.y = from.y + dy * route.along + dx * route.bend;
  return out;
}

/** The point at `t` (0 at `from`, 1 at `to`) on the quadratic curve through control `c`, written into `out`. */
export function curvePoint(from: MapPoint, c: MapPoint, to: MapPoint, t: number, out: MapPoint): MapPoint {
  const u = 1 - t;
  out.x = u * u * from.x + 2 * u * t * c.x + t * t * to.x;
  out.y = u * u * from.y + 2 * u * t * c.y + t * t * to.y;
  return out;
}

class ObstacleGrid {
  private readonly cells = new Map<number, number[]>();
  readonly marks: readonly RouteMark[];
  readonly boxes: readonly RouteBox[];
  private readonly stamps: Uint32Array;
  private stamp = 0;

  constructor(marks: readonly RouteMark[], boxes: readonly RouteBox[], clear: number) {
    this.marks = marks;
    this.boxes = boxes;
    this.stamps = new Uint32Array(marks.length + boxes.length);
    marks.forEach((mark, index) => this.add(index, mark.x - mark.reach - clear, mark.y - mark.reach - clear, mark.x + mark.reach + clear, mark.y + mark.reach + clear));
    boxes.forEach((box, index) => this.add(marks.length + index, box.left - clear, box.top - clear, box.right + clear, box.bottom + clear));
  }

  private add(id: number, left: number, top: number, right: number, bottom: number): void {
    for (let x = Math.floor(left / CELL); x <= Math.floor(right / CELL); x += 1) {
      for (let y = Math.floor(top / CELL); y <= Math.floor(bottom / CELL); y += 1) {
        const key = cellKey(x, y);
        const cell = this.cells.get(key);
        if (cell) cell.push(id);
        else this.cells.set(key, [id]);
      }
    }
  }

  /** Calls `visit` once for each obstacle in the cells the box covers. */
  each(left: number, top: number, right: number, bottom: number, visit: (id: number) => boolean): boolean {
    this.stamp += 1;
    if (this.stamp === 0xffffffff) {
      this.stamps.fill(0);
      this.stamp = 1;
    }
    for (let x = Math.floor(left / CELL); x <= Math.floor(right / CELL); x += 1) {
      for (let y = Math.floor(top / CELL); y <= Math.floor(bottom / CELL); y += 1) {
        const cell = this.cells.get(cellKey(x, y));
        if (!cell) continue;
        for (const id of cell) {
          if (this.stamps[id] === this.stamp) continue;
          this.stamps[id] = this.stamp;
          if (visit(id)) return true;
        }
      }
    }
    return false;
  }
}

const cellKey = (x: number, y: number) => (x + 32768) * 65536 + (y + 32768);

/** The distance from `(px, py)` to the segment `a`–`b`. */
export function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** Whether the segment `a`–`b` meets the box (Liang–Barsky clipping). */
export function segmentMeetsBox(ax: number, ay: number, bx: number, by: number, left: number, top: number, right: number, bottom: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const edges = [
    [-dx, ax - left],
    [dx, right - ax],
    [-dy, ay - top],
    [dy, bottom - ay],
  ] as const;
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  return true;
}

/**
 * How many of a curve's sample segments come within `clear` of an obstacle that is not one of
 * its ends' marks. `ends` are the slugs whose marks the line may enter.
 */
function nearCount(grid: ObstacleGrid, from: MapPoint, c: MapPoint, to: MapPoint, ends: readonly [string, string], clear: number, stopAt: number): number {
  let count = 0;
  let ax = from.x;
  let ay = from.y;
  const at = { x: 0, y: 0 };
  for (let index = 1; index <= ROUTE_SAMPLES; index += 1) {
    curvePoint(from, c, to, index / ROUTE_SAMPLES, at);
    const bx = at.x;
    const by = at.y;
    const hit = grid.each(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), (id) => {
      if (id < grid.marks.length) {
        const mark = grid.marks[id];
        if (mark.owner === ends[0] || mark.owner === ends[1]) return false;
        return segmentDistance(mark.x, mark.y, ax, ay, bx, by) < mark.reach + clear;
      }
      const box = grid.boxes[id - grid.marks.length];
      return segmentMeetsBox(ax, ay, bx, by, box.left - clear, box.top - clear, box.right + clear, box.bottom + clear);
    });
    if (hit) {
      count += 1;
      if (count >= stopAt) return count;
    }
    ax = bx;
    ay = by;
  }
  return count;
}

/** Routes the links a group at a time, so a frame can route as many as its budget allows. */
export interface LineRouter {
  /** Every link's route so far, by the links' order; a link not yet routed keeps the route it was given. */
  readonly routes: LineRoute[];
  /** Routes groups until `more()` says stop or none is left; `true` once every link is routed. */
  step(more: () => boolean): boolean;
}

/**
 * A router for every link, in the links' order: positions by slug, the marks and title boxes to
 * keep `clear` of. Until a link is routed it keeps its route in `start` (straight without one). A
 * link whose end has no position is straight.
 */
export function createLineRouter(
  links: readonly RouteLink[],
  positionOf: (slug: string) => MapPoint | null | undefined,
  marks: readonly RouteMark[],
  boxes: readonly RouteBox[],
  clear: number,
  start?: readonly LineRoute[],
): LineRouter {
  const grid = new ObstacleGrid(marks, boxes, clear);
  const routes: LineRoute[] = links.map((_, index) => start?.[index] ?? STRAIGHT);
  // Lines between the same pair, whichever way each runs, are routed together.
  const pairs = new Map<string, number[]>();
  links.forEach((link, index) => {
    const key = link.from < link.to ? `${link.from}\n${link.to}` : `${link.to}\n${link.from}`;
    const group = pairs.get(key);
    if (group) group.push(index);
    else pairs.set(key, [index]);
  });
  const groups = [...pairs.values()];
  let next = 0;
  const control = { x: 0, y: 0 };
  const routeGroup = (group: number[]) => {
    const first = links[group[0]];
    const low = first.from < first.to ? first.from : first.to;
    const high = low === first.from ? first.to : first.from;
    const a = positionOf(low);
    const b = positionOf(high);
    if (!a || !b) {
      for (const index of group) routes[index] = STRAIGHT;
      return;
    }
    const ends: [string, string] = [low, high];
    let best: { along: number; bend: number; near: number } | null = null;
    for (const candidate of CANDIDATES) {
      let near = 0;
      for (let member = 0; member < group.length; member += 1) {
        const bend = candidate.bend + (member - (group.length - 1) / 2) * PART;
        controlOf(a, b, { along: candidate.along, bend, blocked: false }, control);
        near += nearCount(grid, a, control, b, ends, clear, best ? best.near - near : Infinity);
        if (best && near >= best.near) break;
      }
      if (!best || near < best.near) best = { along: candidate.along, bend: candidate.bend, near };
      if (near === 0) break;
    }
    if (!best) return;
    const chosen = best;
    group.forEach((index, member) => {
      const bend = chosen.bend + (member - (group.length - 1) / 2) * PART;
      const forward = links[index].from === low;
      // A line that runs high to low sees the same curve from its other end.
      routes[index] = { along: forward ? chosen.along : 1 - chosen.along, bend: forward ? bend : -bend, blocked: chosen.near > 0 };
    });
  };
  return {
    routes,
    step(more) {
      while (next < groups.length) {
        routeGroup(groups[next]);
        next += 1;
        if (!more()) break;
      }
      return next >= groups.length;
    },
  };
}

/** A route for every link at once (`createLineRouter` run to the end). */
export function routeLines(
  links: readonly RouteLink[],
  positionOf: (slug: string) => MapPoint | null | undefined,
  marks: readonly RouteMark[],
  boxes: readonly RouteBox[],
  clear: number,
): LineRoute[] {
  const router = createLineRouter(links, positionOf, marks, boxes, clear);
  router.step(() => true);
  return router.routes;
}
