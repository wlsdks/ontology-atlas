import { memo, useEffect, useId, useMemo, useRef, useState, type AnimationEvent, type CSSProperties } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { hexagonPoints } from '@/shared/ui/marks/ontology-reading/reading-constellation';
import { useReadingMotion } from '@/shared/ui/marks/ontology-reading/use-reading-motion';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';

import { LABEL_GAP_PX, LABEL_PAD_PX, labelStep, PANEL_GEOMETRY, segmentBetween, type LabelStep, type SceneEdge, type SceneNode, type ScenePicture, type SceneRow, type SceneSegment } from './door-scene';

/** A picture to draw, named so that a new name plays it again while the same name only updates it. */
export interface DoorSceneSpec {
  key: string;
  compose: (width: number, height: number) => ScenePicture;
}

interface Layer {
  spec: DoorSceneSpec;
  leaving: boolean;
  /** Counts every picture asked for, so one asked again while its earlier copy recedes mounts anew and plays. */
  generation: number;
}

const LEAVING_ANIMATION = 'motionDoorStageOut';
/** The hop the still frame leaves lit, so a reduced-motion reader sees one relation walked. */
const STILL_HOP = 1;
/** Each name step's type and ink; `LABEL_TYPE` in `door-scene.ts` holds the same steps' sizes. */
const LABEL_CLASS: Record<LabelStep, string> = {
  hub: 'text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]',
  major: 'text-body text-[color:var(--color-text-secondary)]',
  minor: 'text-label text-[color:var(--color-text-tertiary)]',
};

function cssVariables(values: Record<`--${string}`, string | number>): CSSProperties {
  return values as CSSProperties;
}

/** The SVG transform that lays a line from the origin along a segment. */
function segmentTransform(segment: SceneSegment): string {
  return `translate(${segment.x.toFixed(1)} ${segment.y.toFixed(1)}) rotate(${segment.angleDeg.toFixed(2)})`;
}

/**
 * The layers after a new picture is asked for: the current one recedes while the new one builds.
 * A picture already receding keeps receding to its own end, and the one interrupted while it
 * arrived gives way to the newest, so no more than two are ever drawn.
 */
function swappedLayers(layers: readonly Layer[], spec: DoorSceneSpec, reducedMotion: boolean): Layer[] {
  const arriving = { spec, leaving: false, generation: Math.max(...layers.map((layer) => layer.generation)) + 1 };
  if (reducedMotion) return [arriving];
  const entering = layers[layers.length - 1];
  const receding = layers.find((layer) => layer.leaving && layer.spec.key !== spec.key);
  return [receding ?? { ...entering, leaving: true }, arriving];
}

/** Tracks the drawing box in real pixels; a hidden stage measures zero and composes nothing. */
function useSceneBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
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
 * The door stage's drawing: a picture that builds itself (concepts arriving, relations drawing,
 * files lighting up and handing their concepts over), then breathes while one light walks its
 * relations. A new spec key plays the new picture while the previous one recedes, so at most one
 * leaves while one arrives. Motion: `app/styles/motion-door-stage.css`.
 */
export function DoorScene({ spec }: { spec: DoorSceneSpec }) {
  const { ref: motionRef, initial } = useReadingMotion<HTMLDivElement>();
  const { ref: boxRef, box } = useSceneBox();
  const reducedMotion = usePrefersReducedMotion();
  const [layers, setLayers] = useState<Layer[]>(() => [{ spec, leaving: false, generation: 0 }]);

  const entering = layers[layers.length - 1];
  if (entering.spec.key !== spec.key) {
    setLayers(swappedLayers(layers, spec, reducedMotion));
  } else if (entering.spec.compose !== spec.compose) {
    setLayers([...layers.slice(0, -1), { ...entering, spec }]);
  }

  const dropLeaving = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.animationName !== LEAVING_ANIMATION || event.target !== event.currentTarget) return;
    setLayers((current) => current.filter((layer) => !layer.leaving));
  };

  return (
    <div
      ref={motionRef}
      aria-hidden="true"
      data-testid="door-scene"
      data-reading-motion={initial}
      className="motion-door-stage pointer-events-none absolute inset-0"
    >
      <div ref={boxRef} className="absolute inset-0">
        {box
          ? layers.map((layer) => (
              <div
                key={layer.generation}
                data-scene-layer={layer.spec.key}
                onAnimationEnd={layer.leaving ? dropLeaving : undefined}
                className={layer.leaving ? 'motion-door-stage-layer-out absolute inset-0' : 'absolute inset-0'}
              >
                <SceneLayer compose={layer.spec.compose} width={box.width} height={box.height} reducedMotion={reducedMotion} />
              </div>
            ))
          : null}
      </div>
    </div>
  );
}

