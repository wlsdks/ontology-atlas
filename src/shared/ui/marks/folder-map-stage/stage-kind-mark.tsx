import type { MapSummaryKind } from '@/shared/lib/vault-folder/map-summary/map-summary';

import { hexagonPoints } from '../ontology-reading/reading-constellation';
import { STAGE_NODE_HALF } from './stage-picture';

/**
 * One concept's silhouette in the stage's hand, centred on (0, 0): a line in the node ink on the
 * stage's surface, the hub in primary ink with its point, an element with its point.
 */
export function StageSilhouette({ kind, hub = false }: { kind: MapSummaryKind; hub?: boolean }) {
  const { halfWidth, halfHeight } = STAGE_NODE_HALF[kind];
  const paint = {
    fill: 'var(--door-stage-surface)',
    stroke: hub ? 'var(--door-stage-ink)' : 'var(--door-stage-node)',
    strokeWidth: 1.5,
    strokeLinejoin: 'round' as const,
  };
  if (kind === 'project') {
    return (
      <>
        <polygon points={hexagonPoints(halfWidth)} {...paint} />
        <circle r="2.2" fill={hub ? 'var(--door-stage-ink)' : 'var(--door-stage-node)'} />
      </>
    );
  }
  if (kind === 'capability') return <circle r={halfWidth} {...paint} />;
  if (kind === 'domain') {
    return <rect x={-halfWidth} y={-halfHeight} width={halfWidth * 2} height={halfHeight * 2} rx="4.5" {...paint} />;
  }
  return (
    <>
      <rect x={-halfWidth} y={-halfHeight} width={halfWidth * 2} height={halfHeight * 2} rx="1.5" {...paint} />
      <circle r="1" fill="var(--door-stage-node)" />
    </>
  );
}

const LEGEND_BOX = 20;

/** The same silhouette as a 14px legend mark beside text, in the text's ink. */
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
