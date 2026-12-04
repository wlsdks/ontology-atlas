import { nodeContains, nodeRadius, type NodeSizeTokens } from './node-shape';
import type { MapPoint, OrganizationMapDocument } from './organization-map-input';

/**
 * The document a press at world point `at` takes: the nearest whose drawn outline holds it. A mark
 * drawn smaller than `pickMinPx` answers within that many screen pixels of its centre, so a far
 * zoom still takes a press; a drawn outline always wins over a neighbour's widened reach. O(n).
 */
export function documentAt(
  at: MapPoint,
  documents: readonly OrganizationMapDocument[],
  positionOf: (slug: string) => MapPoint | null,
  scale: number,
  tokens: NodeSizeTokens & { pickMinPx: number },
): string | null {
  const reach = tokens.pickMinPx / Math.max(scale, 1e-6);
  let inside: { slug: string; distance: number } | null = null;
  let near: { slug: string; distance: number } | null = null;
  for (const document of documents) {
    const position = positionOf(document.slug);
    if (!position) continue;
    const dx = at.x - position.x;
    const dy = at.y - position.y;
    const distance = Math.hypot(dx, dy);
    const radius = nodeRadius(document.degree, tokens);
    if (nodeContains(document.type, radius, dx, dy)) {
      if (!inside || distance < inside.distance) inside = { slug: document.slug, distance };
    } else if (radius < reach && distance <= reach && (!near || distance < near.distance)) {
      near = { slug: document.slug, distance };
    }
  }
  return inside?.slug ?? near?.slug ?? null;
}
