import { useId, type CSSProperties } from 'react';

import {
  READING_NODES,
  READING_SKY,
  READING_VIEW_HALF,
  boundaryDistance,
  hexagonPoints,
  readingEdgeSegments,
  readingHops,
  settleOffset,
  type ReadingNode,
  type ReadingSegment,
} from './reading-constellation';
import { useReadingMotion } from './use-reading-motion';

const EDGES = readingEdgeSegments();
const HOPS = readingHops();
const NODE_BY_ID = new Map(READING_NODES.map((node) => [node.id, node]));
/** The hop the still frame leaves lit, so a reduced-motion reader sees one relation being read. */
const STILL_HOP = 1;
const RING_GAP = 2.5;

const VIEW_BOX = `${-READING_VIEW_HALF} ${-READING_VIEW_HALF} ${READING_VIEW_HALF * 2} ${READING_VIEW_HALF * 2}`;

function vars(values: Record<`--${string}`, string | number>): CSSProperties {
  return values as CSSProperties;
}

function placed(segment: ReadingSegment): string {
  return `translate(${segment.x.toFixed(2)} ${segment.y.toFixed(2)}) rotate(${segment.angleDeg.toFixed(2)})`;
}

function Silhouette({ node }: { node: ReadingNode }) {
  const paint = {
    fill: `var(--map-node-fill-${node.kind})`,
    stroke: `var(--map-node-stroke-${node.kind})`,
    strokeWidth: 1.25,
  };
  if (node.kind === 'project') {
    return (
      <>
        <polygon points={hexagonPoints(node.halfWidth)} {...paint} />
        <circle r="2.4" fill="var(--color-indigo-accent)" />
      </>
    );
  }
  if (node.kind === 'capability') return <circle r={node.halfWidth} {...paint} />;
  if (node.kind === 'domain') {
    return <rect x={-node.halfWidth} y={-node.halfHeight} width={node.halfWidth * 2} height={node.halfHeight * 2} rx="2.6" {...paint} />;
  }
  return (
    <>
      <rect x={-node.halfWidth} y={-node.halfHeight} width={node.halfWidth * 2} height={node.halfHeight * 2} rx="2" {...paint} />
      <circle r="2" fill="var(--map-node-hole-fill)" />
    </>
  );
}

/**
 * The wait mark that says the ontology is being read: concepts settle into a small constellation,
 * its relations draw out from the hub, and one light tours them on a calm loop. Decorative only;
 * the host's words carry the status. Motion lives in `app/styles/motion-reading.css`.
 */
export function OntologyReadingMark() {
  const { ref, initial } = useReadingMotion<HTMLSpanElement>();
  const id = useId();
  const haloId = `${id}-halo`;
  const sparkId = `${id}-spark`;
  const tailId = `${id}-tail`;

  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-testid="ontology-reading-mark"
      data-reading-motion={initial}
      className="motion-reading pointer-events-none inline-block size-28 shrink-0"
    >
      <svg viewBox={VIEW_BOX} className="block size-full overflow-visible" fill="none">
        <defs>
          <radialGradient id={haloId}>
            <stop offset="0" stopColor="var(--color-indigo-accent-a32)" />
            <stop offset="0.4" stopColor="var(--color-indigo-accent-a12)" />
            <stop offset="1" stopColor="var(--color-indigo-accent)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={sparkId}>
            <stop offset="0" stopColor="var(--color-indigo-text-soft)" />
            <stop offset="0.35" stopColor="var(--color-indigo-accent-a50)" />
            <stop offset="1" stopColor="var(--color-indigo-accent)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={tailId}>
            <stop offset="0" stopColor="var(--color-indigo-accent)" stopOpacity="0" />
            <stop offset="1" stopColor="var(--color-indigo-accent-a50)" />
          </linearGradient>
        </defs>

        <g>
          {READING_SKY.map(([x, y, radius], index) => (
            <circle
              key={`${x}-${y}`}
              className="motion-reading-star"
              style={vars({ '--reading-order': index })}
              cx={x}
              cy={y}
              r={radius}
              fill="var(--color-text-quaternary)"
            />
          ))}
        </g>

        <g>
          <g className="motion-reading-halo-in">
            <circle className="motion-reading-halo" r="30" fill={`url(#${haloId})`} />
          </g>

          {EDGES.map((edge, index) => (
            <g key={index} transform={placed(edge)}>
              <line
                className="motion-reading-edge"
                style={vars({ '--reading-order': index })}
                x2={edge.length.toFixed(2)}
                stroke="var(--color-indigo-line-a40)"
                strokeWidth="1"
              />
            </g>
          ))}

          {HOPS.map((hop, index) => (
            <g key={index} transform={placed(hop)}>
              <line
                className="motion-reading-trace"
                data-reading-still={index === STILL_HOP ? '' : undefined}
                style={vars({ '--reading-hop': index })}
                x2={hop.length.toFixed(2)}
                stroke="var(--color-indigo-accent)"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </g>
          ))}

          {READING_NODES.map((node, index) => {
            const from = settleOffset(node);
            return (
              <g key={node.id} transform={`translate(${node.x} ${node.y})`}>
                <g
                  className="motion-reading-node"
                  data-reading-kind={node.kind}
                  style={vars({ '--reading-order': index, '--reading-from-x': `${from.x.toFixed(2)}px`, '--reading-from-y': `${from.y.toFixed(2)}px` })}
                >
                  <Silhouette node={node} />
                </g>
              </g>
            );
          })}

          {HOPS.map((hop, index) => {
            const target = NODE_BY_ID.get(hop.to)!;
            const radius = Math.max(target.halfWidth, boundaryDistance(target, Math.PI / 4)) + RING_GAP;
            return (
              <g key={index} transform={`translate(${target.x} ${target.y})`}>
                <circle className="motion-reading-ring" style={vars({ '--reading-hop': index })} r={radius.toFixed(2)} stroke="var(--color-indigo-accent)" strokeWidth="1" />
              </g>
            );
          })}

          {HOPS.map((hop, index) => (
            <g key={index} transform={placed(hop)}>
              <g className="motion-reading-pulse" style={vars({ '--reading-hop': index, '--reading-run': `${hop.length.toFixed(2)}px` })}>
                <rect x="-11" y="-0.8" width="11" height="1.6" rx="0.8" fill={`url(#${tailId})`} />
                <circle r="6" fill={`url(#${sparkId})`} />
                <circle r="1.5" fill="var(--color-text-primary)" />
              </g>
            </g>
          ))}
        </g>
      </svg>
    </span>
  );
}
