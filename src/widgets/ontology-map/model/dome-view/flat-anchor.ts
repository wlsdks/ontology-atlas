import { DOME_FIT_RADIUS } from './camera/projection';
import type { DomeModel } from './dome-shapes';

/** A tiny folder does not collapse to a point. */
const LEAST_FLAT_RADIUS = 220;

/**
 * Where the cloud stands over the flat picture and how large: on its mean, as wide as its farthest
 * concept. Only the page knows where the flat picture is now. O(concepts).
 */
export function flatAnchorOf(nodes: readonly { x: number; y: number }[]): Pick<DomeModel, 'centerX' | 'centerY' | 'unit'> {
  const count = Math.max(1, nodes.length);
  let centerX = 0;
  let centerY = 0;
  for (const node of nodes) {
    centerX += node.x;
    centerY += node.y;
  }
  centerX /= count;
  centerY /= count;
  let radius = LEAST_FLAT_RADIUS;
  for (const node of nodes) radius = Math.max(radius, Math.hypot(node.x - centerX, node.y - centerY));
  return { centerX, centerY, unit: radius / DOME_FIT_RADIUS };
}
