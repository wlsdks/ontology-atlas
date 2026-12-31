import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { HoverAvoidRect } from "./input/topology-pointer-types";
import type { FlatDialState, FlatPlacedStore } from "./loop/topology-loop-contract";
import type { DialEvidence, DialLabels } from "../dial/dial-shapes";
import type { NeuralImpact } from "../model/dome-view/neural/impact-spread";
import { Orbit } from "lucide-react";
import { landMapCanvasFocus, MAP_CANVAS_SURFACE_ROLE } from "@/shared/lib/map-canvas/focus-map-canvas";
import { copyCanvasAtCssSize, isMapLayoutMorphArmed, publishMapLayoutSnapshot } from "@/shared/lib/map-canvas/map-layout-morph-store";
import { composeNeuralSnapshot } from "../neural-gl/neural-gl-stage";
import { readOntologyMapTokensOrNull } from "../tokens/topology-read-tokens";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useTopologyLoop } from "./loop/use-topology-loop";
import { useMapKeys } from "./input/use-map-keys";
import type { TierRevealConfig } from "../model/visibility/tier-visibility";
import type { TopologyMapLensKind } from "../model/visibility/path-lens";
import type { MapLensMark } from "./frame-draw/lens/lens-view";
import type { MapLensLine } from "./frame-draw/lens/lines/line-set";
import type { ClusterBarLabels } from "../render/cluster-chips/control-placement";
import type { SelectionSource } from "../model/camera/flat-selection-camera";
import {
  DEFAULT_MAP_NAVIGATION_SPEED,
} from "@/shared/lib/preferences/map-navigation-speed-preferences";
import type { MapNavigationSpeed } from "@/shared/lib/preferences/map-navigation-speed-preferences";
import { controlClass } from '@/shared/ui/control-class';
import { usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { measureCanvasInsets } from "../interaction/free-area";
import type { NeuralLabels } from "./frame-draw/neural/paint-neural";
import { askRustForFlatLayout } from "@/shared/lib/open-vault/flat-layout-client";
import { askRustForRadialLayout } from "../model/layout/layout";
import { askRustForMapModel } from "../model/map-model";
import type { ArrangeFailure } from "./world/lifecycle/use-topology-world-lifecycle";
import { AgentTags, type AgentTagWords } from "../flat-graph/agent/AgentTags";
import { standTokensIn } from "../tokens/token-stand";
import { ArrangeFailedNotice } from "./ArrangeFailedNotice";

/**
 * How long the notice stays on screen: 1900 ms is enough to read one line and press the next direction, and it still disappears on its own.
 * It may exceed the cooldown (`DEAD_END_NOTICE_COOLDOWN_MS`, 1200 ms): another dead end restarts the timer and moves the notice beside the new node.
 */
const WALK_NOTICE_HOLD_MS = 1900;

/** From the node's centre to the notice's bottom edge — the largest node radius (30) plus 8 of breathing room. */
const WALK_NOTICE_NODE_GAP = 38;
import { useReducedMotion } from "framer-motion";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";
import { holdFor, type CancelDelay } from "@/shared/lib/scheduling/delays";
import { whenChromeSettles } from "@/shared/lib/map-canvas/chrome-settled";
import type { FlatCamera, NeuralCamera } from "@/shared/lib/navigation/last-place";
import type { HeldMapCamera } from "./camera/held-camera";

export interface OntologyMapNode {
  id: string;
  label: string;
  kind: "project" | "domain" | "capability" | "element";
  size: number;
  x: number;
  y: number;
  isHub: boolean;
  ownerKey: string | null;
  recentlyUpdated: boolean;
  /**
   * Raw authorship source (`created_by`): `human`, `agent:<name>`, or absent. The review-pending
   * ring draws only for exactly `human`; absent is unknown, not human.
   */
  createdBy?: string;
  /** Living-map drift — the dusty decision derived from vault mtime
   *  (`views/home/lib/map-canvas/topology-dusty.ts`). true renders through the existing stale
   *  channel (dash plus the opaque stale token). Omitted means fresh. */
  stale?: boolean;
  fullDegree: number;
  /** Transitive contained-descendant count — the engraved numeral shown on project/domain chips in circuit range. */
  descendantCount: number;
}

export interface OntologyMapEdge {
  /** Original KnowledgeGraphEdge identity. External embeds may be omitted. */
  id?: string;
  source: string;
  target: string;
  relationType: string;
  relationQuality: "strong" | "weak" | null;
  evidenceCount: number;
  kind: "contains" | "depends";
  /** A containment whose concept another one holds: the line is drawn, and the concept sits under its holder. */
  listedOnly?: true;
  /** The vault document slug that declared this relation (frontmatter *is* the graph, so showing provenance costs nothing). */
  declaredBySlug: string | null;
}

interface OntologyMapFocus {
  /**
   * The only focus field the canvas loop reads: it computes ego focus alone.
   */
  selectedSlug: string | null;
}

interface OntologyMapPreviewEdge {
  sourceId: string;
  targetId: string;
  relationType: string;
  phase: "draft" | "committing";
}

/**
 * Adapter contract (`docs/design/ontology-map.md` §5.3): the canvas renders the upstream state and
 * reports through these callbacks.
 */
export interface OntologyMapProps {
  nodes: readonly OntologyMapNode[];
  edges: readonly OntologyMapEdge[];
  /** Optional diagnostic annotations; these never change the force graph or ontology. */
  relationCaptions?: ReadonlyMap<string, string> | null;
  focus: OntologyMapFocus;
  /**
   * Which vault this graph came from; a changed value re-fits the overview. The source is the trigger (`useVaultIdentityScope()` in `features/vault-scope`),
   * not the node count: re-fitting when the user adds a node mid-work is worse, so only a sample↔local or sample↔sample switch does. Omitted, it fits once at first.
   */
  dataSourceKey?: string | null;
  assembleOnOpen?: boolean;
  arrivingDocuments?: number;
  /** Increment to re-run fit-to-bounds (HomePage's "fit the map" — fit the map). */
  fitViewToken: number;
  /**
   * Increment when the page gives or takes a side of the map (the concept list opens or folds) and
   * its tokens name the new free map: the map fits it again, unless the person moved the camera.
   */
  roomFitToken?: number;
  /**
   * The free camera each view reopens on (`held-camera.ts`); while one is held, every automatic fit
   * of its view lands on it. The page drops a view's camera when the person presses Fit.
   */
  heldCamera?: HeldMapCamera | null;
  /**
   * The person moved the free camera of the view drawn: its target (where it is heading), or `null`
   * when the `0` key brought it back to the usual framing. `settled` is a release; anything else is
   * reported on each input, for the caller to wait out.
   */
  onFreeCameraMove?: (view: "flat" | "neural", camera: FlatCamera | NeuralCamera | null, settled: boolean) => void;
  /**
   * Bump to **toggle** the replay of the ontology growing in containment order
   * (`model/ambient/growth-replay.ts`) — a bump while one runs stops it.
   */
  growthReplayToken?: number;
  /** Fires true when a growth replay starts and false when it ends, however it ends. */
  onGrowthReplayingChange?: (running: boolean) => void;
  /** The token that fits the camera to the emphasised nodes when the lens or period changes. */
  spotlightFitToken?: number;
  /** The workarounds lens is open, counted or not: it borrows the camera until it closes. */
  lensOpen?: boolean;
  /** What the open lens was asked to show; a new value frames its ranked concepts once. */
  lensAsk?: string | null;
  /**
   * The concepts a new `lensAsk` frames, null for all the lens ranks. Asked of a lens that has framed
   * already, they move the camera only where one of them or the chosen line's number is out of sight.
   */
  lensFit?: readonly string[] | null;
  /** The list of visits is open: the camera frames the walked concepts and gives its place back after. */
  visitsOpen?: boolean;
  /** A surface over the map owns the keyboard: the map answers only keys pressed on its canvas. */
  keysBlocked?: boolean;
  /** Saved-set focus identity. The loop restores its pre-focus camera when this clears in the same vault. */
  constellationFocusId?: string | null;
  /** Bumped when side chrome settles at a new width, so a selection it now covers slides clear. */
  selectionReframeToken?: number;
  /** Increment to force a full relayout. */
  relayoutToken: number;
  /** The first-map reveal: increment to gather every node out of the project position. */
  revealToken?: number;
  /** An edge click (at a point that missed every node). */
  onSelectEdge?: (edge: { sourceId: string; targetId: string; relationType: string; declaredBySlug: string | null;
    }) => void;
  /** Edge selection = pair focus — only the two ends stay lit, everything else dims, and the selected edge is pale indigo. */
  selectedEdge?: { sourceId: string; targetId: string; relationType?: string;
    } | null;
  /** Pre-write relation overlay. It never enters the force/layout graph. */
  previewEdge?: OntologyMapPreviewEdge | null;
  /** The edge hover microcard (fires on an identity change; null clears it). */
  onHoverEdge?: (
    edge: { sourceId: string; targetId: string; relationType: string; declaredBySlug: string | null;
    } | null,
    position: { x: number; y: number; avoid: readonly HoverAvoidRect[];
    } | null) => void;
  /**
   * The connected-node slug hovered in the detail panel's "connected nodes" list: under focus that node and its edge light up on the canvas
   * so panel and map read as one. Optional.
   */
  emphasizedNeighborSlug?: string | null;
  onSelect?: (slug: string, source: SelectionSource) => void;
  /** An arrow key was pressed with nowhere to go in that direction. The page decides the copy. */
  onWalkDeadEnd?: ((point: { x: number; y: number;
    } | null) => void) | null;
  onOpen?: (slug: string) => void;
  onPaneClick?: () => void;
  onVisibleCountChange?: (visible: number) => void;
  onGraphStatsChange?: (stats: { nodes: number; relations: number;
    }) => void;
  /** How many concepts the frame just painted — the bottom readout's own number. */
  onDrawnCountChange?: (drawn: number) => void;
  /**
   * A layout gave the map no settled picture and the arrange notice stands in place of one. A screen
   * waiting for the map's first frame stops waiting here, since a refused first layout draws none.
   */
  onArrangeFailed?: () => void;
  /**
   * M-5 — semantic-zoom tier (spine → circuit → element) changed. Fires only
   * on transitions; HomePage feeds it to the corner readout so the "zoom in to
   * see elements" hint drops once elements are actually on screen.
   */
  onZoomTierChange?: (tier: "spine" | "circuit" | "element") => void;
  /**
   * Node right-click context menu — called with the hit node's id and
   * viewport-space cursor position. Omitted keeps the browser default menu everywhere.
   */
  onContextMenuNode?: (slug: string, position: { x: number; y: number;
    }) => void;
    /** Right-click on empty canvas — "create a concept here" (create a concept here). Omitted, it is a no-op as before. */
    onContextMenuPane?: (position: {
        x: number;
        y: number;
    }) => void;
  /**
   * Density gate — the set of parent slugs the user has expanded (URL `?open=`).
   * A parent with more children than the threshold (12) is collapsed by default (a
   * cluster chip), and only the parents in this set reveal their children.
   * Omitted or empty means everything is collapsed.
   */
  expandedParents?: ReadonlySet<string>;
  /** Density gate — a cluster chip click toggles that parent's expansion (HomePage does the URL round trip). */
  onToggleCluster?: (parentId: string) => void;
  /** The cluster chip hover tooltip (fires on an identity change; null clears it). */
  onHoverCluster?: (
    cluster: {
      parentId: string;
  /** Direct gated children collapsed at this tier (the chip's `+N`). */
      count: number;
  /** The parent's total descendant count (the node badge = descendantCount). */
      descendantTotal: number;
      expanded: boolean;
      position: { x: number; y: number;
        };
    } | null) => void;
  /**
   * Density gate — the accessibility hint for the cluster chip affordance (i18n,
   * injected by HomePage). Chips are canvas glyphs and cannot carry individual aria,
   * so an sr-only description inside the container tells a screen reader what is
   * collapsed and how to expand it.
   */
  clusterHint?: string;
  /**
   * The map stands beside something else that is read: its values are the custom properties of the
   * element it stands in, its camera holds the whole of it whatever is chosen, it leaves the wheel
   * and the keyboard to the page, and it neither uses nor keeps what the map page remembers.
   */
  isAside?: boolean;
  /** Embed mode (project detail neighbor map) — reduced physics/chrome. */
  minimal?: boolean;
  /**
   * The graph node id matching the agent heartbeat's
   * current focus (already resolved to `kind:slug` form by `HomePage`), or
   * `null`/omitted when there's no fresh heartbeat focus. Draws a static
   * amber ring + label activity mark on that one node; never fabricated.
   */
  agentFocusNodeId?: string | null;
  /**
   * Recently-changed spotlight (`?recent=`): non-null sinks every node and edge outside this set to
   * the rest alpha. Null or omitted is off.
   */
  spotlightIds?: ReadonlySet<string> | null;
  /** The meaning currently carried by the same lens mechanism. Omission refers to existing recent changes. */
  mapLensKind?: TopologyMapLensKind;
  /** Only authored edge ids actually included in the shortest path. */
  pathEdgeIds?: ReadonlySet<string> | null;
  /**
   * The workarounds lens, drawn on Flat only. Non-null sinks every concept absent from it to the lens
   * rest alpha (an empty list sinks none), draws each counted concept's count by its name and ranks
   * 1 to 5 in warning amber beside their marks, and frames the ranked ones once when it opens. A
   * mark's `stepFrom` steps its count from that value down to `count` once (at once under reduced
   * motion). Null or omitted is off.
   */
  lensMarks?: readonly MapLensMark[] | null;
  /**
   * The counted concept the lens has selected, when that is not the map's own selection: Flat rings
   * it as it rings a selected concept, without the selection's focus. Ignored without `lensMarks`.
   */
  lensSelectedId?: string | null;
  /**
   * The lines a lens draws between concepts on Flat, up to five numbered and one weaker, with their
   * ends lit and the rest dim as under `lensMarks`, which they stand in for. Null draws none.
   */
  lensLines?: readonly MapLensLine[] | null;
  /** The line the lens has chosen: it stands out and the others rest. */
  chosenLensLine?: MapLensLine | null;
  /** A press on a line or its number. Without it the lines answer nothing. */
  onLensLinePress?: (line: MapLensLine) => void;
  /** The line pointed at in the lens's list: it looks as it does under the pointer on the map. */
  pointedLensLine?: MapLensLine | null;
  /** The line the pointer came to on the map, or null as it left; told only when it changes. */
  onLensLinePoint?: (line: MapLensLine | null) => void;
  /**
   * The concept whose disc stands for each end of the lens's lines, itself or the one that holds it
   * while this zoom folds it away. Told only when it changes; an end this map does not place is absent.
   */
  onLensStands?: (stands: ReadonlyMap<string, string>) => void;
  /**
   * Realm expansion — the map has switched to this node's world (`?realm=slug`);
   * without it, the full map. HomePage derives it from the URL.
   */
  realmRootId?: string | null;
  /** Clicking the orbit "expand" button enters the realm at this slug (HomePage does the URL round trip). */
  onEnterRealm?: (slug: string) => void;
  /** Expanded INDEX covers the map on phones, so its floating controls yield. */
  indexExpanded?: boolean;
  realmEnterLabel?: string;
  /** The orbit button's hover microtooltip copy ("look only inside this node" — look only inside this node). */
  realmEnterTooltip?: string;
  /**
   * The inventory engraving at the warding circle's base — "○○ · N elements" (i18n,
   * injected by HomePage). The widget does not count for itself but receives the
   * string, so it shares a single source with the ledger panel's inventory. null or
   * omitted means no engraving.
   */
  realmCaption?: string | null;
  /**
   * The copy for the bar above the head: "expand all", "expand N", "collapse" (i18n, injected by HomePage; the canvas renderer never composes strings).
   * Omitted draws an English fallback, so a contract test catches broken wiring.
   */
  clusterBarLabels?: ClusterBarLabels | null;
  /**
   * The canvas accessibility label (i18n, injected by HomePage): a canvas reads as an empty graphic to a screen reader, so `role="img"` plus this
   * label states what it is and the keyboard alternative (the INDEX panel). Omitted, neither role nor label is set.
   */
  canvasLabel?: string;
  /**
   * The dead-end notice copy — **the copy belongs to the page** (the same reason as
   * `canvasLabel`: this widget has tests that render it with no provider). The
   * widget decides the position and the moment it disappears — only the side that
   * knows the canvas coordinates can.
   */
  walkNoticeLabel?: string;
  /**
   * The footprint trail (fable design) — the node ids visited (ego focused) during
   * the session, oldest to most recent. Each visited node gets a pale indigo
   * hairline ring that decays with recency (a static marking). HomePage's session
   * state passes it down. Omitted or empty means no footprints.
   */
  visitedTrail?: readonly string[];
  /**
   * A ref: whether the trail lens is on, true while the list of visits is open. Only the `visitedTrail` nodes keep their values and labels; every other
   * node, chip, label and edge recedes to the dim values. It equals the popover being open (a transient surface, no mode or URL state), and a ref so a
   * toggle does not re-render the page tree.
   */
  trailLensActiveRef?: RefObject<boolean>;
  /**
   * Trail brushing: a ref holding the node id of the popover row being hovered (valid only during the lens). A ref because state re-renders the whole
   * page tree on every hover (~100 ms measured); the frame loop reads it every frame.
   */
  trailHoverNodeIdRef?: RefObject<string | null>;
  /** Set when the pointer is over a node's name in a side panel (the conversation
   *  panel or the datasheet) — see `use-topology-loop`. */
  panelHoverNodeIdRef?: RefObject<string | null>;
  /**
   * The display-lens tier gate config.
   * Omitted defaults to `DEFAULT_TIER_REVEAL` (dev mode). In non-dev (plain) mode
   * HomePage passes `PLAIN_TIER_REVEAL` (element always hidden).
   */
  tierReveal?: TierRevealConfig;
  /**
   * Bbox the overview camera fits: "spine" (default) is project/domain/hub, "full" is every node.
   * Pass "full" only when every tier draws on entry; fitting the spine bbox then seats the graph low
   * in the frame.
   */
  overviewFit?: "spine" | "full";
  /**
   * While a DOM overlay is open the canvas is excluded from the keyboard and screen-reader tree;
   * INDEX and the datasheet remain the accessible alternatives.
   */
  overlayOpen?: boolean;
  view3d?: boolean;
  /**
   * Node id to evidence state; sets how much light each node emits. An absent id, or null, is
   * unknown and emits none.
   */
  domeEvidence?: ReadonlyMap<string, "current" | "stale" | "unknown"> | null;
  /** The words Neural paints: each domain's counts and the focus's facts. */
  neuralLabels?: NeuralLabels | null;
  dialLabels?: DialLabels | null;
  evidenceStates?: ReadonlyMap<string, DialEvidence> | null;
  impactLens?: boolean;
  /**
   * What a change to the person's selection reaches, as Rust answered it, and null until it has:
   * Flat lifts its dependants beyond the selection's own lines, Neural spreads through them. Never
   * the agent's focus or a hover.
   */
  selectionImpact?: NeuralImpact | null;
  /** The folder whose agents' marks Flat draws; null for a map no agent works in. */
  agentMarksFolder?: string | null;
  /** What the tags beside those marks say; without them the marks stand alone. */
  agentTagWords?: AgentTagWords | null;
  onFlatDialChange?: (state: FlatDialState) => void;
  flatPlacedStore?: FlatPlacedStore | null;
  loadProgress?: { read: number; total: number;
    } | null;
  placingTierRead?: boolean;
  /**
   * The lit 3D map's legend — kinds and evidence, composed by the page in its own words and
   * shown only while 3D is on. The widget places it; it owns no copy.
   */
  domeLightLegend?: ReactNode;
  /**
   * Whether the node detail panel covers the screen. To the dome camera its opening or closing is a
   * resize, so each flip reframes the selected node. Ignored in 2D.
   */
  detailPanelVisible?: boolean;
  navigationSpeed?: MapNavigationSpeed;
  /**
   * Idle time before ambient motion sleeps. Omitted uses `AMBIENT_SLEEP_DELAY_MS` (30s, for a
   * long-open workbench); short-session surfaces such as the gateway pass less, since moving the
   * mouse resets the clock.
   */
  ambientSleepDelayMs?: number;
}

const leaveToThePage = (event: { stopPropagation(): void }) => event.stopPropagation();

export function OntologyMap(props: OntologyMapProps) {
  const { nodes, edges, focus, minimal, emphasizedNeighborSlug, dataSourceKey = null, assembleOnOpen = true, arrivingDocuments = 0, overviewFit = "spine", fitViewToken, growthReplayToken = 0, onGrowthReplayingChange, spotlightFitToken = 0, constellationFocusId = null, selectionReframeToken = 0, relayoutToken, revealToken, onSelectEdge, onSelect, onPaneClick, onVisibleCountChange, onGraphStatsChange, onDrawnCountChange, onZoomTierChange, onContextMenuNode, onContextMenuPane, agentFocusNodeId, spotlightIds = null, mapLensKind = "recent", pathEdgeIds = null, onHoverEdge, selectedEdge = null, previewEdge = null, expandedParents, onToggleCluster, onHoverCluster, clusterHint, realmRootId = null, onEnterRealm, realmEnterLabel, realmEnterTooltip, realmCaption = null, clusterBarLabels = null, canvasLabel, walkNoticeLabel, visitedTrail, trailLensActiveRef, trailHoverNodeIdRef, panelHoverNodeIdRef, tierReveal, overlayOpen = false, view3d = false, detailPanelVisible = false, navigationSpeed = DEFAULT_MAP_NAVIGATION_SPEED, ambientSleepDelayMs, onWalkDeadEnd = null } = props;

  const { isAside = false } = props;
  const standRef = useRef<HTMLDivElement | null>(null);
  // Before the loop's own effects, which read the first values.
  useLayoutEffect(() => (isAside && standRef.current ? standTokensIn(standRef.current) : undefined), [isAside]);

  const realmEnterButtonRef = useRef<HTMLButtonElement | null>(null);

  // The installed app's verifier cannot find a pixel edge inside the canvas with a
  // DOM selector. When the verification-only event arrives, the real graph edge
  // touching the current focus is selected through the same onSelectEdge contract.
  // The event never fires in normal use, and it uses no extra state and no user vault.
  useEffect(() => {
    if (!onSelectEdge) return;
    const handleVerifySelectEdge = (event: Event) => {
      const preferredNodeId =
        event instanceof CustomEvent &&
        typeof event.detail?.preferredNodeId === "string"
          ? event.detail.preferredNodeId
          : focus.selectedSlug;
      const edge =
        edges.find(
          (candidate) =>
            candidate.source === preferredNodeId || candidate.target === preferredNodeId) ?? edges[0];
      if (!edge) {
        window.dispatchEvent(
          new CustomEvent("ontology-atlas:verify-edge-selected", {
            detail: { error: "missing-edge" },
          }));
        return;
      }
      onSelectEdge({
        sourceId: edge.source,
        targetId: edge.target,
        relationType: edge.relationType,
        declaredBySlug: edge.declaredBySlug,
      });
      window.dispatchEvent(
        new CustomEvent("ontology-atlas:verify-edge-selected", {
          detail: {
            sourceId: edge.source,
            targetId: edge.target,
            relationType: edge.relationType,
          },
        }));
    };
    window.addEventListener("ontology-atlas:verify-select-edge", handleVerifySelectEdge);
    return () => {
      window.removeEventListener("ontology-atlas:verify-select-edge", handleVerifySelectEdge);
    };
  }, [edges, focus.selectedSlug, onSelectEdge]);

  // `handleWheel` is wired natively (non-passive) inside `useTopologyLoop` —
  // see its own FIX comment — not bound here as a JSX prop.
  /**
   * The dead-end notice sits beside the node, self-dismisses and must never take focus: a focused
   * control stops the dismissal timer and diverts arrow keys from the canvas. So no button and
   * `pointer-events: none`; assistive technology reads it through `aria-live`.
   */
  const [notice, setNotice] = useState<{ x: number; y: number; key: number;
    } | null>(null);
  const noticeTimerRef = useRef<CancelDelay | null>(null);
  const reducedMotion = useReducedMotion();
  const noticePresence = usePanelPresence(notice !== null);
  const handleWalkDeadEnd = useCallback(
    (point: { x: number; y: number;
    } | null) => {
      onWalkDeadEnd?.(point);
      if (!walkNoticeLabel || !point) return;
      noticeTimerRef.current?.();
      setNotice({ x: point.x, y: point.y, key: performance.now() });
      noticeTimerRef.current = holdFor(() => {
        noticeTimerRef.current = null;
        setNotice(null);
      }, WALK_NOTICE_HOLD_MS);
    },
    [onWalkDeadEnd, walkNoticeLabel]);
  useEffect(
    () => () => {
      noticeTimerRef.current?.();
    },
    []);


  const [arrangeFailure, setArrangeFailure] = useState<ArrangeFailure | null>(null);
  const [cloudFailure, setCloudFailure] = useState<ArrangeFailure | null>(null);
  const shownFailure = arrangeFailure ?? cloudFailure;
  const reportArrangeFailed = useEffectEvent(() => props.onArrangeFailed?.());
  useEffect(() => {
    if (arrangeFailure) reportArrangeFailed();
  }, [arrangeFailure]);
  const { canvasRef, containerRef, readLayoutMarks, agentMotion, showNode, handlePointerDown, handlePointerMove, handlePointerUp, handlePointerCancel, handlePointerLeave, handleContextMenu, handleKeyDown } =
    useTopologyLoop({
      nodes,
      edges,
      relationCaptions: props.relationCaptions,
      onWalkDeadEnd: handleWalkDeadEnd,
      navigationSpeed,
      ambientSleepDelayMs,
      focusedSlug: focus.selectedSlug,
      emphasizedNeighborSlug,
      dataSourceKey,
      isAside,
      assembleOnOpen,
      arrivingDocuments,
      fitViewToken,
      roomFitToken: props.roomFitToken,
      indexExpanded: props.indexExpanded,
      lensOpen: props.lensOpen,
      lensAsk: props.lensAsk,
      lensFit: props.lensFit,
      visitsOpen: props.visitsOpen,
      heldCamera: props.heldCamera ?? null,
      onFreeCameraMove: props.onFreeCameraMove,
      growthReplayToken,
      onGrowthReplayingChange,
      spotlightFitToken,
      constellationFocusId,
      selectionReframeToken,
      relayoutToken,
      revealToken,
      onSelectEdge,
      onHoverEdge,
      selectedEdge,
      previewEdge,
      onSelect,
      onPaneClick,
      onVisibleCountChange,
      onDrawnCountChange,
      onGraphStatsChange,
      onZoomTierChange,
      onContextMenuNode,
      onContextMenuPane,
      agentFocusNodeId,
      spotlightIds,
      mapLensKind,
      pathEdgeIds,
      lensMarks: props.lensMarks ?? null, lensSelectedId: props.lensSelectedId ?? null,
      lensLines: props.lensLines ?? null, chosenLensLine: props.chosenLensLine ?? null, onLensLinePress: props.onLensLinePress,
      pointedLensLine: props.pointedLensLine ?? null, onLensLinePoint: props.onLensLinePoint, onLensStands: props.onLensStands,
      expandedParents,
      onToggleCluster,
      onHoverCluster,
      realmRootId,
      onEnterRealm,
      realmEnterButtonRef,
      realmCaption,
      clusterBarLabels,
      visitedTrail,
      trailLensActiveRef,
      trailHoverNodeIdRef,
      panelHoverNodeIdRef,
      tierReveal,
      overviewFit,
      view3d,
      domeEvidence: props.domeEvidence ?? null,
      neuralLabels: props.neuralLabels ?? null,
      dialLabels: props.dialLabels ?? null,
      evidenceStates: props.evidenceStates ?? null,
      impactLens: props.impactLens ?? false,
      selectionImpact: props.selectionImpact ?? null,
      agentMarksFolder: props.agentMarksFolder ?? null,
      onFlatDialChange: props.onFlatDialChange,
      flatPlacedStore: props.flatPlacedStore ?? null,
      loadProgress: props.loadProgress ?? null,
      placingTierRead: props.placingTierRead ?? false,
      flatLayoutSource: askRustForFlatLayout,
      mapModelSource: askRustForMapModel,
      radialLayoutSource: askRustForRadialLayout,
      onArrangeFailureChange: setArrangeFailure,
      onCloudFailureChange: setCloudFailure,
      detailPanelVisible,
    });

  const labels = useMemo(() => new Map(nodes.map((node) => [node.id, node.label])), [nodes]);
  const nameOf = useCallback((id: string) => labels.get(id) ?? id, [labels]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    return () => {
      if (!isMapLayoutMorphArmed()) return;
      const ground = readOntologyMapTokensOrNull()?.canvasBgNear ?? "transparent";
      const bitmap = copyCanvasAtCssSize(canvas);
      composeNeuralSnapshot(canvas, bitmap);
      publishMapLayoutSnapshot({ marks: readLayoutMarks(), bitmap, ground });
    };
  }, [canvasRef, readLayoutMarks]);

  /*
   * Publishes the open panels' measured insets (`measureCanvasInsets`) as
   * `--map-live-inset-left/right` so overlays stop at the panel edge. Re-read when the panel flips,
   * once its entrance has come to rest, and on resize.
   */
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const publish = () => {
      const box = canvas.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return;
      const insets = measureCanvasInsets(canvas, { x: box.x, y: box.y, width: box.width, height: box.height });
      container.style.setProperty("--map-live-inset-left", `${insets.left}px`);
            container.style.setProperty("--map-live-inset-right", `${insets.right}px`);
        };
        publish();
        const stopSettle = whenChromeSettles(publish);
        window.addEventListener("resize", publish);
        return () => {
            stopSettle();
            window.removeEventListener("resize", publish);
        };
    }, [canvasRef, containerRef, detailPanelVisible]);
  const canvasLandingRef = useCallback((canvas: HTMLCanvasElement | null) => {
    canvasRef.current = canvas;
    if (!isAside) landMapCanvasFocus(canvas);
  }, [canvasRef, isAside]);
  const containerLandingRef = useCallback((container: HTMLDivElement | null) => {
    containerRef.current = container;
    standRef.current = container;
  }, [containerRef]);
  useMapKeys(canvasRef, isAside || props.keysBlocked === true, handleKeyDown);
    return (<div ref={containerLandingRef} onWheelCapture={isAside ? leaveToThePage : undefined} data-testid="ontology-map" data-map-engine="canvas-2d" data-minimal={minimal ? "true" : "false"} data-source-node-count={nodes.length} data-map-lens={spotlightIds ? mapLensKind : props.lensMarks ? "workarounds" : undefined} data-path-node-count={mapLensKind === "path" ? spotlightIds?.size : undefined} data-path-edge-count={mapLensKind === "path" ? pathEdgeIds?.size ?? 0 : undefined} data-preview-edge={previewEdge
            ? `${previewEdge.sourceId}>${previewEdge.targetId}:${previewEdge.relationType}`
            : undefined} data-preview-phase={previewEdge?.phase}
    // While an overlay is open the canvas is excluded from the aria tree
    // and Tab traversal (inert blocks the pointer too). INDEX and the datasheet
    // are the alternative list.
    aria-hidden={overlayOpen} inert={overlayOpen} style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas ref={canvasLandingRef} data-testid="ontology-map-canvas"
    /* The marker `G M` uses to find this canvas and focus it — the full reason is
       in `shared/lib/map-canvas/focus-map-canvas.ts`. `data-testid` belongs to the tests and
       is never used as a runtime selector. */
    data-surface-role={isAside ? undefined : MAP_CANVAS_SURFACE_ROLE}
    /**
     * `group` rather than `role="application"`: `application` removes assistive technology's default
     * key handling, and only the four arrows are swallowed. Not `img`: the canvas is draggable and
     * keyboard-walkable.
     */
    role={canvasLabel ? "group" : undefined} aria-label={canvasLabel} tabIndex={canvasLabel ? 0 : undefined}
    // `cursor-grab` must be a class, not an inline style: an inline default is erased by `style.cursor
    // = ""` when a drag ends, while the class restores `grab` by cascade.
    // The keyboard stands on the chosen concept, whose ring says so; only with none chosen is it on the
    // whole map, and the frame says that.
    className={focus.selectedSlug !== null ? "cursor-grab outline-none" : "cursor-grab outline-none data-[keyboard-focus=true]:outline-2 data-[keyboard-focus=true]:outline-solid data-[keyboard-focus=true]:-outline-offset-2 data-[keyboard-focus=true]:outline-[color:var(--color-indigo-focus-ring)]"} style={{
            display: "block",
            width: "100%",
            height: "100%",
            // The map takes every drag, so the browser starts no scroll or zoom of its own.
            touchAction: "none",
        }} onPointerDown={(event) => {
            delete event.currentTarget.dataset.keyboardFocus;
            handlePointerDown(event);
        }}
    // Decided once, as focus arrives: a key pressed on a canvas a click focused must not draw the frame.
    onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) event.currentTarget.dataset.keyboardFocus = "true"; }}
    onBlur={(event) => { delete event.currentTarget.dataset.keyboardFocus; }} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerCancel} onPointerLeave={handlePointerLeave} onContextMenu={handleContextMenu}
    onKeyDown={handleKeyDown}/>
      {/* The orbit "expand" button — anchored to canvas coordinates (the loop
                  refreshes the transform every frame). Hidden by default; shown only when the
                  focused node has children and sits outside a realm. No radial menu — one
                  button. A microtooltip on hover (one plain line). */}
      {onEnterRealm && !detailPanelVisible ? (<button ref={realmEnterButtonRef} type="button" data-testid="topology-realm-enter-button" aria-label={realmEnterLabel}
        /**
         * Not a tab stop while invisible: the button hides through `opacity` and `pointerEvents` only, and
         * `opacity: 0` leaves it focusable. With `pointer-events: none` it drops out of tab order and
         * screen readers.
         */
        tabIndex={-1} aria-hidden className={controlClass({ shape: "icon", className: `${props.indexExpanded ? "max-md:hidden " : ""}group absolute left-0 top-0 z-40 flex h-7 w-7 rounded-full border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] text-[color:var(--map-indigo-bright)] shadow-[var(--map-panel-shadow)] transition-[opacity,background-color] hover:bg-[color:var(--map-panel-row-hover)]` })} style={{ opacity: 0, pointerEvents: "none" }}>
          <Orbit size={ICON_SIZE.md} aria-hidden/>
          {/* Tooltip is not drawn in 3D: the button follows the node's projected position, which keeps moving
             in the dome, so the text would slide. Only the explanation is disabled; the button and its
             `aria-label` are unchanged. */}
          {realmEnterTooltip && !view3d ? (<span role="tooltip" className="pointer-events-none absolute left-1/2 top-full mt-2 hidden -translate-x-1/2 whitespace-nowrap rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] px-2 py-1 text-label font-[var(--font-weight-signature)] text-[color:var(--map-panel-text-primary)] shadow-[var(--map-panel-shadow)] group-hover:block">
              {realmEnterTooltip}
            </span>) : null}
        </button>) : null}
      {view3d && props.domeLightLegend ? props.domeLightLegend : null}
      {/* The inspector docks against the same right edge the names favour, and the
                  reader is looking at one concept, so the names step aside while it is open. */}
      {props.agentMarksFolder && props.agentTagWords && !view3d ? <AgentTags motion={agentMotion} words={props.agentTagWords} nameOf={nameOf} onShow={showNode} canvasRef={canvasRef}/> : null}
      {noticePresence.mounted && notice ? (<div key={notice.key} data-walk-notice="" {...transientSurface("notice")}
        /* Read by assistive technology, and non-existent to pointer and focus. */
        role="status" aria-live="polite" data-state={noticePresence.exiting ? "closed" : "open"} className={[
                reducedMotion ? "overlay-fade-only" : "overlay-spring-surface",
                "pointer-events-none absolute z-40 max-w-[240px] -translate-x-1/2 -translate-y-full rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] px-2.5 py-1.5 text-label text-[color:var(--map-panel-text-primary)] shadow-[var(--map-panel-shadow)]"
            ].join(" ")} style={{
                left: notice.x,
                // Raised **above** the node — below it is the label's place (`LABEL_OFFSET`).
                top: notice.y - WALK_NOTICE_NODE_GAP,
                ["--overlay-spring-origin" as string]: "center bottom",
            }}>
          {walkNoticeLabel}
        </div>) : null}
      {shownFailure ? <ArrangeFailedNotice code={shownFailure.code} onArrangeAgain={shownFailure.arrangeAgain} canvasRef={canvasRef}/> : null}
      {clusterHint ? (<span data-testid="topology-cluster-hint" style={{
                position: "absolute",
                width: 1,
                height: 1,
                padding: 0,
                margin: -1,
                overflow: "hidden",
                clip: "rect(0 0 0 0)",
                whiteSpace: "nowrap",
                border: 0,
            }}>
          {clusterHint}
        </span>) : null}
    </div>);
}
