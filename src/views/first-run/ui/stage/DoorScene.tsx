import { memo, useEffect, useId, useMemo, useRef, useState, type AnimationEvent, type CSSProperties } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { hexagonPoints } from '@/shared/ui/marks/ontology-reading/reading-constellation';
import { useReadingMotion } from '@/shared/ui/marks/ontology-reading/use-reading-motion';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';

import { segmentBetween, type SceneNode, type ScenePicture, type SceneRow, type SceneSegment } from './door-scene';

/** A picture to draw, named so that a new name plays it again while the same name only updates it. */
export interface DoorSceneSpec {
  key: string;
  compose: (width: number, height: number) => ScenePicture;
}

interface Layer {
  spec: DoorSceneSpec;
  leaving: boolean;
}

const LEAVING_ANIMATION = 'motionDoorStageOut';
/** The hop the still frame leaves lit, so a reduced-motion reader sees one relation walked. */
const STILL_HOP = 1;
/** A name's box starts this far below its mark's outline. */
const LABEL_GAP_PX = 3;

function vars(values: Record<`--${string}`, string | number>): CSSProperties {
  return values as CSSProperties;
}

function placed(segment: SceneSegment): string {
  return `translate(${segment.x.toFixed(1)} ${segment.y.toFixed(1)}) rotate(${segment.angleDeg.toFixed(2)})`;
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
  const [layers, setLayers] = useState<Layer[]>(() => [{ spec, leaving: false }]);

  const entering = layers[layers.length - 1];
  if (entering.spec.key !== spec.key) {
    setLayers([...(reducedMotion ? [] : [{ ...entering, leaving: true }]), { spec, leaving: false }]);
  } else if (entering.spec.compose !== spec.compose) {
    setLayers([...layers.slice(0, -1), { spec, leaving: false }]);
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
                key={layer.spec.key}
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
  const rowById = useMemo(() => new Map(picture.rows.map((row) => [row.id, row])), [picture]);

  return (
    <div
      className="door-scene-breathe absolute inset-0"
      data-scene-end={picture.end}
      style={vars({ '--scene-end': picture.end, '--stage-loop-start': `calc(var(--motion-fast) * ${picture.end})` })}
    >
      <svg viewBox={viewBox} width={width} height={height} className="absolute inset-0 block overflow-visible">
        {picture.panel ? <ScenePanelRows picture={picture} /> : null}
        {reducedMotion
          ? null
          : picture.leads.map((lead) => {
              const row = rowById.get(lead.row);
              const target = byId.get(lead.node);
              if (!row || !target || !picture.panel) return null;
              const start = { x: picture.panel.x + picture.panel.width - 12, y: row.y };
              const angle = Math.atan2(target.y - start.y, target.x - start.x);
              const length = Math.hypot(target.x - start.x, target.y - start.y) - target.halfWidth - 4;
              return (
                <g key={`lead-${lead.node}`} transform={`translate(${start.x.toFixed(1)} ${start.y.toFixed(1)}) rotate(${((angle * 180) / Math.PI).toFixed(2)})`}>
                  <line className="door-scene-lead" style={vars({ '--at': lead.at })} x2={Math.max(0, length).toFixed(1)} stroke="var(--door-stage-light-a50)" strokeWidth="1" strokeDasharray="3 4" strokeLinecap="round" />
                </g>
              );
            })}
        {picture.edges.map((edge) => {
          const from = byId.get(edge.from);
          const to = byId.get(edge.to);
          if (!from || !to) return null;
          const segment = segmentBetween(from, to);
          return (
            <g key={`${edge.from}-${edge.to}`} transform={placed(segment)}>
              <line
                className="door-scene-edge"
                data-tier={edge.tier}
                style={vars({ '--at': edge.at })}
                x2={segment.length.toFixed(1)}
                stroke={edge.tier === 'main' ? 'var(--door-stage-edge-main)' : edge.tier === 'relation' ? 'var(--door-stage-edge-relation)' : 'var(--door-stage-edge)'}
                strokeWidth={edge.tier === 'main' ? 1.5 : 1}
                strokeDasharray={edge.tier === 'ghost' ? '3 4' : undefined}
                strokeLinecap="round"
              />
            </g>
          );
        })}
        {picture.nodes.map((node) => (
          <g key={node.id} transform={`translate(${node.x.toFixed(1)} ${node.y.toFixed(1)})`}>
            <g
              className="door-scene-node"
              data-shape={node.shape}
              data-travel={node.travel || undefined}
              data-ghost={node.ghost || undefined}
              style={vars({ '--at': node.at, '--from-x': `${node.fromX.toFixed(1)}px`, '--from-y': `${node.fromY.toFixed(1)}px` })}
            >
              <SceneMark node={node} />
            </g>
          </g>
        ))}
      </svg>
      <SceneLight picture={picture} byId={byId} />
      {/* Above the light, each on the stage's surface, so no relation or trace runs through a name. */}
      {picture.nodes.map((node) =>
        node.label ? (
          <span
            key={`label-${node.id}`}
            className={`door-scene-label absolute -translate-x-1/2 whitespace-nowrap rounded-chip bg-[color:var(--door-stage-surface)] px-1 ${node.hub ? 'text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]' : node.shape === 'domain' || node.shape === 'unit' ? 'text-body text-[color:var(--color-text-secondary)]' : 'text-label text-[color:var(--color-text-tertiary)]'}`}
            style={{ ...vars({ '--at': node.at + 2 }), left: `${node.x.toFixed(1)}px`, top: `${(node.y + node.halfHeight + LABEL_GAP_PX).toFixed(1)}px` }}
          >
            {node.label}
          </span>
        ) : null,
      )}
    </div>
  );
});