/* Memoised: a swap re-renders the layer list, and the leaving picture's marks must not reconcile again. */
const SceneLayer = memo(function SceneLayer({
  compose,
  width,
  height,
  reducedMotion,
}: {
  compose: DoorSceneSpec['compose'];
  width: number;
  height: number;
  reducedMotion: boolean;
}) {
  const picture = useMemo(() => compose(width, height), [compose, width, height]);
  const byId = useMemo(() => new Map(picture.nodes.map((node) => [node.id, node])), [picture]);
  const viewBox = `0 0 ${width.toFixed(1)} ${height.toFixed(1)}`;

  return (
    <div
      /* A large picture holds still: moving it repaints every mark each frame (measured at 2560 px). */
      className={picture.arrival === 'each' ? 'door-scene-breathe absolute inset-0' : 'absolute inset-0'}
      data-scene-end={picture.end}
      style={cssVariables({ '--scene-end': picture.end, '--stage-loop-start': `calc(var(--motion-fast) * ${picture.end})` })}
    >
      <svg viewBox={viewBox} width={width} height={height} className="absolute inset-0 block overflow-visible">
        {picture.panel ? <ScenePanelRows picture={picture} /> : null}
        {reducedMotion
          ? null
          : picture.leads.map((lead) => (
              <g key={`lead-${lead.node}`} transform={segmentTransform(lead)}>
                <line className="door-scene-lead" style={cssVariables({ '--at': lead.at })} x2={lead.length.toFixed(1)} stroke="var(--door-stage-light-a50)" strokeWidth="1" strokeDasharray="3 4" strokeLinecap="round" />
              </g>
            ))}
        {picture.arrival === 'ring' ? <RingArrival picture={picture} byId={byId} /> : <EachArrival picture={picture} byId={byId} />}
      </svg>
      <SceneLight picture={picture} byId={byId} />
      {/* Above the light, each on the stage's surface, so no relation or trace runs through a name. */}
      {picture.nodes.map((node) =>
        node.label ? (
          <span
            key={`label-${node.id}`}
            className={`door-scene-label absolute -translate-x-1/2 whitespace-nowrap rounded-chip bg-[color:var(--door-stage-surface)] ${LABEL_CLASS[labelStep(node)]}`}
            style={{ ...cssVariables({ '--at': node.at + 2 }), left: `${node.x.toFixed(1)}px`, top: `${(node.y + node.halfHeight + LABEL_GAP_PX).toFixed(1)}px`, paddingInline: LABEL_PAD_PX }}
          >
            {node.label}
          </span>
        ) : null,
      )}
    </div>
  );
});

function edgePaint(edge: SceneEdge) {
  return {
    stroke: edge.tier === 'main' ? 'var(--door-stage-edge-main)' : edge.tier === 'relation' ? 'var(--door-stage-edge-relation)' : 'var(--door-stage-edge)',
    strokeWidth: edge.tier === 'main' ? 1.5 : 1,
    strokeDasharray: edge.tier === 'ghost' ? '3 4' : undefined,
    strokeLinecap: 'round' as const,
  };
}

