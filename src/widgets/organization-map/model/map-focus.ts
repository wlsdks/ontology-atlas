import { stepTugAxis } from '@/shared/lib/map-canvas/pointer/drag-tug';
import type { MapPoint, OrganizationMapDocument } from './organization-map-input';

/** How fast focus brightens and recedes, seconds: the base motion step. */
const EMPHASIS_TAU_SECONDS = 0.06;
const EMPHASIS_EPSILON = 0.004;

/**
 * What a selection keeps at full ink: the selected document and its neighbours, or `null` (nothing
 * recedes) without a selection or when the selected document is no longer drawn, so a selection a
 * re-read removed never dims the whole map. O(degree).
 */
export function litSet(
  selected: string | null,
  neighbours: ReadonlyMap<string, ReadonlySet<string>>,
  drawn: ReadonlyMap<string, unknown>,
): ReadonlySet<string> | null {
  if (selected === null || !drawn.has(selected)) return null;
  return new Set([selected, ...(neighbours.get(selected) ?? [])]);
}

/**
 * One frame of focus: with a selection, the selected document and its neighbours ease to full ink and
 * the rest to `recedeAlpha`; without one, everything to full. Reduced motion changes at once.
 * Returns whether any document is still easing. O(n).
 */
export function stepEmphasis(
  emphasis: Map<string, number>,
  documents: readonly OrganizationMapDocument[],
  lit: ReadonlySet<string> | null,
  recedeAlpha: number,
  dt: number,
  reducedMotion: boolean,
): boolean {
  let easing = false;
  for (const { slug } of documents) {
    const target = lit === null || lit.has(slug) ? 1 : recedeAlpha;
    const current = emphasis.get(slug) ?? 1;
    const next = reducedMotion ? target : stepTugAxis(current, target, dt, EMPHASIS_TAU_SECONDS);
    if (Math.abs(next - target) < EMPHASIS_EPSILON) emphasis.set(slug, target);
    else {
      emphasis.set(slug, next);
      easing = true;
    }
  }
  return easing;
}

/**
 * One frame of which documents' lines are lit: the document under the pointer, under keyboard
 * focus and the selected one ease to 1, every other to 0, with the emphasis's easing; reduced
 * motion changes at once. A line is as lit as the more lit of its two ends, and draws its basis
 * pattern in proportion. Returns whether any document is still easing. O(n), no allocation.
 */
export function stepLineLit(
  lineLit: Map<string, number>,
  documents: readonly OrganizationMapDocument[],
  hovered: string | null,
  keyboard: string | null,
  selected: string | null,
  dt: number,
  reducedMotion: boolean,
): boolean {
  let easing = false;
  for (const { slug } of documents) {
    const target = slug === hovered || slug === keyboard || slug === selected ? 1 : 0;
    const current = lineLit.get(slug) ?? 0;
    if (current === target) continue;
    const next = reducedMotion ? target : stepTugAxis(current, target, dt, EMPHASIS_TAU_SECONDS);
    if (Math.abs(next - target) < EMPHASIS_EPSILON) lineLit.set(slug, target);
    else {
      lineLit.set(slug, next);
      easing = true;
    }
  }
  return easing;
}

/** Forgets the emphasis of documents the input no longer holds, so it never grows with removals. O(n). */
export function forgetRemovedEmphasis(emphasis: Map<string, number>, drawn: ReadonlyMap<string, unknown>): void {
  for (const slug of emphasis.keys()) if (!drawn.has(slug)) emphasis.delete(slug);
}

/** Where a stub leaves a document: away from the mean direction of its neighbours, else up and right. O(links). */
export function stubAngles(
  documents: readonly OrganizationMapDocument[],
  places: ReadonlyMap<string, MapPoint>,
  neighbours: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, number> {
  const angles = new Map<string, number>();
  for (const document of documents) {
    if (document.notKnown.length === 0) continue;
    const at = places.get(document.slug);
    if (!at) continue;
    let sx = 0;
    let sy = 0;
    for (const other of neighbours.get(document.slug) ?? []) {
      const there = places.get(other);
      if (!there) continue;
      const length = Math.hypot(there.x - at.x, there.y - at.y);
      if (length > 0) {
        sx += (there.x - at.x) / length;
        sy += (there.y - at.y) / length;
      }
    }
    angles.set(document.slug, Math.hypot(sx, sy) > 1e-6 ? Math.atan2(-sy, -sx) : -Math.PI / 4);
  }
  return angles;
}
