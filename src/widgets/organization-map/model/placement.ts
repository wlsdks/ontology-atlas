import type { MapPoint, OrganizationMapDocument } from './organization-map-input';

/**
 * Where each document sits: one already shown keeps where it is (where it was laid out or dropped),
 * a new one takes the layout's position, a gone one leaves. O(n) over the incoming documents.
 */
export function placeDocuments(
  shown: ReadonlyMap<string, MapPoint>,
  documents: readonly OrganizationMapDocument[],
): Map<string, MapPoint> {
  const placed = new Map<string, MapPoint>();
  for (const document of documents) {
    placed.set(document.slug, shown.get(document.slug) ?? { x: document.x, y: document.y });
  }
  return placed;
}

/** Whether placing added or removed a document, so the held positions need reporting. */
export function placementChanged(before: ReadonlyMap<string, MapPoint>, after: ReadonlyMap<string, MapPoint>): boolean {
  if (before.size !== after.size) return true;
  for (const slug of after.keys()) if (!before.has(slug)) return true;
  return false;
}
