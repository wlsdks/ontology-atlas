/**
 * The picture behind the ontology reading mark: five concepts in the map's kind silhouettes, the
 * relations between them, and the tour one light takes around them. Coordinates sit in a
 * 120-unit square centred on the hub.
 */

export type ReadingKind = 'project' | 'domain' | 'capability' | 'element';

export interface ReadingNode {
  readonly id: string;
  readonly kind: ReadingKind;
  readonly x: number;
  readonly y: number;
  /** Half the silhouette's width; the radius of a circle and the circumradius of a hexagon. */
  readonly halfWidth: number;
  readonly halfHeight: number;
}

export interface ReadingEdge {
  readonly from: string;
  readonly to: string;
}

/** A straight piece of line in the mark's units, measured from its start along `angleDeg`. */
export interface ReadingSegment {
  readonly x: number;
  readonly y: number;
  readonly angleDeg: number;
  readonly length: number;
}

export const READING_VIEW_HALF = 60;

/** Space left between a line's end and the silhouette it meets. */
export const READING_EDGE_GAP = 2.5;

/** How far toward the hub a concept starts before it settles, as a share of its distance. */
export const READING_SETTLE_SHARE = 0.3;

export const READING_NODES: readonly ReadingNode[] = [
  { id: 'hub', kind: 'project', x: 0, y: 0, halfWidth: 12.5, halfHeight: 12.5 },
  { id: 'domain', kind: 'domain', x: -36, y: -22, halfWidth: 11, halfHeight: 7 },
  { id: 'capability', kind: 'capability', x: 37, y: -23, halfWidth: 8.5, halfHeight: 8.5 },
  { id: 'element', kind: 'element', x: 23, y: 32, halfWidth: 7, halfHeight: 7 },
  { id: 'leaf', kind: 'capability', x: -29, y: 31, halfWidth: 5, halfHeight: 5 },
];

/** In drawing order: each line leaves a concept that has already landed. */
export const READING_EDGES: readonly ReadingEdge[] = [
  { from: 'hub', to: 'domain' },
  { from: 'hub', to: 'capability' },
  { from: 'hub', to: 'element' },
  { from: 'capability', to: 'element' },
  { from: 'domain', to: 'leaf' },
];

/** The light's round: in from the outer domain, through the hub, out and back home. */
export const READING_TOUR: readonly string[] = ['domain', 'hub', 'capability', 'element', 'hub'];

/** Far points behind the constellation, drawn as depth only. `[x, y, radius]`. */
export const READING_SKY: readonly (readonly [number, number, number])[] = [
  [-52, -4, 0.9],
  [-14, -50, 1.1],
  [20, -48, 0.8],
  [53, 9, 1.2],
  [47, 45, 0.9],
  [-4, 52, 1],
  [-50, 46, 0.8],
];

const DEGREES = 180 / Math.PI;

function nodeById(id: string): ReadingNode {
  const node = READING_NODES.find((candidate) => candidate.id === id);
  if (!node) throw new Error(`reading constellation has no concept ${id}`);
  return node;
}

/** Distance from a silhouette's centre to its outline along `angleRad`, ignoring corner rounding. */
export function boundaryDistance(node: ReadingNode, angleRad: number): number {
  const cos = Math.abs(Math.cos(angleRad));
  const sin = Math.abs(Math.sin(angleRad));
  if (node.kind === 'capability') return node.halfWidth;
  if (node.kind === 'project') {
    // A pointy-top hexagon's sides face 0°, ±60° and 180°.
    const apothem = node.halfWidth * Math.cos(Math.PI / 6);
    const sector = Math.PI / 3;
    const offset = ((angleRad % sector) + sector) % sector;
    return apothem / Math.cos(Math.min(offset, sector - offset));
  }
  const alongX = cos === 0 ? Infinity : node.halfWidth / cos;
  const alongY = sin === 0 ? Infinity : node.halfHeight / sin;
  return Math.min(alongX, alongY);
}

/** The visible stretch of a relation between two concepts, outline to outline. */
export function segmentBetween(fromId: string, toId: string): ReadingSegment {
  const from = nodeById(fromId);
  const to = nodeById(toId);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const startOffset = boundaryDistance(from, angle) + READING_EDGE_GAP;
  const endOffset = boundaryDistance(to, angle + Math.PI) + READING_EDGE_GAP;
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  return {
    x: from.x + Math.cos(angle) * startOffset,
    y: from.y + Math.sin(angle) * startOffset,
    angleDeg: angle * DEGREES,
    length: distance - startOffset - endOffset,
  };
}

export function readingEdgeSegments(): ReadingSegment[] {
  return READING_EDGES.map((edge) => segmentBetween(edge.from, edge.to));
}

export interface ReadingHop extends ReadingSegment {
  readonly to: string;
}

/** One hop per pair of the tour; every hop runs along a drawn relation, either way round. */
export function readingHops(): ReadingHop[] {
  return READING_TOUR.slice(1).map((to, index) => {
    const from = READING_TOUR[index];
    const drawn = READING_EDGES.some(
      (edge) => (edge.from === from && edge.to === to) || (edge.from === to && edge.to === from),
    );
    if (!drawn) throw new Error(`reading tour leaves the drawn relations between ${from} and ${to}`);
    return { ...segmentBetween(from, to), to };
  });
}

/** Where a concept starts before it settles, relative to its place: part of the way to the hub. */
export function settleOffset(node: ReadingNode): { x: number; y: number } {
  return { x: -node.x * READING_SETTLE_SHARE, y: -node.y * READING_SETTLE_SHARE };
}

export function hexagonPoints(radius: number): string {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = ((index * 60 - 90) * Math.PI) / 180;
    return `${(radius * Math.cos(angle)).toFixed(2)},${(radius * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
}
