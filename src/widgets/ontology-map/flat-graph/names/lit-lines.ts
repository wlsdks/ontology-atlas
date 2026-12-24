import { Occupancy } from "./zoom-step";
import type { Box } from "../../dial/dial-shapes";
import type { GraphLine } from "../attention";
import { bowPastHubs, type HubBlock } from "../line-bow";
import { arcPathInto, emptyArcPath, litLineTrimsInto, type ArcPath } from "../marks";
import type { FlatGraphLayout, FlatGraphPaintTokens } from "../flat-graph-shapes";
import type { PlacedName } from "./placed-name";

/** Segments per lit line: the frame's bow strays under a pixel from a twelve-chord polyline at any lit length on screen. */
export const LINE_SAMPLES = 12;

const linePath = emptyArcPath();
const lineTrims = new Float64Array(2);

/** The focus's lines as world polylines of the curves the frame draws at `scale`, trimmed alike. */
export function linePolylines(
  lines: readonly GraphLine[], layout: FlatGraphLayout, tokens: FlatGraphPaintTokens, scale: number, discRadius: (id: string) => number, hubs: readonly HubBlock[], floorShare = 1,
): Float64Array[] {
  const out: Float64Array[] = [];
  for (const line of lines) {
    const from = layout.positions.get(line.from) ?? layout.itemAt.get(line.from);
    const to = layout.positions.get(line.to) ?? layout.itemAt.get(line.to);
    if (!from || !to) continue;
    litLineTrimsInto(lineTrims, line.kind, discRadius(line.from), discRadius(line.to), tokens);
    const betweenDomains = layout.clusterByDomain.has(line.from) && layout.clusterByDomain.has(line.to);
    if (!arcPathInto(linePath, from, to, betweenDomains ? bowPastHubs(from, to, scale, hubs, tokens.lineBow, floorShare) : tokens.lineBow, lineTrims[0]! / scale, lineTrims[1]! / scale)) continue;
    const { a, c, b } = linePath;
    const pts = new Float64Array((LINE_SAMPLES + 1) * 2);
    for (let k = 0; k <= LINE_SAMPLES; k += 1) {
      const t = k / LINE_SAMPLES;
      const u = 1 - t;
      pts[k * 2] = u * u * a.x + 2 * u * t * c.x + t * t * b.x;
      pts[k * 2 + 1] = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
    }
    out.push(pts);
  }
  return out;
}

/** A leader's hairline in screen pixels about its mark's centre: from the mark's rim to one pad short of the text. */
export function leaderSegment(n: PlacedName, markRadius: number, padPx: number): { x0: number; y0: number; x1: number; y1: number } {
  const reach = Math.hypot(n.dx, n.dy);
  return { x0: (n.dx / reach) * markRadius, y0: (n.dy / reach) * markRadius, x1: n.dx - Math.sign(n.dx) * padPx, y1: n.dy };
}

/** Whether the segment from (x0, y0) to (x1, y1) enters `b`, by the share of it inside each pair of edges. O(1), allocates nothing. */
export function segmentCrossesBox(x0: number, y0: number, x1: number, y1: number, b: Box): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let enter = 0;
  let leave = 1;
  if (dx !== 0) {
    const low = (b.minX - x0) / dx;
    const high = (b.maxX - x0) / dx;
    enter = Math.max(enter, Math.min(low, high));
    leave = Math.min(leave, Math.max(low, high));
  } else if (x0 < b.minX || x0 > b.maxX) return false;
  if (dy !== 0) {
    const low = (b.minY - y0) / dy;
    const high = (b.maxY - y0) / dy;
    enter = Math.max(enter, Math.min(low, high));
    leave = Math.min(leave, Math.max(low, high));
  } else if (y0 < b.minY || y0 > b.maxY) return false;
  return enter <= leave;
}

/** Whether the quadratic `path` runs through `b`: O(1) where its hull stands clear, else O(LINE_SAMPLES). */
export function arcCrossesBox({ a, c, b: end }: ArcPath, b: Box): boolean {
  if (Math.max(a.x, c.x, end.x) < b.minX || Math.min(a.x, c.x, end.x) > b.maxX || Math.max(a.y, c.y, end.y) < b.minY || Math.min(a.y, c.y, end.y) > b.maxY) return false;
  let x0 = a.x;
  let y0 = a.y;
  for (let k = 1; k <= LINE_SAMPLES; k += 1) {
    const t = k / LINE_SAMPLES;
    const u = 1 - t;
    const x1 = u * u * a.x + 2 * u * t * c.x + t * t * end.x;
    const y1 = u * u * a.y + 2 * u * t * c.y + t * t * end.y;
    if (segmentCrossesBox(x0, y0, x1, y1, b)) return true;
    x0 = x1;
    y0 = y1;
  }
  return false;
}

/** Whether any lit line runs through `b`: O(lines × LINE_SAMPLES). */
export function linesCross(polylines: readonly Float64Array[], b: Box): boolean {
  for (const pts of polylines) {
    for (let k = 0; k < LINE_SAMPLES; k += 1) {
      if (segmentCrossesBox(pts[k * 2]!, pts[k * 2 + 1]!, pts[k * 2 + 2]!, pts[k * 2 + 3]!, b)) return true;
    }
  }
  return false;
}

/** Air round a filed segment, as a share of a cell, so one that only touches a box is still asked about it. */
const SEGMENT_AIR = 1e-6;

/** `linesCross` for many boxes asked of the same lines, which are filed once by where each piece runs. O(pieces), then O(pieces near a box). */
export function lineCrossings(polylines: readonly Float64Array[], cell: number): (b: Box) => boolean {
  const pieces = new Occupancy<Box & { x0: number; y0: number; x1: number; y1: number }>(cell);
  const air = cell * SEGMENT_AIR;
  for (const pts of polylines) for (let k = 0; k < LINE_SAMPLES; k += 1) {
    const [x0, y0, x1, y1] = [pts[k * 2]!, pts[k * 2 + 1]!, pts[k * 2 + 2]!, pts[k * 2 + 3]!];
    pieces.add({ x0, y0, x1, y1, minX: Math.min(x0, x1) - air, maxX: Math.max(x0, x1) + air, minY: Math.min(y0, y1) - air, maxY: Math.max(y0, y1) + air });
  }
  return (b) => pieces.some(b, (o) => segmentCrossesBox(o.x0, o.y0, o.x1, o.y1, b));
}
