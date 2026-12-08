import { memo, useEffect, useId, useMemo, useRef, useState, type AnimationEvent, type CSSProperties } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { readVaultMapSummary, summarizeVaultMap, type MapSummaryDoc, type MapSummaryPicture } from '@/shared/lib/vault-folder/map-summary/map-summary';

import { boundaryDistance } from '../ontology-reading/reading-constellation';
import { useReadingMotion } from '../ontology-reading/use-reading-motion';
import { composeStagePicture, STAGE_LABEL_DROP_PX, type StagePicture, type StageSegment } from './stage-picture';
import { StageSilhouette } from './stage-kind-mark';

/** The hop the still frame leaves lit, so a reduced-motion reader sees one relation being walked. */
const STILL_HOP = 1;
const RING_GAP = 3;
const LEAVING_ANIMATION = 'motionDoorStageOut';

/** A quiet stand-in for a folder read before the door kept pictures: a hub, five branches, no names. */
const PLACEHOLDER_PICTURE: MapSummaryPicture = (() => {
  const docs: MapSummaryDoc[] = [{ slug: 'hub', frontmatter: { kind: 'project' } }];
  for (let d = 0; d < 5; d += 1) {
    const capabilities = [0, 1].map((c) => `c${d}${c}`);
    docs.push({ slug: `d${d}`, frontmatter: { kind: 'domain', capabilities } });
    for (const capability of capabilities) docs.push({ slug: capability, frontmatter: { kind: 'capability' } });
  }
  const picture = readVaultMapSummary(summarizeVaultMap(docs))!;
  return { ...picture, labels: new Map() };
})();

function vars(values: Record<`--${string}`, string | number>): CSSProperties {
  return values as CSSProperties;
}

function placed(segment: StageSegment): string {
  return `translate(${segment.x.toFixed(1)} ${segment.y.toFixed(1)}) rotate(${segment.angleDeg.toFixed(2)})`;
}

interface Layer {
  key: string;
  summary: unknown;
  leaving: boolean;
}

/** Tracks the box the stage is drawn in, so the map is laid out in real pixels. */
function useStageBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    /* A hidden stage (display: none below lg) measures zero and composes nothing. */
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width <= 0 || height <= 0) return setBox(null);
      setBox((current) => (current && current.width === width && current.height === height ? current : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, box };
}

/**
 * A recent folder's last map on the door's stage: the hub at the centre, its rings around it,
 * relations cut outline to outline and the first ring named. A new `mapKey` gathers its map out of
 * the hub while the previous one recedes; one light then walks the relations. A summary the record
 * does not hold draws a quiet placeholder. Motion: `app/styles/motion-door-stage.css`.
 */
export function FolderMapStage({ mapKey, summary }: { mapKey: string; summary: unknown }) {
  const { ref: motionRef, initial } = useReadingMotion<HTMLDivElement>();
  const { ref: boxRef, box } = useStageBox();
  const reducedMotion = usePrefersReducedMotion();
  const [layers, setLayers] = useState<Layer[]>(() => [{ key: mapKey, summary, leaving: false }]);

  /* A new folder replaces the map in place; an older leaving map is dropped, so at most two draw. */
  const entering = layers[layers.length - 1];
  if (entering.key !== mapKey) {
    setLayers([
      ...(reducedMotion ? [] : [{ ...entering, leaving: true }]),
      { key: mapKey, summary, leaving: false },
    ]);
  } else if (entering.summary !== summary) {
    setLayers([...layers.slice(0, -1), { ...entering, summary }]);
  }

  const dropLeaving = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.animationName !== LEAVING_ANIMATION || event.target !== event.currentTarget) return;
    setLayers((current) => current.filter((layer) => !layer.leaving));
  };

  return (
    <div
      ref={motionRef}
      aria-hidden="true"
      data-testid="folder-map-stage"
      data-reading-motion={initial}
      className="motion-door-stage pointer-events-none absolute inset-0"
    >
      <div ref={boxRef} className="absolute inset-0">
        {box
          ? layers.map((layer) => (
              <div
                key={layer.key}
                data-stage-map={layer.key}
                onAnimationEnd={layer.leaving ? dropLeaving : undefined}
                className={layer.leaving ? 'motion-door-stage-layer-out absolute inset-0' : 'absolute inset-0'}
              >
                <StageMap summary={layer.summary} width={box.width} height={box.height} />
              </div>
            ))
          : null}
      </div>
    </div>
  );
}

