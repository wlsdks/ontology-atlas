import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type AnimationEvent, type CSSProperties } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { hexagonPoints } from '@/shared/ui/marks/ontology-reading/reading-constellation';
import { useReadingMotion } from '@/shared/ui/marks/ontology-reading/use-reading-motion';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';

import { LABEL_PAD_PX, labelBox, LIGHT_GLOW_PX, labelStep, namesOverRelations, PANEL_GEOMETRY, segmentBetween, type LabelStep, type SceneBridge, type SceneEdge, type SceneIsland, type SceneNode, type ScenePicture, type SceneRow, type SceneSegment } from './door-scene';
import { holdFor } from '@/shared/lib/scheduling/delays';

/** A picture to draw, named so that a new name plays it again while the same name only updates it. */
export interface DoorSceneSpec {
  key: string;
  compose: (width: number, height: number) => ScenePicture;
  /**
   * A swap to or from this picture drops the other at once: its caption and the pane beside it
   * change in one frame, so no earlier picture may stay drawn under the new caption.
   */
  cut?: boolean;
}

/**
 * How a picture leaves: `recede` dims and settles back, `contract` draws each island back into the
 * hub, `fade` crossfades a picture cut off before it had grown (or any picture under reduced motion).
 */
type Leaving = 'recede' | 'contract' | 'fade';

interface Layer {
  spec: DoorSceneSpec;
  leaving: Leaving | null;
  /** Counts every picture asked for, so one asked again while its earlier copy recedes mounts anew and plays. */
  generation: number;
  /** Past its first `--motion-fast`: interrupted after that, it is drawn back rather than cut off. */
  grown: boolean;
  /** Whether its picture is a folder's islands, read once it is composed. */
  islands: boolean;
}

/** The leaving animations, one per way of leaving; a layer is dropped when its own ends. */
const LEAVING_ANIMATIONS = new Set(['motionDoorStageOut', 'motionDoorIslandsOut', 'motionDoorStageFadeOut']);
/** A picture younger than this is cut off and crossfaded rather than drawn back: `--motion-fast`. */
const CUT_OFF_MS = 120;
/** At most this many pictures leave at once; an older one is dropped as a newer one starts leaving. */
const MAX_LEAVING = 2;
/** The hop the still frame leaves lit, so a reduced-motion reader sees one relation walked. */
const STILL_HOP = 1;
/** An example's halo at rest: the reading light's own rest size and brightness, which it never swells past. */
const WALK_HALO_SHARE = 0.9;
const WALK_HALO_OPACITY = 0.55;
/** Each name step's type and ink; `LABEL_TYPE` in `door-scene.ts` holds the same steps' sizes. */
const LABEL_CLASS: Record<LabelStep, string> = {
  hub: 'text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]',
  major: 'text-body text-[color:var(--color-text-secondary)]',
  minor: 'text-label text-[color:var(--color-text-tertiary)]',
  job: 'text-title leading-title text-[color:var(--color-text-primary)]',
  place: 'text-body text-[color:var(--color-text-secondary)]',
  disc: 'text-body leading-[18px] text-[color:var(--color-text-secondary)]',
};
/** The rest of the jobs, as a number, stands quieter than a name. */
const MORE_CLASS = 'text-body text-[color:var(--color-text-tertiary)]';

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
 * arrived gives way to the newest, so no more than three are ever drawn: two leaving, one arriving.
 * A swap to or from a `cut` picture draws the new one alone.
 */
function swappedLayers(layers: readonly Layer[], spec: DoorSceneSpec, reducedMotion: boolean): Layer[] {
  const arriving: Layer = { spec, leaving: null, generation: Math.max(...layers.map((layer) => layer.generation)) + 1, grown: false, islands: false };
  const entering = layers[layers.length - 1];
  if (spec.cut || entering.spec.cut) return [arriving];
  const leaving: Leaving = reducedMotion || !entering.grown ? 'fade' : entering.islands ? 'contract' : 'recede';
  const stillLeaving = layers.filter((layer) => layer.leaving !== null && layer.spec.key !== spec.key).slice(-(MAX_LEAVING - 1));
  return [...stillLeaving, { ...entering, leaving }, arriving];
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
 * files lighting up and handing their concepts over), then one light walks its
 * relations once, and rests. A new spec key plays the new picture while the previous one
 * recedes, so at most two leave while one arrives. Motion: `app/styles/motion-door-stage.css`.
 */
