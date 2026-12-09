import type { MapSummaryKind } from '@/shared/lib/vault-folder/map-summary/map-summary';
import { hexagonPoints } from '@/shared/ui/marks/ontology-reading/reading-constellation';

const LEGEND_BOX = 20;

/** A kind's silhouette as a 14px legend mark beside text, in the text's ink. */
export function StageKindMark({ kind }: { kind: MapSummaryKind }) {
  const half = LEGEND_BOX / 2;
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox={`${-half} ${-half} ${LEGEND_BOX} ${LEGEND_BOX}`} width="14" height="14" aria-hidden className="shrink-0">
      {kind === 'project' ? <polygon points={hexagonPoints(7.5)} {...stroke} /> : null}
      {kind === 'domain' ? <rect x="-7.25" y="-4.75" width="14.5" height="9.5" rx="2.25" {...stroke} /> : null}
      {kind === 'capability' ? <circle r="7.25" {...stroke} /> : null}
      {kind === 'element' ? (
        <>
          <rect x="-6.5" y="-6.5" width="13" height="13" rx="2" {...stroke} />
          <circle r="1.4" fill="currentColor" />
        </>
      ) : null}
    </svg>
  );
}
