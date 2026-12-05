import { TYPE_GLYPH_PATHS } from '../lib/type-glyph-paths';
import type { OrganizationMapDocumentType } from '../model/organization-map-input';

/** A document type's glyph from the map's own outline paths, so the panel and the empty stage draw the map's signs. */
export function TypeGlyphSvg({ type, size, className }: { type: OrganizationMapDocumentType; size: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className ?? 'flex-none'}>
      {TYPE_GLYPH_PATHS[type].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