/* Memoised: a switch re-renders the layer list, and the leaving map's few hundred marks must not reconcile again. */
const StageMap = memo(function StageMap({ summary, width, height }: { summary: unknown; width: number; height: number }) {
  const id = useId();
  const read = useMemo(() => readVaultMapSummary(summary), [summary]);
  const stage: StagePicture = useMemo(
    () => composeStagePicture(read ?? PLACEHOLDER_PICTURE, width, height),
    [read, width, height],
  );
  const viewBox = `${(-width / 2).toFixed(1)} ${(-height / 2).toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)}`;
  const haloId = `${id}-halo`;
  const sparkId = `${id}-spark`;
  const tailId = `${id}-tail`;
  const hub = stage.hub === null ? null : stage.nodes[stage.hub];

  return (
    <>
      <svg
        viewBox={viewBox}
        width={width}
        height={height}
        className="absolute inset-0 block"
        data-stage-picture={read ? 'summary' : 'placeholder'}
        opacity={read ? 1 : 0.4}
      >
        {stage.edges.map((edge, index) => (
          <g key={index} transform={placed(edge)}>
            <line
              className="motion-door-stage-edge"
              style={vars({ '--stage-ring': edge.depth })}
              x2={edge.length.toFixed(1)}
              stroke={edge.tier === 'main' ? 'var(--door-stage-edge-main)' : edge.tier === 'tree' ? 'var(--door-stage-edge)' : 'var(--door-stage-edge-relation)'}
              strokeWidth={edge.tier === 'main' ? 1.5 : 1}
              strokeLinecap="round"
            />
          </g>
        ))}
        {stage.nodes.map((node) => (
          <g key={node.index} transform={`translate(${node.x.toFixed(1)} ${node.y.toFixed(1)})`}>
            <g
              className="motion-door-stage-node"
              data-stage-kind={node.kind}
              style={vars({ '--stage-ring': node.depth, '--reading-from-x': `${(-node.x).toFixed(1)}px`, '--reading-from-y': `${(-node.y).toFixed(1)}px` })}
            >
              <StageSilhouette kind={node.kind} hub={node.index === stage.hub} />
            </g>
          </g>
        ))}
        {stage.nodes.map((node) =>
          node.label ? (
            <text
              key={node.index}
              className="motion-door-stage-label text-label"
              style={vars({ '--stage-ring': node.depth })}
              x={node.x.toFixed(1)}
              y={(node.y + node.halfHeight + STAGE_LABEL_DROP_PX).toFixed(1)}
              textAnchor="middle"
              fill="var(--color-text-tertiary)"
              stroke="var(--door-stage-surface)"
              strokeWidth="5"
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {node.label}
            </text>
          ) : null,
        )}
      </svg>

      {read && stage.hops.length > 0 ? (
        <svg viewBox={viewBox} width={width} height={height} className="motion-door-stage-light absolute inset-0 block" fill="none">
          <defs>
            <radialGradient id={haloId}>
              <stop offset="0" stopColor="var(--door-stage-light-a24)" />
              <stop offset="0.45" stopColor="var(--door-stage-light-a10)" />
              <stop offset="1" stopColor="var(--door-stage-light-a0)" />
            </radialGradient>
            <radialGradient id={sparkId}>
              <stop offset="0" stopColor="var(--door-stage-ink)" />
              <stop offset="0.35" stopColor="var(--door-stage-light-a50)" />
              <stop offset="1" stopColor="var(--door-stage-light-a0)" />
            </radialGradient>
            <linearGradient id={tailId}>
              <stop offset="0" stopColor="var(--door-stage-light-a0)" />
              <stop offset="1" stopColor="var(--door-stage-light-a50)" />
            </linearGradient>
          </defs>
          {hub ? (
            <g transform={`translate(${hub.x} ${hub.y})`}>
              <circle className="motion-door-stage-halo" r="44" fill={`url(#${haloId})`} />
            </g>
          ) : null}
          {stage.hops.map((hop, index) => (
            <g key={`trace-${index}`} transform={placed(hop)}>
              <line
                className="motion-door-stage-trace"
                data-stage-still={index === STILL_HOP ? '' : undefined}
                style={vars({ '--reading-hop': index })}
                x2={hop.length.toFixed(1)}
                stroke="var(--door-stage-ink)"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </g>
          ))}
          {stage.hops.map((hop, index) => {
            const target = stage.nodes[hop.to];
            const radius = Math.max(target.halfWidth, boundaryDistance(target, Math.PI / 4)) + RING_GAP;
            return (
              <g key={`ring-${index}`} transform={`translate(${target.x.toFixed(1)} ${target.y.toFixed(1)})`}>
                <circle className="motion-door-stage-ring" style={vars({ '--reading-hop': index })} r={radius.toFixed(1)} stroke="var(--door-stage-ink)" strokeWidth="1" />
              </g>
            );
          })}
          {stage.hops.map((hop, index) => (
            <g key={`pulse-${index}`} transform={placed(hop)}>
              <g className="motion-door-stage-pulse" style={vars({ '--reading-hop': index, '--reading-run': `${hop.length.toFixed(1)}px` })}>
                <rect x="-16" y="-1" width="16" height="2" rx="1" fill={`url(#${tailId})`} />
                <circle r="8" fill={`url(#${sparkId})`} />
                <circle r="2" fill="var(--door-stage-ink)" />
              </g>
            </g>
          ))}
        </svg>
      ) : null}
    </>
  );
});
