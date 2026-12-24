import type { NeuralLabels } from "../frame-draw/neural/paint-neural";
import type {
  CanvasBackground,
  GlyphSet,
} from "@/shared/lib/preferences/canvas-appearance-preferences";
import type { ExpandPreference } from "@/shared/lib/preferences/expand-preferences";
import type { FootprintPreference } from "@/shared/lib/preferences/footprint-preferences";
import type { MapNavigationSpeed } from "@/shared/lib/preferences/map-navigation-speed-preferences";
import type { RefObject } from "react";
import type { FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";
import type { RadialLayoutSource } from "../../model/layout/layout";
import type { MapModelSource } from "../../model/map-model";
import type { DialFrameSummary } from "../../dial/frame/frame";
import type { DialEvidence, DialLabels } from "../../dial/dial-shapes";
import type { TopologyMapLensKind } from "../../model/visibility/path-lens";
import type { MapLensMark, MapLensView } from "../frame-draw/lens/lens-view";
import type { NeuralImpact } from "../../model/dome-view/neural/impact-spread";
import type { ArrivalMotion } from "../../flat-graph/arrival/arrival-motion";
import type { AgentMotion } from "../../flat-graph/agent/agent-motion";
import type { SelectionSource } from "../../model/camera/flat-selection-camera";
import { type TierRevealConfig, type ZoomTier } from "../../model/visibility/tier-visibility";
import type { ClusterBarLabels } from "../../render/cluster-chips/control-placement";
import type { HoverAvoidRect } from "../input/topology-pointer-types";
import type { ArrangeFailure } from "../world/lifecycle/use-topology-world-lifecycle";

import type { OntologyMapProps } from "../OntologyMap";
import type { HeldMapCamera } from "../camera/held-camera";

export interface UseTopologyLoopArgs {
  nodes: OntologyMapProps["nodes"];
  edges: OntologyMapProps["edges"];
  focusedSlug: string | null;
  /**
   * The neighbor slug the user is hovering in the detail panel's "Connected Nodes"
   * list, or null. Under focus this one node (+ its connecting edge) lights up
   * on the canvas so panel and map read as one ("emphasis ripple" linkage,
   * lead spec §4). Null until the panel-hover wiring feeds it in.
   */
  emphasizedNeighborSlug?: string | null;
  /** Identity of this graph's source; a change refits the overview. See the same name on `OntologyMapProps`. */
  dataSourceKey?: string | null;
  assembleOnOpen?: boolean;
  arrivingDocuments?: number;
  /**
   * What the overview camera fits: `"spine"` (default) is the project/domain/
   * hub bbox, `"full"` is every node's bbox. See the same name on
   * `OntologyMapProps`.
   */
  overviewFit?: "spine" | "full";
  fitViewToken: number;
  /** See the same name on `OntologyMapProps`. */
  roomFitToken?: number;
  indexExpanded?: boolean;
  /** See the same name on `OntologyMapProps`. */
  lensOpen?: boolean;
  /** See the same name on `OntologyMapProps`. */
  heldCamera?: HeldMapCamera | null;
  /** See the same name on `OntologyMapProps`. */
  onFreeCameraMove?: OntologyMapProps["onFreeCameraMove"];
  /**
   * Bump to toggle a growth replay (`model/ambient/growth-replay.ts`); a bump while one runs stops it.
   * Ignored under reduced motion.
   */
  growthReplayToken?: number;
  /**
   * Fires on every transition of "is a growth replay running", so the control
   * can carry the active tone and `aria-pressed` for exactly as long as the
   * replay lasts, including when it ends on its own.
   */
  onGrowthReplayingChange?: (running: boolean) => void;
  /** Bumped to aim the camera at the spotlit nodes when the lens or its window changes (0 = unused). */
  spotlightFitToken?: number;
  constellationFocusId?: string | null;
  /** Bumped when side chrome settles at a new width, so a selection it now covers slides clear. */
  selectionReframeToken?: number;
  relayoutToken: number;
  /**
   * The first-map reveal: on increment every node starts at the spine centre (the project's position) and springs home, so
   * the moment reads as "the map gathered". It fires only when a caller increments it, never on an ordinary load, and snaps under reduced motion.
   */
  revealToken?: number;
  onSelectEdge?: (edge: { sourceId: string; targetId: string; relationType: string; declaredBySlug: string | null; }) => void;
  /** Edge hover micro-card. Fires only when the identified edge changes; null clears. */
  onHoverEdge?: (
    edge: { sourceId: string; targetId: string; relationType: string; declaredBySlug: string | null; } | null,
    position: { x: number; y: number; avoid: readonly HoverAvoidRect[]; } | null) => void;
  onSelect?: (slug: string, source: SelectionSource) => void;
  /**
   * An arrow key found no neighbour in that direction; repeats are debounced
   * by the hook. Carries **where** the walk stopped (canvas-local coords)
   * because this is the only place that knows the position, and the hint has
   * to appear beside that node.
   */
  onWalkDeadEnd?: ((point: { x: number; y: number; } | null) => void) | null;
  onPaneClick?: () => void;
  onVisibleCountChange?: (visible: number) => void;
  onGraphStatsChange?: (stats: { nodes: number; relations: number; }) => void;
  /**
   * How many concepts the frame just painted (`lastDrawnNodeCount`). Fired only
   * when the number changes, so the bottom instrument readout can say what is on
   * the canvas instead of restating the zoom tier's rule.
   */
  onDrawnCountChange?: (drawn: number) => void;

  /**
   * The semantic-zoom altitude tier changed (spine → circuit → element). Fires
   * on transitions only, not per frame, and is driven by the same reveal bands
   * the draw pass uses to gate node visibility — so the corner readout can
   * never say "zoom in to see elements" while elements are already on screen.
   */
  onZoomTierChange?: (tier: ZoomTier) => void;
  /** Node right-click context menu — see `topology-pointer-types.ts#onContextMenuNode` doc. */
  onContextMenuNode?: (slug: string, position: { x: number; y: number; }) => void;
  /** Right-click on empty canvas — "create a concept here". */
  onContextMenuPane?: (position: { x: number; y: number; }) => void;
  /**
   * The graph node id matching the agent heartbeat's
   * current focus (already resolved to `kind:slug` form upstream, or `null`
   * when there's no fresh focus). Drives the amber agent-focus ring + label
   * activity mark; `null`/omitted draws neither (fabrication 0).
   */
  agentFocusNodeId?: string | null;
  /**
   * Recent-change spotlight: non-null turns the lens on and nodes and edges outside the set sink to `--map-spotlight-rest-alpha`,
   * on the focusDimTau ramp (immediate under reduced motion). HomePage builds the set from the `?recent=` window (`useAdaptiveRecentChanges`).
   */
  spotlightIds?: ReadonlySet<string> | null;
  mapLensKind?: TopologyMapLensKind;
  pathEdgeIds?: ReadonlySet<string> | null;
  /** The workarounds lens on Flat (`OntologyMapProps.lensMarks`). */
  lensMarks?: readonly MapLensMark[] | null;
  /** The concept the lens has selected (`OntologyMapProps.lensSelectedId`). */
  lensSelectedId?: string | null;
  /** Edge selection = pair focus (show only endpoints, selected edge pale indigo). */
  selectedEdge?: { sourceId: string; targetId: string; relationType?: string; } | null;
  relationCaptions?: ReadonlyMap<string, string> | null;
  previewEdge?: OntologyMapProps["previewEdge"];
  /**
   * Density gate — the set of parent slugs the user has expanded (URL
   * `?open=`). Children of a parent past the threshold are collapsed into a
   * cluster chip by default; only parents listed here reveal theirs. Omitted
   * means everything is collapsed.
   */
  expandedParents?: ReadonlySet<string>;
  /** Density gate — a cluster chip click toggles that parent's expansion (round-trips through the URL). */
  onToggleCluster?: (parentId: string) => void;
  /** Cluster-chip hover tooltip. Fires only when the identified chip changes; null clears. */
  onHoverCluster?: (
    cluster: {
      parentId: string;
      /** Direct children collapsed by the density gate at this tier (the chip's `+N`). */
      count: number;
      /** Every descendant beneath the parent (the node badge's `descendantCount`). */
      descendantTotal: number;
      expanded: boolean;
      position: { x: number; y: number; };
    } | null) => void;
  /**
   * Realm entry — switches the map into this node's own world (`?realm=slug`);
   * null is the whole map. A change starts a subtree relayout plus the
   * transition choreography.
   */
  realmRootId?: string | null;
  /** The orbit's enter button was clicked for this slug; HomePage round-trips it through the URL. */
  onEnterRealm?: (slug: string) => void;
  /** DOM for the orbit's enter button — anchored in canvas coords, following the camera every frame. */
  realmEnterButtonRef?: RefObject<HTMLButtonElement | null>;
  /**
   * Census caption engraved under the warding ring, formatted by HomePage so the widget never touches
   * i18n or census arithmetic.
   */
  realmCaption?: string | null;
  /**
   * Footprint trail — node ids visited (ego-focused) during this session,
   * oldest to newest, held in HomePage session state. Each visited node gets a
   * recency-decayed hairline ring. Not persisted to the URL. Omitted or empty
   * draws no footprints.
   */
  visitedTrail?: readonly string[];
  /**
   * Whether the trail lens is on, as a ref: true while the trail popover is open. Only the `visitedTrail` nodes keep their values and
   * labels while everything else recedes to the dim values; it is no new mode or URL state but equivalent to the popover being open.
   * A ref because state re-renders the whole page tree on every toggle (the transition frame jumps to ~100 ms, measured); the loop reads
   * it every frame and the idle gate wakes by comparing against the lens state it last drew.
   */
  trailLensActiveRef?: RefObject<boolean>;
  /**
   * Translations for "expand all" / "expand N" / "collapse". The canvas never
   * builds user-facing strings — same path `realmCaption` already uses.
   */
  clusterBarLabels?: ClusterBarLabels | null;
  /**
   * Trail brushing: a ref holding the node id of the popover row under hover/focus, so the map draws the existing hover preview ring
   * on that node. A ref because state re-renders the whole HomePage tree on every row change (68-109 ms measured); the frame loop reads refs every frame.
   */
  trailHoverNodeIdRef?: RefObject<string | null>;
  /**
   * The node the cursor points at from a side panel (chat names, data sheet rows); one channel because
   * there is one cursor. It looks exactly like a mouse hover. A ref so hovers do not re-render.
   */
  panelHoverNodeIdRef?: RefObject<string | null>;
  /**
   * Tier gate config for the display lens. Omitted means `DEFAULT_TIER_REVEAL` (developer mode); plain mode passes `PLAIN_TIER_REVEAL`,
   * which hides elements outright. Draw, hit-testing and pan clamping read this one value.
   */
  tierReveal?: TierRevealConfig;
  /**
   * Node body render style: `"geometric"` (default, filled) or `"line"`
   * (stroke only). The kind→silhouette mapping is unchanged either way. Reads
   * the same store as the DOM glyphs so both swap together.
   */
  glyphSet?: GlyphSet;
  /**
   * Canvas background set — `"dot"` (default), `"web"` (relation mesh), or
   * `"depth"` (perspective grid). All remain restrained, non-particle fields.
   */
  canvasBackground?: CanvasBackground;
  /**
   * Opt-in Neural view: the relation-driven cloud (`model/dome-view/`). Draw, hit testing, DOM
   * anchors and the inspection hook read the same frame map. Omitted keeps 2D.
   */
  view3d?: boolean;
  /**
   * Node id to evidence state, as Rust judged it (`useMapEvidenceStates`). Absent id is unknown; null
   * means nothing was measured. It decides how much each node emits.
   */
  domeEvidence?: ReadonlyMap<string, "current" | "stale" | "unknown"> | null;
  /** The words Neural paints on its canvas. */
  neuralLabels?: NeuralLabels | null;
  /** 3D reframe input: is the detail panel covering the viewport (`OntologyMap` JSDoc). */
  detailPanelVisible?: boolean;
  /** Footprint appearance settings. Omitted or `null` draws no footprints. */
  footprint?: FootprintPreference | null;
  /**
   * Expansion settings — the expand affordance, child placement, how many open
   * at once, how many to attempt naming, and how many parents stay expanded
   * together.
   */
  expand?: ExpandPreference;
  /** Wheel / vertical-swipe ownership — see `wheelIntent` in `topology-pointer-types.ts`. */
  wheelIntent?: "zoom" | "page-scroll";
  navigationSpeed?: MapNavigationSpeed;
  /** Ambient sleep delay — see `ambientSleepDelayMs` on `OntologyMap`. */
  ambientSleepDelayMs?: number;
  dialLabels?: DialLabels | null;
  evidenceStates?: ReadonlyMap<string, DialEvidence> | null;
  impactLens?: boolean;
  /** The person's selection's impact, which Flat lights beyond the selection's own lines and Neural spreads through. */
  selectionImpact?: NeuralImpact | null;
  /** The folder whose agents' marks Flat draws; null for a map no agent works in. */
  agentMarksFolder?: string | null;
  onFlatDialChange?: (state: FlatDialState) => void;
  flatPlacedStore?: FlatPlacedStore | null;
  loadProgress?: { read: number; total: number;
    } | null;
  placingTierRead?: boolean;
  /** Where the Flat map's positions come from: the app's Rust layout (`askRustForFlatLayout`). */
  flatLayoutSource: FlatLayoutSource;
  /** Where the model it is drawn from comes from: Rust's answer about the folder (`askRustForMapModel`). */
  mapModelSource: MapModelSource;
  /** Where an open branch, and a map without a domain, is laid out: Rust (`askRustForRadialLayout`). */
  radialLayoutSource: RadialLayoutSource;
  /** A layout that gave no settled picture, and `null` once one did. */
  onArrangeFailureChange: (failure: ArrangeFailure | null) => void;
  /** The same for Neural's cloud, which is laid out beside the flat map. */
  onCloudFailureChange: (failure: ArrangeFailure | null) => void;
}

export interface FlatDialState {
  drawn: boolean;
  evidenceMeasured: boolean;
  summary?: DialFrameSummary | null;
}

export interface FlatPlacedStore {
  placedBefore(): boolean;
  markPlaced(): void;
}

export interface FlatDialFrameProps {
  labels: DialLabels | null;
  evidence: ReadonlyMap<string, DialEvidence> | null;
  impactLens: boolean;
  selectionImpact: NeuralImpact | null;
  /** The lens Flat draws over its graph, kept after it closes until its dim has lifted. */
  lens: MapLensView | null;
  /** The agents' marks over Flat and their clocks. */
  agent: AgentMotion | null;
  /** What the last saves brought to the open map, and its clocks. */
  arrival: ArrivalMotion | null;
  onChange: ((state: FlatDialState) => void) | undefined;
  sent: FlatDialState | null;
}

export function reportFlatDial(props: FlatDialFrameProps, summary: DialFrameSummary | null): void {
  const drawn = summary !== null;
  const evidenceMeasured = drawn && props.evidence !== null;
  const sent = props.sent;
  if (sent && sent.drawn === drawn && sent.evidenceMeasured === evidenceMeasured && sameSummary(sent.summary ?? null, summary)) return;
  props.sent = { drawn, evidenceMeasured, summary };
  props.onChange?.(props.sent);
}

function sameSummary(a: DialFrameSummary | null, b: DialFrameSummary | null): boolean {
  if (a === null || b === null) return a === b;
  return a.concepts === b.concepts && a.domains === b.domains && a.tier === b.tier && a.linksShown === b.linksShown && a.linksTotal === b.linksTotal && a.lineKinds === b.lineKinds;
}
