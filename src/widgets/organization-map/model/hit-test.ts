import { nodeContains } from './node-shape';
import type { MapPoint, OrganizationMapDocument } from './organization-map-input';
import { markRadius, type HubSizeTokens } from './title-box';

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
  tokens: HubSizeTokens & { pickMinPx: number },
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
    const radius = markRadius(document, tokens);
    if (nodeContains(document.type, radius, dx, dy)) {
      if (!inside || distance < inside.distance) inside = { slug: document.slug, distance };
    } else if (radius < reach && distance <= reach && (!near || distance < near.distance)) {
      near = { slug: document.slug, distance };
    }
  }
  return inside?.slug ?? near?.slug ?? null;
}

/** How far past a selected node's outline, in screen pixels, a press still takes its ring. */
export const RING_REACH_PX = 12;

/**
 * Whether a press at world point `at` lands on the selected document's ring rather than its disc:
 * outside the drawn outline (or a small mark's widened reach) and within `RING_REACH_PX` beyond it.
 * A press on the ring starts a relation; one on the disc still moves the node. O(1).
 */
export function onSelectionRing(
  at: MapPoint,
  document: OrganizationMapDocument,
  position: MapPoint,
  scale: number,
  tokens: HubSizeTokens & { pickMinPx: number },
): boolean {
  const radius = markRadius(document, tokens);
  const dx = at.x - position.x;
  const dy = at.y - position.y;
  const safeScale = Math.max(scale, 1e-6);
  const inner = Math.max(radius, tokens.pickMinPx / safeScale);
  const distance = Math.hypot(dx, dy);
  if (nodeContains(document.type, radius, dx, dy) || distance <= inner) return false;
  return distance <= inner + RING_REACH_PX / safeScale;
}