/** Every relation drawing from its parent's end and every mark rising out of its parent, each on its own step. */
function EachArrival({ picture, byId }: { picture: ScenePicture; byId: ReadonlyMap<string, SceneNode> }) {
  return (
    <>
      {picture.edges.map((edge) => {
        const from = byId.get(edge.from);
        const to = byId.get(edge.to);
        if (!from || !to) return null;
        const segment = segmentBetween(from, to);
        return (
          <g key={`${edge.from}-${edge.to}`} transform={segmentTransform(segment)}>
            <line className="door-scene-edge" data-tier={edge.tier} style={cssVariables({ '--at': edge.at })} x2={segment.length.toFixed(1)} {...edgePaint(edge)} />
          </g>
        );
      })}
      {picture.nodes.map((node) => (
        <g key={node.id} transform={`translate(${node.x.toFixed(1)} ${node.y.toFixed(1)})`}>
          <g
            className="door-scene-node"
            data-scene-mark={node.shape}
            data-shape={node.shape}
            data-travel={node.travel || undefined}
            data-ghost={node.ghost || undefined}
            style={cssVariables({ '--at': node.at, '--from-x': `${node.fromX.toFixed(1)}px`, '--from-y': `${node.fromY.toFixed(1)}px` })}
          >
            <SceneMark node={node} />
          </g>
        </g>
      ))}
    </>
  );
}

/**
 * A large picture: one fading group per arrival step, relations under marks, so a swap starts a
 * few animations rather than one per element. O(n + e).
 */
function RingArrival({ picture, byId }: { picture: ScenePicture; byId: ReadonlyMap<string, SceneNode> }) {
  const steps = useMemo(() => {
    const byStep = new Map<number, { edges: SceneEdge[]; nodes: SceneNode[] }>();
    const stepOf = (at: number) => {
      const found = byStep.get(at) ?? { edges: [], nodes: [] };
      byStep.set(at, found);
      return found;
    };
    for (const edge of picture.edges) stepOf(edge.at).edges.push(edge);
    for (const node of picture.nodes) stepOf(node.at).nodes.push(node);
    return [...byStep.entries()].sort(([one], [other]) => one - other);
  }, [picture]);
  return (
    <>
      {steps.map(([step, { edges }]) =>
        edges.length > 0 ? (
          <g key={`edges-${step}`} className="door-scene-ring" style={cssVariables({ '--at': step })}>
            {edges.map((edge) => {
              const from = byId.get(edge.from);
              const to = byId.get(edge.to);
              if (!from || !to) return null;
              const segment = segmentBetween(from, to);
              const angle = (segment.angleDeg * Math.PI) / 180;
              return (
                <line
                  key={`${edge.from}-${edge.to}`}
                  data-tier={edge.tier}
                  x1={segment.x.toFixed(1)}
                  y1={segment.y.toFixed(1)}
                  x2={(segment.x + Math.cos(angle) * segment.length).toFixed(1)}
                  y2={(segment.y + Math.sin(angle) * segment.length).toFixed(1)}
                  {...edgePaint(edge)}
                />
              );
            })}
          </g>
        ) : null,
      )}
      {steps.map(([step, { nodes }]) =>
        nodes.length > 0 ? (
          <g key={`nodes-${step}`} className="door-scene-ring" style={cssVariables({ '--at': step })}>
            {nodes.map((node) => (
              <g key={node.id} data-scene-mark={node.shape} transform={`translate(${node.x.toFixed(1)} ${node.y.toFixed(1)})`}>
                <SceneMark node={node} />
              </g>
            ))}
          </g>
        ) : null,
      )}
    </>
  );
}