export function DoorScene({ spec: asked }: { spec: DoorSceneSpec }) {
  /* The click that opens a starter's step commits its own panel first; the picture's marks, names
     and their styles follow in a deferred render React yields before, so the click is answered first. */
  const spec = useDeferredValue(asked);
  const { ref: motionRef, initial } = useReadingMotion<HTMLDivElement>();
  const { ref: boxRef, box } = useSceneBox();
  const reducedMotion = usePrefersReducedMotion();
  const [layers, setLayers] = useState<Layer[]>(() => [{ spec, leaving: null, generation: 0, grown: true, islands: false }]);

  const entering = layers[layers.length - 1];
  if (entering.spec.key !== spec.key) {
    setLayers(swappedLayers(layers, spec, reducedMotion));
  } else if (entering.spec.compose !== spec.compose) {
    setLayers([...layers.slice(0, -1), { ...entering, spec }]);
  }

  const dropLeaving = (generation: number) => (event: AnimationEvent<HTMLDivElement>) => {
    if (!LEAVING_ANIMATIONS.has(event.animationName) || event.target !== event.currentTarget) return;
    setLayers((current) => current.filter((layer) => layer.generation !== generation));
  };
  useEffect(() => {
    if (entering.grown) return undefined;
    const timer = holdFor(() => {
      setLayers((current) => current.map((layer) => (layer.generation === entering.generation ? { ...layer, grown: true } : layer)));
    }, CUT_OFF_MS);
    return () => timer?.();
  }, [entering.generation, entering.grown]);
  /* The arriving layer says once whether it drew islands, so its exit can draw them back in. Stable, so the memoised layers do not redraw on a swap. */
  const markIslands = useCallback((generation: number, islands: boolean) => {
    setLayers((current) => (current.some((layer) => layer.generation === generation && layer.islands !== islands) ? current.map((layer) => (layer.generation === generation ? { ...layer, islands } : layer)) : current));
  }, []);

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
                data-leaving={layer.leaving ?? undefined}
                onAnimationEnd={layer.leaving ? dropLeaving(layer.generation) : undefined}
                className={layer.leaving ? 'motion-door-stage-layer-out absolute inset-0' : 'absolute inset-0'}
              >
                <SceneLayer compose={layer.spec.compose} width={box.width} height={box.height} reducedMotion={reducedMotion} generation={layer.generation} onIslands={markIslands} />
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
  generation,
  onIslands,
}: {
  compose: DoorSceneSpec['compose'];
  width: number;
  height: number;
  reducedMotion: boolean;
  generation: number;
  onIslands: (generation: number, islands: boolean) => void;
}) {
  const picture = useMemo(() => compose(width, height), [compose, width, height]);
  const byId = useMemo(() => new Map(picture.nodes.map((node) => [node.id, node])), [picture]);
  const plated = useMemo(() => namesOverRelations(picture), [picture]);
  const viewBox = `0 0 ${width.toFixed(1)} ${height.toFixed(1)}`;
  const islands = picture.islands !== null;
  useEffect(() => onIslands(generation, islands), [onIslands, generation, islands]);

  return (
    <div
      className="absolute inset-0"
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
        {picture.arrival === 'islands' ? <IslandArrival picture={picture} byId={byId} /> : picture.arrival === 'ring' ? <RingArrival picture={picture} byId={byId} /> : <EachArrival picture={picture} byId={byId} />}
      </svg>
      {picture.pathAt === undefined ? <SceneLight picture={picture} byId={byId} /> : <PathWalk picture={picture} byId={byId} />}
      {picture.islands ? <IslandNames picture={picture} /> : null}
      {/*
        Above the light. A name a relation runs under is set on the stage's surface, so the line
        stops at it; any other has no plate, so none shows as a box against the hub's halo.
      */}
      {picture.nodes.map((node) => {
        const box = labelBox(node);
        return box ? (
          <span
            key={`label-${node.id}`}
            data-scene-label={node.id}
            data-plated={plated.has(node.id) || undefined}
            title={node.labelRoom === undefined ? undefined : node.label ?? undefined}
            className={`door-scene-label absolute whitespace-nowrap rounded-chip ${plated.has(node.id) ? 'bg-[color:var(--door-stage-surface)]' : ''} ${node.labelSide === 'right' || node.labelSide === 'left' ? '' : '-translate-x-1/2'} ${node.shape === 'more' ? MORE_CLASS : LABEL_CLASS[labelStep(node)]} ${node.labelRoom === undefined ? '' : 'pointer-events-auto'}`}
            style={{ ...cssVariables({ '--at': node.labelAt ?? node.at + 2 }), left: `${(node.labelSide === 'right' || node.labelSide === 'left' ? box.left : node.x).toFixed(1)}px`, top: `${box.top.toFixed(1)}px`, paddingInline: LABEL_PAD_PX }}
          >
            {node.labelRoom === undefined ? node.label : <span className="block truncate" style={{ maxWidth: node.labelRoom }}>{node.label}</span>}
            {node.count === undefined ? null : <span className="ml-1.5 text-label tabular-nums text-[color:var(--color-text-quaternary)]">{node.count}</span>}
            {node.note ? <span className="absolute top-full mt-1 truncate text-[color:var(--color-text-tertiary)]" style={{ left: LABEL_PAD_PX, maxWidth: node.labelRoom }}>{node.note}</span> : null}
          </span>
        ) : null;
      })}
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

function SceneLine({ edge, byId }: { edge: Pick<SceneEdge, 'from' | 'to' | 'tier'>; byId: ReadonlyMap<string, SceneNode> }) {
  const from = byId.get(edge.from);
  const to = byId.get(edge.to);
  if (!from || !to) return null;
  const segment = segmentBetween(from, to);
  if (segment.length <= 0) return null;
  const angle = (segment.angleDeg * Math.PI) / 180;
  return (
    <line
      data-tier={edge.tier}
      x1={segment.x.toFixed(1)}
      y1={segment.y.toFixed(1)}
      x2={(segment.x + Math.cos(angle) * segment.length).toFixed(1)}
      y2={(segment.y + Math.sin(angle) * segment.length).toFixed(1)}
      {...edgePaint(edge as SceneEdge)}
    />
  );
}

/** A mark set at its place, inside the group its bloom moves; leaving, it rides its island's contraction. */
function IslandMember({ node }: { node: SceneNode }) {
  const travel = cssVariables({ '--at': node.at, '--from-x': `${node.fromX.toFixed(1)}px`, '--from-y': `${node.fromY.toFixed(1)}px` });
  return (
    <g transform={`translate(${node.x.toFixed(1)} ${node.y.toFixed(1)})`}>
      <g className="door-island-member-in" data-scene-mark={node.shape} style={travel}>
        <SceneMark node={node} />
      </g>
    </g>
  );
}

/**
 * A folder's islands: each disc with its domain and members travels out of the hub, the members
 * bloom out of their domain in spiral order, and the bridges, spokes, relations, specks and names
 * fade in last. Leaving, each island shrinks into its domain mark as it draws into the hub, which
 * never moves: one animation per island, not per member. O(n + e) elements, CSS alone.
 */
function IslandArrival({ picture, byId }: { picture: ScenePicture; byId: ReadonlyMap<string, SceneNode> }) {
  const { islands, bridges, lateAt, alert } = picture.islands!;
  const hub = picture.nodes.find((node) => node.hub) ?? null;
  const late = cssVariables({ '--at': lateAt });
  return (
    <>
      <g className="door-island-late" style={late}>
        <IslandBridges bridges={bridges.filter((bridge) => !bridge.straight)} />
        {picture.edges.map((edge) => (
          <SceneLine key={`${edge.from}-${edge.to}`} edge={edge} byId={byId} />
        ))}
      </g>
      {islands.map((island) => (
        <IslandDisc key={island.id} island={island} byId={byId} late={late} />
      ))}
      {/* Over the grounds, so a bridge visibly enters both discs instead of reading as a stray dash. */}
      <g className="door-island-late" style={late}>
        <IslandBridges bridges={bridges.filter((bridge) => bridge.straight)} />
      </g>
      {hub ? (
        <g transform={`translate(${hub.x.toFixed(1)} ${hub.y.toFixed(1)})`}>
          <g className="door-island-hub" data-scene-mark={hub.shape}>
            <SceneMark node={hub} />
          </g>
        </g>
      ) : null}
      {alert ? <circle data-scene-alert="" cx={alert.x.toFixed(1)} cy={alert.y.toFixed(1)} r={4.5 * picture.scale} fill="var(--color-status-warning)" stroke="var(--door-stage-surface)" strokeWidth="2" /> : null}
    </>
  );
}

function IslandBridges({ bridges }: { bridges: readonly SceneBridge[] }) {
  return bridges.map((bridge) => (
    <path
      key={bridge.id}
      data-bridge={bridge.straight ? 'straight' : 'curve'}
      d={bridge.path}
      fill="none"
      stroke={bridge.straight ? 'var(--door-stage-edge-main)' : 'var(--door-stage-edge)'}
      strokeWidth={bridge.width.toFixed(2)}
      strokeLinecap="round"
    />
  ));
}

function IslandDisc({ island, byId, late }: { island: SceneIsland; byId: ReadonlyMap<string, SceneNode>; late: CSSProperties }) {
  const domain = island.domain ? byId.get(island.domain) : undefined;
  const home = cssVariables({ '--from-x': `${island.fromX.toFixed(1)}px`, '--from-y': `${island.fromY.toFixed(1)}px` });
  return (
    <g className="door-island-out" data-island={island.id} style={home}>
      <g className="door-island-in" style={home}>
        <circle
          cx={island.x.toFixed(1)}
          cy={island.y.toFixed(1)}
          r={island.radius.toFixed(1)}
          fill={island.ghost ? 'none' : 'var(--color-overlay-1)'}
          stroke={island.ghost ? 'var(--door-stage-edge)' : 'none'}
          strokeDasharray={island.ghost ? '3 4' : undefined}
        />
        {island.specks || island.relations.length > 0 ? (
          <g className="door-island-late" style={late}>
            {island.specks ? <path d={island.specks} fill="var(--color-text-quaternary)" opacity="0.55" /> : null}
            {island.relations.map((relation) => (
              <SceneLine key={`${relation.from}-${relation.to}`} edge={{ ...relation, tier: 'relation' }} byId={byId} />
            ))}
          </g>
        ) : null}
        {domain ? (
          <g transform={`translate(${domain.x.toFixed(1)} ${domain.y.toFixed(1)})`} data-scene-mark="domain">
            <SceneMark node={domain} />
          </g>
        ) : null}
        {island.bands
          ? island.bands.map((band) => (
              /* A band blooms where it stands, out of its domain; the island's own travel offset is not inherited. */
              <g key={band.at} className="door-island-member-in" style={cssVariables({ '--at': band.at, '--from-x': '0px', '--from-y': '0px' })}>
                {band.members.map((id) => {
                  const node = byId.get(id);
                  return node ? (
                    <g key={id} transform={`translate(${node.x.toFixed(1)} ${node.y.toFixed(1)})`} data-scene-mark={node.shape}>
                      <SceneMark node={node} />
                    </g>
                  ) : null;
                })}
              </g>
            ))
          : island.members.map((id) => {
              const node = byId.get(id);
              return node ? <IslandMember key={id} node={node} /> : null;
            })}
      </g>
    </g>
  );
}

/** Each island's name and total beside its disc, and the line under a hub not reached. */
function IslandNames({ picture }: { picture: ScenePicture }) {
  const { names, lateAt, note } = picture.islands!;
  const late = cssVariables({ '--at': lateAt });
  return (
    <>
      {names.map((name) => (
        <span
          key={name.id}
          data-island-name=""
          title={name.text === name.label ? undefined : name.label}
          className="door-island-late absolute whitespace-nowrap text-body leading-[18px] text-[color:var(--color-text-secondary)]"
          style={{ ...late, left: `${name.box.left.toFixed(1)}px`, top: `${name.box.top.toFixed(1)}px`, height: `${(name.box.bottom - name.box.top).toFixed(1)}px` }}
        >
          {name.text}
          <span className="ml-1.5 text-label tabular-nums text-[color:var(--color-text-quaternary)]">{name.total}</span>
        </span>
      ))}
      {note ? (
        <span
          data-scene-note=""
          className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-body text-[color:var(--color-amber-source-text-a85)]"
          style={{ left: `${note.x.toFixed(1)}px`, top: `${note.y.toFixed(1)}px` }}
        >
          {note.text}
        </span>
      ) : null}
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
          {node.ground === undefined ? null : <circle r={node.ground.toFixed(1)} fill="var(--color-overlay-1)" />}
          <polygon points={hexagonPoints(halfWidth)} {...paint} />
          <circle r={Math.max(2.2, halfWidth * 0.14)} fill={node.hub ? 'var(--door-stage-ink)' : 'var(--door-stage-node)'} />
        </>
      );
    case 'domain':
      return <rect x={-halfWidth} y={-halfHeight} width={halfWidth * 2} height={halfHeight * 2} rx={halfHeight * 0.5} {...paint} stroke={node.ghost ? paint.stroke : 'var(--color-text-secondary)'} />;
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
    case 'speck':
      return <circle r={halfWidth} fill="var(--door-stage-node)" />;
    case 'job':
      return node.ghost ? <circle r={halfWidth} {...paint} /> : <circle r={halfWidth} fill="var(--color-text-secondary)" />;
    case 'more':
      return null;
    case 'documents':
      return (
        <>
          <circle r={halfWidth.toFixed(1)} fill="var(--color-overlay-1)" />
          <path d={node.dots?.path} {...(node.dots?.filled ? { fill: 'var(--color-text-quaternary)' } : { fill: 'none', stroke: 'var(--door-stage-node)', strokeWidth: 1.5 })} />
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
    <svg viewBox={`0 0 ${picture.width} ${picture.height}`} width={picture.width} height={picture.height} className="motion-door-stage-light absolute inset-0 block overflow-visible" fill="none">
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
            <circle r={(LIGHT_GLOW_PX * picture.scale).toFixed(1)} fill={`url(#${sparkId})`} />
            <circle r="2" fill="var(--door-stage-ink)" />
          </g>
        </g>
      ))}
    </svg>
  );
}

