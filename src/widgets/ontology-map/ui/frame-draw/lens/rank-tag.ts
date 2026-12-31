import type { Box } from "../../../dial/dial-shapes";
import { segmentCrossesBox } from "../../../flat-graph/names/lit-lines";

/** A rank tag's side against the name size: the figure with a pad of ground on each side. */
export const RANK_TAG_PER_NAME_PX = 1.3;

/** A drawn concept mark: its centre and radius on screen, a ring around it included. */
export interface LensDisc {
  id: string;
  x: number;
  y: number;
  r: number;
}

/** Every name, mark and dot a frame drew, which a tag must not touch. */
export interface Occupied {
  labels: readonly (Box & { nodeId: string })[];
  discs: readonly LensDisc[];
}

export interface TagSpot {
  x: number;
  y: number;
}

/** Half a rank tag's side for names of `namePx`. */
export function rankTagHalf(namePx: number): number {
  return (namePx * RANK_TAG_PER_NAME_PX) / 2;
}

/**
 * Where a rank tag may stand round its mark, relative to the mark's centre, in the order it tries
 * them: opposite the side the name leans on, then the two sides across from it (upper or left
 * first), then the two corners away from the name. Never on the name's own side. `lean` is the
 * name's centre against the mark; null (no name drawn) puts the tag before the mark, as a list
 * reads. `reach` is from the mark's centre to the tag's. O(1).
 */
export function rankTagSpots(lean: TagSpot | null, reach: number): readonly TagSpot[] {
  const cx = lean?.x ?? 1;
  const cy = lean?.y ?? 0;
  const across = Math.abs(cx) >= Math.abs(cy);
  const away = -Math.sign((across ? cx : cy) || 1) * reach;
  return across
    ? [{ x: away, y: 0 }, { x: 0, y: -reach }, { x: 0, y: reach }, { x: away, y: -reach }, { x: away, y: reach }]
    : [{ x: 0, y: away }, { x: -reach, y: 0 }, { x: reach, y: 0 }, { x: -reach, y: away }, { x: reach, y: away }];
}

/** The tag of half side `half` standing at `spot` from a mark at (`x`, `y`). */
export function rankTagBox(spot: TagSpot, half: number, x = 0, y = 0): Box {
  return { minX: x + spot.x - half, maxX: x + spot.x + half, minY: y + spot.y - half, maxY: y + spot.y + half };
}

/** A number of the walk stands above its concept, else left, below or right, in that order. */
export function visitTagSpots(reach: number): readonly TagSpot[] {
  return [{ x: 0, y: -reach }, { x: -reach, y: 0 }, { x: 0, y: reach }, { x: reach, y: 0 }];
}

export function overlaps(a: Box, b: Box): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

export function under(box: Box, obstacles: readonly Box[] | undefined): boolean {
  if (!obstacles) return false;
  for (const o of obstacles) if (box.minX < o.maxX && box.maxX > o.minX && box.minY < o.maxY && box.maxY > o.minY) return true;
  return false;
}

export function inside(box: Box, free: Box): boolean {
  return box.minX >= free.minX && box.maxX <= free.maxX && box.minY >= free.minY && box.maxY <= free.maxY;
}

/**
 * Whether a tag at `box` would touch another concept's mark or dot, or another concept's name would
 * touch it or cross the line from it to the centre of its own `mark`. O(names + marks).
 */
function crowds(box: Box, mark: LensDisc, occupied: Occupied | undefined): boolean {
  if (!occupied) return false;
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  for (const l of occupied.labels) if (l.nodeId !== mark.id && (overlaps(box, l) || segmentCrossesBox(mark.x, mark.y, cx, cy, l))) return true;
  for (const d of occupied.discs) if (d.id !== mark.id && touches(box, d)) return true;
  return false;
}

export function touches(box: Box, d: LensDisc): boolean {
  const nx = Math.min(box.maxX, Math.max(box.minX, d.x));
  const ny = Math.min(box.maxY, Math.max(box.minY, d.y));
  return Math.hypot(d.x - nx, d.y - ny) < d.r;
}

/** Steps a tag may take out from its mark before it stands where the last step put it. */
const MAX_TAG_STEPS = 8;

/**
 * A tag on its own mark, stepped out a tag's side at a time toward `away` (the side away from its
 * name) while it covers another tag, `gap` apart from it. O(steps × tags).
 */
export function onMark(disc: LensDisc, away: TagSpot, half: number, tags: readonly Box[], gap = 1): Box {
  const length = Math.hypot(away.x, away.y) || 1;
  const step = 2 * half + gap;
  let box = rankTagBox({ x: 0, y: 0 }, half, disc.x, disc.y);
  for (let k = 1; k <= MAX_TAG_STEPS && tags.some((t) => overlaps(box, t)); k += 1) {
    box = rankTagBox({ x: (away.x / length) * step * k, y: (away.y / length) * step * k }, half, disc.x, disc.y);
  }
  return box;
}

/**
 * Where a numbered tag stands for its mark: the first of `spots` clear of every name, tag, mark and
 * dot, with no other name between it and its own mark. With none it stands on its own mark, stepping
 * out toward the first spot while it would cover another tag: a number the list shows is never
 * dropped. Null only for a mark off the free map or under chrome. O(spots × (names + marks + tags)).
 */
export function standTag({ disc, spots, half, name, tags, free, obstacles, occupied }: {
  disc: LensDisc;
  spots: readonly TagSpot[];
  half: number;
  /** The mark's own name, which the tag must not cover either. */
  name: Box | null;
  tags: readonly Box[];
  free: Box;
  obstacles?: readonly Box[];
  occupied?: Occupied;
}): Box | null {
  const centre = rankTagBox({ x: 0, y: 0 }, 0, disc.x, disc.y);
  if (!inside(centre, free) || under(centre, obstacles)) return null;
  for (const spot of spots) {
    const box = rankTagBox(spot, half, disc.x, disc.y);
    if (inside(box, free) && !under(box, obstacles) && !(name && overlaps(box, name)) && !tags.some((tag) => overlaps(box, tag)) && !crowds(box, disc, occupied)) return box;
  }
  return onMark(disc, spots[0]!, half, tags);
}
