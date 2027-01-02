import { GLYPH_UNITS, GLYPH_STROKE_UNITS, TYPE_GLYPH_PATHS } from '../../lib/type-glyph-paths';
import { diamondGeometry, nodeOutline, UNIT_CORNER_RATIO, UNIT_HALF_SIDE_RATIO } from '../../model/node-shape';
import type { OrganizationMapDocumentType } from '../../model/organization-map-input';

const RADIUS = 9;
/** The glyph's side, as a share of the outline's radius. */
const GLYPH_SHARE = 1.1;

/** A document as the map draws it, its type's glyph in its family's outline; `differs` and `pastDue` in their ink. */
export function DocumentMark({ type, size, sign, className }: { type: OrganizationMapDocumentType; size: number; sign?: 'differs' | 'pastDue' | null; className?: string }) {
  const outline = nodeOutline(type);
  const { half, corner } = diamondGeometry(RADIUS * 0.85);
  const glyph = (RADIUS * GLYPH_SHARE) / GLYPH_UNITS;
  const ink = sign === 'differs' ? 'var(--organization-map-differs)' : sign === 'pastDue' ? 'var(--organization-map-past-due)' : 'var(--color-text-tertiary)';
  const common = { fill: 'var(--organization-map-node-fill)', stroke: ink, strokeWidth: 1 };
  const square = RADIUS * UNIT_HALF_SIDE_RATIO;
  return (
    <svg aria-hidden width={size} height={size} viewBox="-10 -10 20 20" className={className ?? 'flex-none'}>
      {outline === 'disc' ? <circle r={RADIUS - 0.5} {...common} /> : null}
      {outline === 'square' ? <rect x={-square} y={-square} width={square * 2} height={square * 2} rx={RADIUS * UNIT_CORNER_RATIO} {...common} /> : null}
      {outline === 'diamond' ? <rect x={-half} y={-half} width={half * 2} height={half * 2} rx={corner} transform="rotate(45)" {...common} /> : null}
      <g transform={`scale(${glyph}) translate(${-GLYPH_UNITS / 2} ${-GLYPH_UNITS / 2})`} fill="none" stroke={sign ? ink : 'var(--color-text-secondary)'} strokeWidth={GLYPH_STROKE_UNITS} strokeLinecap="round" strokeLinejoin="round">
        {TYPE_GLYPH_PATHS[type].map((d) => <path key={d} d={d} />)}
      </g>
    </svg>
  );
}

/** A promise past its day, as the map draws it: a solid diamond in the ink of what is late. */
export function PastDueMark({ size = 12 }: { size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="-6 -6 12 12" className="flex-none text-[color:var(--organization-map-past-due)]">
      <rect x={-3.6} y={-3.6} width={7.2} height={7.2} rx={1} transform="rotate(45)" fill="currentColor" />
    </svg>
  );
}
