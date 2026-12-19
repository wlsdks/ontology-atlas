/**
 * Pure realm geometry: what a branch holds, its ward radius and its bounds. Where its concepts stand
 * is Rust's (`ui/world/realm/branch-model.ts`). Motion is `model/realm/realm-transition.ts`.
 */

export interface RealmSubtree {
  rootId: string;
  /** The containment transitive closure, root included. */
  memberIds: ReadonlySet<string>;
  /** root = 0 */
  depthById: ReadonlyMap<string, number>;
  parentById: ReadonlyMap<string, string>;
}

/**
 * BFS over `childrenByParent`, O(N + E); `depthById` doubles as the visited mark, which
 * breaks cycles. Child order follows input order.
 */
export function extractRealmSubtree(
  rootId: string,
  childrenByParent: ReadonlyMap<string, readonly string[]>,
): RealmSubtree {
  const depthById = new Map<string, number>([[rootId, 0]]);
  const parentById = new Map<string, string>();
  const queue: string[] = [rootId];
  let head = 0;
  while (head < queue.length) {
    const parent = queue[head];
    head += 1;
    const depth = depthById.get(parent) ?? 0;
    for (const child of childrenByParent.get(parent) ?? []) {
      if (depthById.has(child)) continue; // already seen: a cycle or a revisit
      depthById.set(child, depth + 1);
      parentById.set(child, parent);
      queue.push(child);
    }
  }
  return { rootId, memberIds: new Set(depthById.keys()), depthById, parentById };
}

/** Of the content radius (the furthest edge reach). */
export const WARDING_VISIBLE_MARGIN_RATIO = 0.1;
/** Wraps at least this much even when only the root is visible. */
export const WARDING_VISIBLE_MIN_MARGIN = 40;

/**
 * Only drawn members count: folded children would give a ward far larger than the visible
 * world. A reach is `hypot(node - center) + nodeRadius`, so the outermost body is never
 * clipped.
 */
export function computeVisibleWardingRadius(reaches: readonly number[]): number {
  let outer = 0;
  for (const r of reaches) if (r > outer) outer = r;
  return outer + Math.max(WARDING_VISIBLE_MIN_MARGIN, outer * WARDING_VISIBLE_MARGIN_RATIO);
}

export interface RealmBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * The camera fit uses the same visible-member basis as the ward radius, so small content
 * never sits in a huge circle. With no points `fallback` is returned unchanged.
 */
export function computeVisibleBounds(
  points: readonly { x: number; y: number }[],
  margin: number,
  fallback: RealmBounds,
): RealmBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return fallback;
  return { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin };
}
