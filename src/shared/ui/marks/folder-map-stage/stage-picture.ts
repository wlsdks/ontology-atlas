import type { MapSummaryKind, MapSummaryPicture } from '@/shared/lib/vault-folder/map-summary/map-summary';

import { boundaryDistance, READING_EDGE_GAP, type ReadingNode } from '../ontology-reading/reading-constellation';

/**
 * The stage's picture in pixels: a folder's map summary scaled into the stage, every relation cut
 * from outline to outline, and the path the ambient light walks. O(nodes + edges).
 */

/** Silhouettes in px, half extents: the map's four kind shapes at the door's size. */
export const STAGE_NODE_HALF: Record<MapSummaryKind, { halfWidth: number; halfHeight: number }> = {
  project: { halfWidth: 15, halfHeight: 15 },
  domain: { halfWidth: 15, halfHeight: 9 },
  capability: { halfWidth: 5.5, halfHeight: 5.5 },
  element: { halfWidth: 4.5, halfHeight: 4.5 },
};

/** A small map stays small: the outer ring grows with the square root of its concepts. */
export const STAGE_RADIUS_PER_ROOT_NODE_PX = 40;
export const STAGE_MIN_RADIUS_PX = 72;
/** Room kept between the outer ring and the stage's edge, for a silhouette and a name under it. */
export const STAGE_EDGE_ROOM_PX = 36;
/** The light walks at most this many relations per loop; the loop's keyframes are timed for it. */
export const STAGE_LIGHT_HOPS = 4;

export type StageEdgeTier = 'main' | 'tree' | 'relation';

export interface StageNode extends ReadingNode {
  index: number;
  /** Rings from the centre along the containment tree; relation-only nodes count from 1. */
  depth: number;
  label: string | null;
}

/** A straight stretch drawn from (x, y) along `angleDeg`. */
export interface StageSegment {
  x: number;
  y: number;
  angleDeg: number;
  length: number;
}

export interface StageEdge extends StageSegment {
  tier: StageEdgeTier;
  /** The ring its far end sits on, so relations draw out ring by ring. */
  depth: number;
}

export interface StageHop extends StageSegment {
  to: number;
}

export interface StagePicture {
  nodes: StageNode[];
  edges: StageEdge[];
  hops: StageHop[];
  /** The centre concept, or null when the folder has no project. */
  hub: number | null;
  radiusPx: number;
}

const DEGREES = 180 / Math.PI;

/** The outer ring's radius for `nodeCount` concepts in a stage whose shorter side is `sidePx`. */
export function stageRadius(nodeCount: number, sidePx: number): number {
  const fit = Math.max(STAGE_MIN_RADIUS_PX, sidePx / 2 - STAGE_EDGE_ROOM_PX);
  return Math.min(fit, Math.max(STAGE_MIN_RADIUS_PX, STAGE_RADIUS_PER_ROOT_NODE_PX * Math.sqrt(nodeCount)));
}

function segmentBetween(from: StageNode, to: StageNode): StageSegment {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const start = boundaryDistance(from, angle) + READING_EDGE_GAP;
  const end = boundaryDistance(to, angle + Math.PI) + READING_EDGE_GAP;
  return {
    x: from.x + Math.cos(angle) * start,
    y: from.y + Math.sin(angle) * start,
    angleDeg: angle * DEGREES,
    length: Math.max(0, Math.hypot(to.x - from.x, to.y - from.y) - start - end),
  };
}

/** Rings along the tree edges, breadth-first from every node that has no parent. */
function treeDepths(picture: MapSummaryPicture, hub: number | null): { depth: number[]; children: number[][] } {
  const count = picture.nodes.length;
  const children: number[][] = Array.from({ length: count }, () => []);
  const hasParent = new Array<boolean>(count).fill(false);
  for (const [parent, child] of picture.edges.slice(0, picture.treeEdgeCount)) {
    children[parent].push(child);
    hasParent[child] = true;
  }
  const depth = new Array<number>(count).fill(-1);
  const queue: number[] = [];
  for (let index = 0; index < count; index += 1) {
    if (hasParent[index]) continue;
    depth[index] = index === hub ? 0 : 1;
    queue.push(index);
  }
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    for (const child of children[queue[cursor]]) {
      if (depth[child] !== -1) continue;
      depth[child] = depth[queue[cursor]] + 1;
      queue.push(child);
    }
  }
  return { depth: depth.map((value) => (value === -1 ? 1 : value)), children };
}

/**
 * The light's round, as node indexes along tree edges: in from one first-ring branch, through the
 * hub, and out along the deepest other branch. Without a hub it runs down one branch.
 */
export function lightTour(hub: number | null, children: readonly (readonly number[])[], firstRing: readonly number[]): number[] {
  const deepest = (start: number): number[] => {
    const path = [start];
    let at = start;
    while (children[at].length > 0) {
      at = children[at].reduce((best, child) => (children[child].length > children[best].length ? child : best));
      path.push(at);
    }
    return path;
  };
  if (hub === null) {
    const branch = firstRing.find((index) => children[index].length > 0) ?? firstRing[0];
    return branch === undefined ? [] : deepest(branch).slice(0, STAGE_LIGHT_HOPS + 1);
  }
  const branches = children[hub];
  if (branches.length === 0) return [];
  const out = branches.reduce((best, child) => (children[child].length > children[best].length ? child : best));
  const outward = [hub, ...deepest(out)];
  const inward = branches.find((child) => child !== out);
  const tour = inward === undefined ? outward : [inward, ...outward];
  return tour.slice(0, STAGE_LIGHT_HOPS + 1);
}

/** Lays a summary into a stage of `width` by `height` px, the hub at (0, 0). */
export function composeStagePicture(picture: MapSummaryPicture, width: number, height: number): StagePicture {
  const hub = picture.nodes[0]?.kind === 'project' ? 0 : null;
  const { depth, children } = treeDepths(picture, hub);
  const reach = picture.nodes.reduce((max, node) => Math.max(max, Math.hypot(node.x, node.y)), 0);
  const radiusPx = stageRadius(picture.nodes.length, Math.min(width, height));
  const scale = reach > 0 ? radiusPx / reach : 0;
  const nodes: StageNode[] = picture.nodes.map((node, index) => ({
    id: String(index),
    index,
    kind: node.kind,
    x: node.x * scale,
    y: node.y * scale,
    ...STAGE_NODE_HALF[node.kind],
    depth: depth[index],
    label: picture.labels.get(index) ?? null,
  }));
  const edges: StageEdge[] = picture.edges.map(([from, to], position) => ({
    ...segmentBetween(nodes[from], nodes[to]),
    tier: position >= picture.treeEdgeCount ? 'relation' : from === hub ? 'main' : 'tree',
    depth: Math.max(depth[from], depth[to]),
  }));
  const tour = lightTour(hub, children, nodes.filter((node) => node.depth === 1).map((node) => node.index));
  const hops: StageHop[] = tour.slice(1).map((to, step) => ({ ...segmentBetween(nodes[tour[step]], nodes[to]), to }));
  return { nodes, edges, hops, hub, radiusPx };
}