/** One concept's outline in the stage's hand, centred on (0, 0); a vacant place is dashed. */
function SceneMark({ node }: { node: SceneNode }) {
  const paint = {
    fill: node.ghost ? 'none' : 'var(--door-stage-surface)',
    stroke: node.hub ? 'var(--door-stage-ink)' : node.ghost ? 'var(--door-stage-edge-main)' : 'var(--door-stage-node)',
    strokeWidth: 1.5,
    strokeLinejoin: 'round' as const,
    strokeDasharray: node.ghost ? '3 3' : undefined,
  };
  const { halfWidth: w, halfHeight: h } = node;
  const glyph = (size: number) => (
    <g transform={`translate(${(-size / 2).toFixed(1)} ${(-size / 2).toFixed(1)})`}>
      <OrganizationTypeGlyph type={node.shape as Parameters<typeof OrganizationTypeGlyph>[0]['type']} size={size} />
    </g>
  );
  switch (node.shape) {
    case 'project':
      return (
        <>
          <polygon points={hexagonPoints(w)} {...paint} />
          <circle r={Math.max(2.2, w * 0.14)} fill={node.hub ? 'var(--door-stage-ink)' : 'var(--door-stage-node)'} />
        </>
      );
    case 'domain':
      return <rect x={-w} y={-h} width={w * 2} height={h * 2} rx={h * 0.5} {...paint} />;
    case 'capability':
      return <circle r={w} {...paint} />;
    case 'element':
      return (
        <>
          <rect x={-w} y={-h} width={w * 2} height={h * 2} rx={w * 0.33} {...paint} />
          {node.ghost ? null : <circle r={Math.max(1, w * 0.22)} fill="var(--door-stage-node)" />}
        </>
      );
    case 'unit':
    case 'role':
      return (
        <>
          <rect x={-w} y={-h} width={w * 2} height={h * 2} rx={w * 0.32} {...paint} />
          {glyph(w * 1.15)}
        </>
      );
    case 'system':
    case 'work':
      return (
        <>
          <circle r={w} {...paint} />
          {glyph(w * 1.05)}
        </>
      );
    case 'decision':
    case 'commitment':
    case 'goal':
      return (
        <>
          <polygon points={`0,${-h} ${w},0 0,${h} ${-w},0`} {...paint} />
          {glyph(w * 0.9)}
        </>
      );
    default:
      return <circle r={w} fill="var(--door-stage-surface)" stroke="var(--door-stage-edge-main)" strokeWidth={1.25} />;
  }
}

