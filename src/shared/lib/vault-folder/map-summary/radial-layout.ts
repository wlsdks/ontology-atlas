/**
 * A radial tree layout for a small map picture: the root at the centre, each depth on its own
 * ring, and every subtree given an arc in proportion to its leaves, so branches never overlap.
 * O(n) over the nodes; positions sit in the unit disc.
 */

/** Ring radius per depth, as a share of the outer ring, for a tree at most three rings deep. */
export const RADIAL_RING_RADII: readonly number[] = [0, 0.36, 0.7, 1];

/** The first branch starts at twelve o'clock and the rest follow clockwise. */
const START_ANGLE = -Math.PI / 2;
const FULL_TURN = Math.PI * 2;

export interface RadialPoint {
  x: number;
  y: number;
  depth: number;
}

/** A deeper tree spaces its rings evenly from the first ring out, so no two depths share a ring. */
function ringRadius(depth: number, maxDepth: number): number {
  const lastRing = RADIAL_RING_RADII.length - 1;
  if (maxDepth <= lastRing) return RADIAL_RING_RADII[depth];
  if (depth === 0) return 0;
  const first = RADIAL_RING_RADII[1];
  return first + ((1 - first) * (depth - 1)) / (maxDepth - 1);
}

/**
 * Places a forest given as parent indexes: `parents[i]` is node i's parent, or -1 for a node that
 * hangs from the centre. With `root` set, that node is the centre and must be the only one with no
 * parent; with -1, the centre is empty and the parentless nodes form the first ring. Siblings keep
 * index order. A node on a parent cycle is never reached and keeps no point.
 */
export function layoutRadialTree(parents: readonly number[], root: number): (RadialPoint | null)[] {
  const count = parents.length;
  const children: number[][] = Array.from({ length: count }, () => []);
  const centre: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const parent = parents[index];
    if (index === root) continue;
    if (parent >= 0 && parent < count && parent !== index) children[parent].push(index);
    else centre.push(index);
  }

  const depth = new Array<number>(count).fill(-1);
  const order: number[] = [];
  const firstRing = root >= 0 ? [root] : centre;
  for (const index of firstRing) depth[index] = root >= 0 ? 0 : 1;
  order.push(...firstRing);
  for (let cursor = 0; cursor < order.length; cursor += 1) {
    const index = order[cursor];
    for (const child of children[index]) {
      if (depth[child] !== -1) continue;
      depth[child] = depth[index] + 1;
      order.push(child);
    }
  }

  /* Leaves per subtree, children before parents: the breadth-first order read backwards. */
  const leaves = new Array<number>(count).fill(1);
  for (let cursor = order.length - 1; cursor >= 0; cursor -= 1) {
    const kids = children[order[cursor]];
    if (kids.length > 0) leaves[order[cursor]] = kids.reduce((sum, child) => sum + leaves[child], 0);
  }

  const points: (RadialPoint | null)[] = new Array(count).fill(null);
  const arcFrom = new Array<number>(count).fill(0);
  const arcSpan = new Array<number>(count).fill(0);
  const share = (siblings: readonly number[], from: number, span: number) => {
    const total = siblings.reduce((sum, sibling) => sum + leaves[sibling], 0);
    let cursor = from;
    for (const sibling of siblings) {
      arcFrom[sibling] = cursor;
      arcSpan[sibling] = (span * leaves[sibling]) / total;
      cursor += arcSpan[sibling];
    }
  };
  share(firstRing, START_ANGLE, FULL_TURN);
  const maxDepth = order.reduce((deepest, index) => Math.max(deepest, depth[index]), 0);
  for (const index of order) {
    const angle = arcFrom[index] + arcSpan[index] / 2;
    const radius = ringRadius(depth[index], maxDepth);
    points[index] = { x: radius * Math.cos(angle), y: radius * Math.sin(angle), depth: depth[index] };
    share(children[index], arcFrom[index], arcSpan[index]);
  }
  return points;
}
