import type { OrganizationMapDocumentType } from '../model/organization-map-input';

/**
 * The seven type glyphs the Organization list shows (`type-mark.tsx`), as their 24-unit outline
 * paths so the canvas draws the same signs: Building2, Armchair, Database, Workflow, Scale,
 * Handshake, Target. Circles, ellipses and rectangles are written as arcs.
 */
// Adapted from https://github.com/lucide-icons/lucide (ISC, © Lucide Contributors)
export const TYPE_GLYPH_PATHS: Record<OrganizationMapDocumentType, readonly string[]> = {
  unit: [
    'M10 12h4',
    'M10 8h4',
    'M14 21v-3a2 2 0 0 0-4 0v3',
    'M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2',
    'M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16',
  ],
  role: [
    'M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3',
    'M3 16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z',
    'M5 18v2',
    'M19 18v2',
  ],
  system: ['M3 5a9 3 0 1 0 18 0a9 3 0 1 0-18 0', 'M3 5V19A9 3 0 0 0 21 19V5', 'M3 12A9 3 0 0 0 21 12'],
  work: [
    'M5 3h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
    'M7 11v4a2 2 0 0 0 2 2h4',
    'M15 13h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z',
  ],
  decision: ['M12 3v18', 'm19 8 3 8a5 5 0 0 1-6 0zV7', 'M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1', 'm5 8 3 8a5 5 0 0 1-6 0zV7', 'M7 21h10'],
  commitment: [
    'm11 17 2 2a1 1 0 1 0 3-3',
    'm14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4',
    'm21 3 1 11h-2',
    'M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3',
    'M3 4h8',
  ],
  goal: ['M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0', 'M18 12a6 6 0 1 1-12 0a6 6 0 1 1 12 0', 'M14 12a2 2 0 1 1-4 0a2 2 0 1 1 4 0'],
};

/** The glyph's side in its own units; its stroke is 1.75 of them, as the list draws it. */
export const GLYPH_UNITS = 24;
export const GLYPH_STROKE_UNITS = 1.75;

const cache = new Map<OrganizationMapDocumentType, Path2D>();

/** One `Path2D` per type, built once; `null` where the canvas has no `Path2D` (tests). */
export function typeGlyphPath(type: OrganizationMapDocumentType): Path2D | null {
  if (typeof Path2D === 'undefined') return null;
  let path = cache.get(type);
  if (!path) {
    path = new Path2D();
    for (const d of TYPE_GLYPH_PATHS[type] ?? TYPE_GLYPH_PATHS.unit) path.addPath(new Path2D(d));
    cache.set(type, path);
  }
  return path;
}
