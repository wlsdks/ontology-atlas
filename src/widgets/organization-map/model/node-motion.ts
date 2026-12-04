import {
  computeDragTugSets,
  tugFactorForHop,
  tugFalloffForDistance,
  type DragTugSets,
} from '@/shared/lib/map-canvas/pointer/drag-tug';
import {
  isOffsetAtRest,
  REST_OFFSET,
  seedDropOffset,
  smoothVelocity,
  springForDegree,
  stepHomeOffset,
  stepLagOffset,
  type SpringOffset,
} from '@/shared/lib/map-canvas/node-spring/release-offsets';
import type { MassTokens } from '@/shared/lib/map-canvas/node-spring/mass-spring';
import type { MapPoint } from './organization-map-input';

/**
 * How nodes move under the hand. A dragged node's place is where the hand holds it and stays where
 * it is dropped; its one-hop and two-hop neighbours lag after it by an offset on top of their place
 * and spring home on the shared mass springs when it is let go. There is no force simulation:
 * places come from the layout, so only offsets settle. Each step is O(neighbours of the drag).
 */

export interface NodeMotionTokens {
  tugOneHop: number;
  tugTwoHop: number;
  tugRadius: number;
  mass: MassTokens;
  dropMax: number;
}

/** The code map's lag while a drag lasts (`DRAG_TUG_EASE_TAU`), seconds. */
const DRAG_LAG_TAU_SECONDS = 0.15;

interface NodeDrag {
  slug: string;
  start: MapPoint;
  tug: DragTugSets;
  held: boolean;
  previous: MapPoint | null;
  velocity: MapPoint;
}

export interface NodeMotion {
  /** Where each document sits; a drop writes here. */
  places: Map<string, MapPoint>;
  /** The lag and spring each moving node carries on top of its place. */
  offsets: Map<string, SpringOffset>;
  drag: NodeDrag | null;
}

export function createNodeMotion(places: Map<string, MapPoint>): NodeMotion {
  return { places, offsets: new Map(), drag: null };
}

export function beginNodeDrag(motion: NodeMotion, slug: string, neighbours: ReadonlyMap<string, ReadonlySet<string>>): void {
  const start = drawnPosition(motion, slug);
  if (!start) return;
  // A grab mid-spring takes the node where it is drawn, so nothing jumps under the hand.
  motion.places.set(slug, start);
  motion.offsets.delete(slug);
  motion.drag = { slug, start: { ...start }, tug: computeDragTugSets(neighbours, slug), held: true, previous: null, velocity: { x: 0, y: 0 } };
}

/** The held node goes where the hand puts it, 1:1, in world units; a node a re-read removed stays gone. */
export function moveDraggedNode(motion: NodeMotion, to: MapPoint): void {
  if (!motion.drag?.held || !motion.places.has(motion.drag.slug)) return;
  motion.places.set(motion.drag.slug, { x: to.x, y: to.y });
}

/**
 * After new input set `places` to the documents it holds: offsets of documents it no longer holds
 * go, and a drag of one ends, so nothing removed is put back, reported as held or fitted. O(offsets).
 */
export function forgetRemoved(motion: NodeMotion): void {
  for (const slug of motion.offsets.keys()) if (!motion.places.has(slug)) motion.offsets.delete(slug);
  if (motion.drag && !motion.places.has(motion.drag.slug)) motion.drag = null;
}

export function releaseNodeDrag(motion: NodeMotion): void {
  if (motion.drag) motion.drag.held = false;
}

/** Where a document is drawn this frame: its place plus whatever offset it still carries. */
export function drawnPosition(motion: NodeMotion, slug: string): MapPoint | null {
  const place = motion.places.get(slug);
  if (!place) return null;
  const offset = motion.offsets.get(slug);
  return offset ? { x: place.x + offset.x, y: place.y + offset.y } : place;
}

/**
 * One frame. Returns whether anything is still moving, so the loop may sleep. Reduced motion tugs
 * nothing and drops nothing: the dragged node moves alone and stops where the hand leaves it.
 */
export function stepNodeMotion(
  motion: NodeMotion,
  dt: number,
  reducedMotion: boolean,
  tokens: NodeMotionTokens,
  degreeOf: (slug: string) => number,
): boolean {
  const drag = motion.drag;
  const springFor = (slug: string) => springForDegree(degreeOf(slug), tokens.mass);
  if (reducedMotion) {
    motion.offsets.clear();
    if (drag && !drag.held) motion.drag = null;
    return false;
  }
  const stepped = new Set<string>();
  if (drag) {
    const held = motion.places.get(drag.slug);
    if (held && drag.held) {
      if (drag.previous) drag.velocity = smoothVelocity(drag.velocity, held.x - drag.previous.x, held.y - drag.previous.y, dt);
      drag.previous = { ...held };
    } else if (held && drag.previous) {
      motion.offsets.set(drag.slug, seedDropOffset(drag.velocity.x, drag.velocity.y, springFor(drag.slug), tokens.dropMax));
      drag.previous = null;
    }
    const factors = { oneHop: tokens.tugOneHop, twoHop: tokens.tugTwoHop };
    for (const [hop, ids] of [[1, drag.tug.oneHop], [2, drag.tug.twoHop]] as const) {
      for (const slug of ids) {
        const place = motion.places.get(slug);
        if (!place || !held) continue;
        stepped.add(slug);
        const falloff = tugFalloffForDistance(Math.hypot(place.x - drag.start.x, place.y - drag.start.y), tokens.tugRadius);
        const factor = tugFactorForHop(hop, factors) * falloff;
        const previous = motion.offsets.get(slug) ?? REST_OFFSET;
        const next = drag.held
          ? stepLagOffset(previous, (held.x - drag.start.x) * factor, (held.y - drag.start.y) * factor, dt, DRAG_LAG_TAU_SECONDS)
          : stepHomeOffset(previous, dt, springFor(slug));
        if (!drag.held && isOffsetAtRest(next)) motion.offsets.delete(slug);
        else motion.offsets.set(slug, next);
      }
    }
  }
  for (const [slug, offset] of motion.offsets) {
    if (stepped.has(slug)) continue;
    const next = stepHomeOffset(offset, dt, springFor(slug));
    if (isOffsetAtRest(next)) motion.offsets.delete(slug);
    else motion.offsets.set(slug, next);
  }
  if (drag && !drag.held && motion.offsets.size === 0) motion.drag = null;
  return motion.drag !== null || motion.offsets.size > 0;
}

/** Each document to the documents a line joins it to, both ways. O(links). */
export function neighbourMap(links: ReadonlyArray<{ from: string; to: string }>): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (a: string, b: string) => {
    let set = map.get(a);
    if (!set) map.set(a, (set = new Set()));
    set.add(b);
  };
  for (const link of links) {
    if (link.from === link.to) continue;
    add(link.from, link.to);
    add(link.to, link.from);
  }
  return map;
}