/** One concept's outline in the stage's hand, centred on (0, 0); a vacant place is dashed. */
function SceneMark({ node }: { node: SceneNode }) {
  const paint = {
    fill: node.ghost ? 'none' : 'var(--door-stage-surface)',
    stroke: node.hub ? 'var(--door-stage-ink)' : node.ghost ? 'var(--door-stage-edge-main)' : 'var(--door-stage-node)',
    strokeWidth: 1.5,
    strokeLinejoin: 'round' as const,
    strokeDasharray: node.ghost ? '3 3' : undefined,
  };
  const { halfWidth, halfHeight } = node;
  const glyph = (size: number) => (
    <g transform={`translate(${(-size / 2).toFixed(1)} ${(-size / 2).toFixed(1)})`}>
      <OrganizationTypeGlyph type={node.shape as Parameters<typeof OrganizationTypeGlyph>[0]['type']} size={size} />
    </g>
  );
  switch (node.shape) {
    case 'project':
      return (
        <>
          <polygon points={hexagonPoints(halfWidth)} {...paint} />
          <circle r={Math.max(2.2, halfWidth * 0.14)} fill={node.hub ? 'var(--door-stage-ink)' : 'var(--door-stage-node)'} />
        </>
      );
    case 'domain':
      return <rect x={-halfWidth} y={-halfHeight} width={halfWidth * 2} height={halfHeight * 2} rx={halfHeight * 0.5} {...paint} />;
    case 'capability':
      return <circle r={halfWidth} {...paint} />;
    case 'element':
      return (
        <>
          <rect x={-halfWidth} y={-halfHeight} width={halfWidth * 2} height={halfHeight * 2} rx={halfWidth * 0.33} {...paint} />
          {node.ghost ? null : <circle r={Math.max(1, halfWidth * 0.22)} fill="var(--door-stage-node)" />}
        </>
      );
    case 'unit':
    case 'role':
      return (
        <>
          <rect x={-halfWidth} y={-halfHeight} width={halfWidth * 2} height={halfHeight * 2} rx={halfWidth * 0.32} {...paint} />
          {glyph(halfWidth * 1.15)}
        </>
      );
    case 'system':
    case 'work':
      return (
        <>
          <circle r={halfWidth} {...paint} />
          {glyph(halfWidth * 1.05)}
        </>
      );
    case 'decision':
    case 'commitment':
    case 'goal':
      return (
        <>
          <polygon points={`0,${-halfHeight} ${halfWidth},0 0,${halfHeight} ${-halfWidth},0`} {...paint} />
          {glyph(halfWidth * 0.9)}
        </>
      );
    default:
      return <circle r={halfWidth} fill="var(--door-stage-surface)" stroke="var(--door-stage-edge-main)" strokeWidth={1.25} />;
  }
}

/** The folder or project a preview reads from: a panel of rows, each read row lighting up in turn. */
function ScenePanelRows({ picture }: { picture: ScenePicture }) {
  const panel = picture.panel!;
  return (
    <g className="door-scene-panel">
      <rect
        className="door-scene-row"
        style={cssVariables({ '--at': 0 })}
        x={panel.x}
        y={panel.y}
        width={panel.width}
        height={panel.height}
        rx={PANEL_GEOMETRY.radiusPx}
        fill="var(--door-pane-surface)"
        stroke="var(--color-divider)"
      />
      {picture.rows.map((row) => (
        <SceneRowLine key={row.id} row={row} panelX={panel.x} panelWidth={panel.width} rowHeight={panel.rowHeight} />
      ))}
    </g>
  );
}

const FOLDER_ICON = 'M0 -4.5 h3.5 l1.5 1.5 h5 v7.5 h-10 z';
const FILE_ICON = 'M1 -5.5 h5 l2.5 2.5 v8.5 h-7.5 z';

/** A written row is drawn in brighter ink, a row still to come dashed and dim; a read row lights up. */
function SceneRowLine({ row, panelX, panelWidth, rowHeight }: { row: SceneRow; panelX: number; panelWidth: number; rowHeight: number }) {
  const ink = row.later ? 'var(--color-text-quaternary)' : row.written ? 'var(--color-text-secondary)' : 'var(--color-text-tertiary)';
  const band = {
    x: panelX + PANEL_GEOMETRY.bandInsetPx,
    y: row.y - rowHeight / 2 + PANEL_GEOMETRY.bandGapPx,
    width: panelWidth - PANEL_GEOMETRY.bandInsetPx * 2,
    height: rowHeight - PANEL_GEOMETRY.bandGapPx * 2,
    rx: PANEL_GEOMETRY.bandRadiusPx,
  };
  return (
    <g data-scene-row={row.id} data-written={row.written || undefined} data-later={row.later || undefined}>
      {row.litAt !== null ? <rect className="door-scene-row-lit" data-read-pass={row.later || undefined} style={cssVariables({ '--at': row.litAt })} {...band} fill="var(--door-stage-light-a10)" /> : null}
      <g className="door-scene-row" style={cssVariables({ '--at': row.at })}>
        <g transform={`translate(${row.x.toFixed(1)} ${row.y.toFixed(1)})`}>
          <path
            d={row.icon === 'folder' ? FOLDER_ICON : FILE_ICON}
            fill="none"
            stroke={ink}
            strokeWidth="1.1"
            strokeLinejoin="round"
            strokeDasharray={row.later ? '2 1.5' : undefined}
          />
          <text x={PANEL_GEOMETRY.iconPx} y="0" dominantBaseline="central" className="font-mono text-label" fill={ink}>
            {row.text}
          </text>
        </g>
        {row.note ? (
          <text x={panelX + panelWidth - PANEL_GEOMETRY.insetPx} y={row.y} dominantBaseline="central" textAnchor="end" className="text-label" fill="var(--color-text-quaternary)">
            {row.note}
          </text>
        ) : null}
      </g>
    </g>
  );
}