/**
 * An example's light: it walks the order its data defines (`tour`) once, one relation per
 * `--motion-slow` from `pathAt`, a trace drawing behind it and fading over `--motion-expressive`;
 * then the picture rests. No ring at a stop and no swell at the hub: the walk claims only the
 * order. A halo marks the hub only where the walk sets out from it. Motion: `.door-scene-walk-*`
 * in `app/styles/motion-door-stage.css`.
 */
function PathWalk({ picture, byId }: { picture: ScenePicture; byId: ReadonlyMap<string, SceneNode> }) {
  const id = useId();
  const hops = useMemo(() => {
    const out: SceneSegment[] = [];
    for (let index = 1; index < picture.tour.length; index += 1) {
      const from = byId.get(picture.tour[index - 1]);
      const to = byId.get(picture.tour[index]);
      if (from && to) out.push(segmentBetween(from, to));
    }
    return out;
  }, [picture, byId]);
  if (hops.length === 0) return null;
  const source = byId.get(picture.tour[0]);
  const haloId = `${id}-halo`;
  const sparkId = `${id}-spark`;
  const tailId = `${id}-tail`;
  const edgeOf = (index: number) => (hops.length === 1 ? 'only' : index === 0 ? 'first' : index === hops.length - 1 ? 'last' : undefined);
  return (
    <svg
      viewBox={`0 0 ${picture.width} ${picture.height}`}
      width={picture.width}
      height={picture.height}
      className="absolute inset-0 block overflow-visible"
      fill="none"
      data-scene-walk=""
      style={cssVariables({ '--walk-at': picture.pathAt ?? picture.end })}
    >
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
      {source?.hub ? (
        <g transform={`translate(${source.x.toFixed(1)} ${source.y.toFixed(1)})`}>
          <g className="door-scene-label" style={cssVariables({ '--at': source.at + 2 })}>
            <circle data-walk-halo="" r={(source.halfWidth * 3 * WALK_HALO_SHARE).toFixed(1)} fill={`url(#${haloId})`} opacity={WALK_HALO_OPACITY} />
          </g>
        </g>
      ) : null}
      {hops.map((hop, index) => (
        <g key={`trace-${index}`} transform={segmentTransform(hop)}>
          <line className="door-scene-walk-trace" style={cssVariables({ '--walk-hop': index })} x2={hop.length.toFixed(1)} stroke="var(--door-stage-ink)" strokeWidth="1.5" strokeLinecap="round" />
        </g>
      ))}
      {hops.map((hop, index) => (
        <g key={`spark-${index}`} transform={segmentTransform(hop)}>
          <g className="door-scene-walk-travel" style={cssVariables({ '--walk-hop': index, '--walk-run': `${hop.length.toFixed(1)}px` })}>
            <g className="door-scene-walk-spark" data-walk-spark={index} data-walk-edge={edgeOf(index)} style={cssVariables({ '--walk-hop': index })}>
              <rect x="-18" y="-1" width="18" height="2" rx="1" fill={`url(#${tailId})`} />
              <circle r={(LIGHT_GLOW_PX * picture.scale).toFixed(1)} fill={`url(#${sparkId})`} />
              <circle r="2" fill="var(--door-stage-ink)" />
            </g>
          </g>
        </g>
      ))}
    </svg>
  );
}
