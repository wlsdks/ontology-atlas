import type { Box, Point } from "../../../../dial/dial-shapes";
import { arcCrossesBox, LINE_SAMPLES, segmentCrossesBox } from "../../../../flat-graph/names/lit-lines";
import type { ArcPath } from "../../../../flat-graph/marks";
import { inside, overlaps, touches, under, type LensDisc } from "../rank-tag";
import { HEAD_KEPT_HALF_PX, HEAD_KEPT_LONG_PX, LIT_DISC_CLEAR_PX, NUMBERS_APART_PX } from "./line-values";

export interface SceneName {
  id: string;
  box: Box;
  /** The name of a concept a line stands on. */
  isLit: boolean;
  /** A title, which gives no other name its place. */
  isTitle?: boolean;
}

/** What the lines stand among. "Lit" is being an end of a line: a hover changes a mark's ink, never this. */
export interface LineScene {
  free: Box;
  obstacles: readonly Box[] | undefined;
  names: readonly SceneName[];
  litDiscs: readonly LensDisc[];
  /** Every drawn mark; read only while something looks for a place. */
  discs: () => readonly LensDisc[];
  /** The domains among them, whose discs a line reads as leading to. */
  domainIds: () => ReadonlySet<string>;
  /** Whether `hits` finds a disc at rest other than `own`: a project's, a domain's or a capability's, never an element's dot. O(discs). */
  meetsDisc: (own: string, hits: (disc: LensDisc) => boolean) => boolean;
  /** Half a number's side. */
  half: number;
}

/** The box round a line's arrowhead at its largest, wherever pointing at its disc moves it. */
export function headBox(tip: Point, from: Point): Box {
  const length = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const [ux, uy] = [(tip.x - from.x) / length, (tip.y - from.y) / length];
  const back = { x: tip.x - ux * HEAD_KEPT_LONG_PX, y: tip.y - uy * HEAD_KEPT_LONG_PX };
  const [wide, tall] = [Math.abs(uy) * HEAD_KEPT_HALF_PX, Math.abs(ux) * HEAD_KEPT_HALF_PX];
  return {
    minX: Math.min(tip.x, back.x - wide), maxX: Math.max(tip.x, back.x + wide),
    minY: Math.min(tip.y, back.y - tall), maxY: Math.max(tip.y, back.y + tall),
  };
}

export const headOf = ({ b, c }: ArcPath): Box => headBox(b, c);

export function boxAt({ x, y }: Point, half: number): Box {
  return { minX: x - half, maxX: x + half, minY: y - half, maxY: y + half };
}

export function grown(box: Box, by: number): Box {
  return { minX: box.minX - by, maxX: box.maxX + by, minY: box.minY - by, maxY: box.maxY + by };
}

export function pointOn({ a, c, b }: ArcPath, t: number): Point {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}

export function pointsOn(path: ArcPath, pieces = LINE_SAMPLES): Point[] {
  return Array.from({ length: pieces + 1 }, (_, k) => pointOn(path, k / pieces));
}

/** The distance from `p` to the segment from `a` to `b`. O(1). */
export function gapToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const square = dx * dx + dy * dy;
  const t = square === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / square));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/** The distance from `p` to the curve: beyond `within` it may be read from the curve's hull. O(LINE_SAMPLES). */
export function gapToCurve(path: ArcPath, p: Point, within = Infinity): number {
  const { a, c, b } = path;
  const off = Math.max(Math.min(a.x, c.x, b.x) - p.x, p.x - Math.max(a.x, c.x, b.x), Math.min(a.y, c.y, b.y) - p.y, p.y - Math.max(a.y, c.y, b.y));
  if (off > within) return off;
  let gap = Infinity;
  let from = a;
  for (let k = 1; k <= LINE_SAMPLES; k += 1) {
    const to = pointOn(path, k / LINE_SAMPLES);
    gap = Math.min(gap, gapToSegment(p, from, to));
    from = to;
  }
  return gap;
}

const turn = (a: Point, b: Point, c: Point): number => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const segmentsCross = (a: Point, b: Point, c: Point, d: Point): boolean => turn(a, b, c) !== turn(a, b, d) && turn(c, d, a) !== turn(c, d, b);