/** The ambient light: one walker on the drawn relations and the hub's halo, from the door stage's loop. */
function SceneLight({ picture, byId }: { picture: ScenePicture; byId: ReadonlyMap<string, SceneNode> }) {
  const id = useId();
  const hops = useMemo(() => {
    const out: (SceneSegment & { to: SceneNode })[] = [];
    for (let index = 1; index < picture.tour.length; index += 1) {
      const from = byId.get(picture.tour[index - 1]);
      const to = byId.get(picture.tour[index]);
      if (from && to) out.push({ ...segmentBetween(from, to), to });
    }
    return out;
  }, [picture, byId]);
  const hub = picture.nodes.find((node) => node.hub) ?? null;
  if (hops.length === 0) return null;
  const haloId = `${id}-halo`;
  const sparkId = `${id}-spark`;
  const tailId = `${id}-tail`;
  return (
    <svg viewBox={`0 0 ${picture.width} ${picture.height}`} width={picture.width} height={picture.height} className="motion-door-stage-light absolute inset-0 block" fill="none">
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
        <g transform={`translate(${hub.x.toFixed(1)} ${hub.y.toFixed(1)})`}>
          {/* The glow lights once its hub has landed, with the hub's name, never ahead of it. */}
          <g className="door-scene-label" style={cssVariables({ '--at': hub.at + 2 })}>
            <circle className="motion-door-stage-halo" r={(hub.halfWidth * 3).toFixed(1)} fill={`url(#${haloId})`} />
          </g>
        </g>
      ) : null}
      {hops.map((hop, index) => (
        <g key={`trace-${index}`} transform={segmentTransform(hop)}>
          <line
            className="motion-door-stage-trace"
            data-stage-still={index === STILL_HOP ? '' : undefined}
            style={cssVariables({ '--reading-hop': index })}
            x2={hop.length.toFixed(1)}
            stroke="var(--door-stage-ink)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>
      ))}
      {hops.map((hop, index) => (
        <g key={`ring-${index}`} transform={`translate(${hop.to.x.toFixed(1)} ${hop.to.y.toFixed(1)})`}>
          <circle className="motion-door-stage-ring" style={cssVariables({ '--reading-hop': index })} r={(Math.max(hop.to.halfWidth, hop.to.halfHeight) * 1.15 + 3).toFixed(1)} stroke="var(--door-stage-ink)" strokeWidth="1" />
        </g>
      ))}
      {hops.map((hop, index) => (
        <g key={`pulse-${index}`} transform={segmentTransform(hop)}>
          <g className="motion-door-stage-pulse" style={cssVariables({ '--reading-hop': index, '--reading-run': `${hop.length.toFixed(1)}px` })}>
            <rect x="-18" y="-1" width="18" height="2" rx="1" fill={`url(#${tailId})`} />
            <circle r={(8 * picture.scale).toFixed(1)} fill={`url(#${sparkId})`} />
            <circle r="2" fill="var(--door-stage-ink)" />
          </g>
        </g>
      ))}
    </svg>
  );
}
