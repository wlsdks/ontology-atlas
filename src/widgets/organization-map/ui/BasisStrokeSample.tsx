import { linkStroke } from '../model/link-stroke';
import type { OrganizationMapBasis } from '../model/organization-map-input';

const SAMPLE_WIDTH = 28;

/** A basis drawn as the map draws its line, for the key and the panel. */
export function BasisStrokeSample({ basis, width = SAMPLE_WIDTH }: { basis: OrganizationMapBasis; width?: number }) {
  const stroke = linkStroke([basis]);
  return (
    <svg aria-hidden width={width} height="8" viewBox={`0 0 ${width} 8`} className="flex-none text-[color:var(--organization-map-link-lit)]">
      <line
        x1="1"
        y1="4"
        x2={width - 1}
        y2="4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap={stroke === 'dotted' ? 'round' : 'butt'}
        strokeDasharray={stroke === 'dashed' ? '5 4' : stroke === 'dotted' ? '0.01 4.2' : undefined}
      />
    </svg>
  );
}