/** The folder or project a preview reads from: a panel of rows, each read row lighting up in turn. */
function ScenePanelRows({ picture }: { picture: ScenePicture }) {
  const panel = picture.panel!;
  return (
    <g>
      <rect
        className="door-scene-row"
        style={vars({ '--at': 0 })}
        x={panel.x}
        y={panel.y}
        width={panel.width}
        height={panel.height}
        rx="10"
        fill="var(--door-pane-surface)"
        stroke="var(--color-divider)"
      />
      {picture.rows.map((row) => (
        <SceneRowLine key={row.id} row={row} panelX={panel.x} panelWidth={panel.width} rowHeight={panel.rowHeight} />
      ))}
    </g>
  );
}

function SceneRowLine({ row, panelX, panelWidth, rowHeight }: { row: SceneRow; panelX: number; panelWidth: number; rowHeight: number }) {
  const ink = row.written ? 'var(--color-text-secondary)' : 'var(--color-text-tertiary)';
  return (
    <g data-scene-row={row.id} data-written={row.written || undefined}>
      {row.litAt !== null ? (
        <rect
          className="door-scene-row-lit"
          style={vars({ '--at': row.litAt })}
          x={panelX + 6}
          y={row.y - rowHeight / 2 + 2}
          width={panelWidth - 12}
          height={rowHeight - 4}
          rx="5"
          fill="var(--door-stage-light-a10)"
        />
      ) : null}
      <g className="door-scene-row" style={vars({ '--at': row.at })}>
        <g transform={`translate(${row.x.toFixed(1)} ${row.y.toFixed(1)})`}>
          {row.icon === 'folder' ? (
            <path d="M0 -4.5 h3.5 l1.5 1.5 h5 v7.5 h-10 z" fill="none" stroke={ink} strokeWidth="1.1" strokeLinejoin="round" />
          ) : (
            <path d="M1 -5.5 h5 l2.5 2.5 v8.5 h-7.5 z" fill="none" stroke={ink} strokeWidth="1.1" strokeLinejoin="round" />
          )}
          <text x="16" y="0" dominantBaseline="central" className="font-mono text-label" fill={ink}>
            {row.text}
          </text>
        </g>
        {row.written ? <circle cx={panelX + panelWidth - 14} cy={row.y} r="2" fill="var(--door-stage-light-a50)" /> : null}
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
          <circle className="motion-door-stage-halo" r={(hub.halfWidth * 3).toFixed(1)} fill={`url(#${haloId})`} />
        </g>
      ) : null}
      {hops.map((hop, index) => (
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
      {hops.map((hop, index) => (
        <g key={`ring-${index}`} transform={`translate(${hop.to.x.toFixed(1)} ${hop.to.y.toFixed(1)})`}>
          <circle className="motion-door-stage-ring" style={vars({ '--reading-hop': index })} r={(Math.max(hop.to.halfWidth, hop.to.halfHeight) * 1.15 + 3).toFixed(1)} stroke="var(--door-stage-ink)" strokeWidth="1" />
        </g>
      ))}
      {hops.map((hop, index) => (
        <g key={`pulse-${index}`} transform={placed(hop)}>
          <g className="motion-door-stage-pulse" style={vars({ '--reading-hop': index, '--reading-run': `${hop.length.toFixed(1)}px` })}>
            <rect x="-18" y="-1" width="18" height="2" rx="1" fill={`url(#${tailId})`} />
            <circle r={(8 * picture.scale).toFixed(1)} fill={`url(#${sparkId})`} />
            <circle r="2" fill="var(--door-stage-ink)" />
          </g>
        </g>
      ))}
    </svg>
  );
}