export const curvesCross = (one: ArcPath, other: ArcPath): boolean => crossingsOf(one, other, 1).length > 0;

/** Where two curves cross, up to `most` points. O(LINE_SAMPLES²). */
export function crossingsOf(one: ArcPath, other: ArcPath, most = Infinity): Point[] {
  if (!overlaps(hullOf(one), hullOf(other))) return [];
  const p = pointsOn(one);
  const q = pointsOn(other);
  const found: Point[] = [];
  for (let i = 1; i < p.length; i += 1) for (let j = 1; j < q.length; j += 1) {
    const [a, b, c, d] = [p[i - 1]!, p[i]!, q[j - 1]!, q[j]!];
    if (!segmentsCross(a, b, c, d)) continue;
    const [abX, abY, cdX, cdY] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y];
    const t = ((c.x - a.x) * cdY - (c.y - a.y) * cdX) / (abX * cdY - abY * cdX || 1);
    found.push({ x: a.x + abX * t, y: a.y + abY * t });
    if (found.length >= most) return found;
  }
  return found;
}

const hullOf = ({ a, b, c }: ArcPath): Box =>
  ({ minX: Math.min(a.x, b.x, c.x), maxX: Math.max(a.x, b.x, c.x), minY: Math.min(a.y, b.y, c.y), maxY: Math.max(a.y, b.y, c.y) });

/** What a number may give up to find a place; it never gives up the free map, an arrowhead, a lit name or disc, or another number. */
export interface Concession {
  overLine: boolean;
  /** Over a dim name, and over a dim disc unless it keeps `clearPx` of every disc. */
  overDim: boolean;
  /** The air kept from every disc and dot but its own; none given lets it touch one with `overDim`. */
  clearPx?: number;
}

/** What is already placed that a number or a stub keeps off. */
export interface Placed {
  numbers: readonly Box[];
  heads: readonly Box[];
  /** The other lines. */
  lines: readonly ArcPath[];
}

/**
 * Whether a number may stand at `box` with `concession`. One that leaves the disc `own` for a folder never touches
 * another disc, or its line would read as leading there. O(names + numbers + lines + discs).
 */
export function numberFits(box: Box, scene: LineScene, { numbers, heads, lines }: Placed, { overLine, overDim, clearPx }: Concession, own: string | null = null): boolean {
  if (!inside(box, scene.free) || under(box, scene.obstacles)) return false;
  const kept = grown(box, NUMBERS_APART_PX);
  if (numbers.some((other) => overlaps(kept, other)) || heads.some((head) => overlaps(kept, head))) return false;
  if (scene.names.some((name) => (name.isLit || !overDim) && overlaps(box, name.box))) return false;
  if (scene.litDiscs.some((disc) => touches(kept, disc))) return false;
  if (!overLine && lines.some((path) => arcCrossesBox(path, box))) return false;
  if (own !== null && scene.meetsDisc(own, (disc) => touches(box, disc))) return false;
  if (overDim && clearPx === undefined) return true;
  const clear = grown(box, clearPx ?? 0);
  return !scene.discs().some((disc) => disc.id !== own && touches(clear, disc));
}

/** Whether the straight piece from `a` to `b` may run there. */
export function dashFits(a: Point, b: Point, own: string, scene: LineScene, { heads, lines }: Placed, { overLine, overDim, clearPx }: Concession): boolean {
  if (scene.names.some((name) => (name.isLit || !overDim) && segmentCrossesBox(a.x, a.y, b.x, b.y, name.box))) return false;
  if (scene.litDiscs.some((disc) => disc.id !== own && gapToSegment(disc, a, b) < disc.r + LIT_DISC_CLEAR_PX)) return false;
  if (heads.some((head) => segmentCrossesBox(a.x, a.y, b.x, b.y, head))) return false;
  if (!overLine && lines.some((path) => pointsOn(path).some((p, k, all) => k > 0 && segmentsCross(all[k - 1]!, p, a, b)))) return false;
  if (scene.meetsDisc(own, (disc) => gapToSegment(disc, a, b) < disc.r)) return false;
  if (overDim && clearPx === undefined) return true;
  return !scene.discs().some((disc) => disc.id !== own && gapToSegment(disc, a, b) < disc.r + (clearPx ?? 0));
}
