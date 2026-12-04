import type { OrganizationMapDocumentType } from './organization-map-input';

/**
 * A node's drawn outline, read by both the painter and the hit test, so a press lands exactly on
 * what is drawn. A unit is a rounded square, every other type a disc. World units throughout.
 */

export interface NodeSizeTokens {
  radius: number;
  radiusGain: number;
}

/** A unit's half side and corner, as shares of its radius: the square's area stays near the disc's. */
export const UNIT_HALF_SIDE_RATIO = 0.88;
export const UNIT_CORNER_RATIO = 0.32;

export function nodeRadius(degree: number, tokens: NodeSizeTokens): number {
  return tokens.radius + tokens.radiusGain * Math.sqrt(Math.max(0, degree));
}

export function isSquareNode(type: OrganizationMapDocumentType): boolean {
  return type === 'unit';
}

/** Whether the point `(dx, dy)` from the node's centre lies inside its outline. O(1). */
export function nodeContains(type: OrganizationMapDocumentType, radius: number, dx: number, dy: number): boolean {
  if (!isSquareNode(type)) return dx * dx + dy * dy <= radius * radius;
  const half = radius * UNIT_HALF_SIDE_RATIO;
  const corner = radius * UNIT_CORNER_RATIO;
  const qx = Math.abs(dx) - (half - corner);
  const qy = Math.abs(dy) - (half - corner);
  if (qx > corner || qy > corner) return false;
  if (qx <= 0 || qy <= 0) return true;
  return qx * qx + qy * qy <= corner * corner;
}
