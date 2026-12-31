import type { MapNavigationSpeed } from "@/shared/lib/preferences/map-navigation-speed-preferences";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject
} from "react";
import type { CameraAxes, CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { HeldCameraSeam } from "../camera/held-camera";
import { createFreeCameraReport, type FreeCameraMove } from "./free-camera-report";
import {
  collectCanvasObstacles,
  computeFreeArea,
  measureCanvasInsets,
  type Rect,
} from "../../interaction/free-area";
import {
  pickInitialFocus,
  pickNeighborInDirection,
  shouldAnnounceDeadEnd,
  walkDirectionForKey,
} from "../../interaction/keyboard-walk";
import { listenForGesturePinch } from "@/shared/lib/map-canvas/pointer/gesture-pinch";
import { keyboardZoomIntent } from "@/shared/lib/map-canvas/pointer/keyboard-zoom";
import { createPinchWheelStream } from "@/shared/lib/map-canvas/pointer/wheel";
import { type PointerMachineState } from "@/shared/lib/map-canvas/pointer/pointer-state-machine";
import { type CameraTween, type CameraTweenEase, type ZoomEase } from "../../model/camera/camera-easing";
import type { SelectionSource } from "../../model/camera/flat-selection-camera";
import { keyboardZoomTarget } from "../../model/camera/keyboard-zoom-target";
import type { ClusterChip } from "../../model/layout/density-gate";
import { commitDomeEntrySweep } from "../../model/dome-view/frame";
import { domeNodePlace, type DomeRuntime } from "../../model/dome-view/runtime";
import { type ForceSimulation } from "../../interaction/drag-relaxation/force-simulation";
import {
  type DepthParallaxOffset
} from "../../model/realm/realm-depth-parallax";
import { HITTABLE_MIN_TIER_ALPHA, type TierRevealConfig } from "../../model/visibility/tier-visibility";
import type { ClusterBarLabels } from "../../render/cluster-chips/control-placement";
import { centerForInsets } from "../camera/target/safe-insets";
import { lastDrawnNodeAlphas } from "../frame-draw/topology-frame-draw";
import { computeEffectiveCameraScaleMax, computeEffectiveCameraScaleMin, drawsFlatGraph } from "../camera/target/zoom-range";
import { createTopologyPointerHandlers } from "./topology-pointer-handlers";
import type { HoverAvoidRect, NodeDragState, TopologyPointerHandlers } from "./topology-pointer-types";
import type { MapLensLine } from "../frame-draw/lens/lines/line-set";
import { readOntologyMapTokensOrNull } from "../../tokens/topology-read-tokens";
import { type TopologyWorld } from "../world/topology-world";

interface Dependencies {
  navigationSpeed: MapNavigationSpeed;
  worldRef: RefObject<TopologyWorld | null>;
  cameraRef: RefObject<CameraAxes>;
  cameraTargetRef: RefObject<CameraTarget>;
  cameraTweenRef: RefObject<CameraTween | null>;
  zoomEaseRef: RefObject<ZoomEase | null>;
  dampingRef: RefObject<number>;
  cameraAngularFreqRef: RefObject<number | null>;
  viewportRef: RefObject<{ width: number; height: number; dpr: number; }>;
  pointerMachineRef: RefObject<PointerMachineState>;
  dragHistoryRef: RefObject<{ x: number; y: number; t: number; }[]>;
  domeGripRef: RefObject<boolean>;
  camStartAtDownRef: RefObject<{ x: number; y: number; }>;
  canvasRectRef: RefObject<{ left: number; top: number; } | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  focusedSlugRef: RefObject<string | null>;
  hoveredNodeIdRef: RefObject<string | null>;
  rippleStartRef: RefObject<Map<string, number>>;
  reducedMotionRef: RefObject<boolean>;
  userDrivenCameraRef: RefObject<boolean>;
  cameraGestureRevisionRef: RefObject<number>;
  simRef: RefObject<ForceSimulation | null>;
  heatRef: RefObject<number>;
  nodeDragRef: RefObject<NodeDragState | null>;
  dragAffectedSetRef: RefObject<{ draggedId: string; oneHop: ReadonlySet<string>; twoHop: ReadonlySet<string>; } | null>;
  dragStartPosRef: RefObject<{ x: number; y: number; } | null>;
  overviewScaleRef: RefObject<number>;
  activeTouchesRef: RefObject<Map<number, { x: number; y: number; }>>;
  pinchRef: RefObject<{ dist: number; midX: number; midY: number; } | null>;
  hoveredEdgeRef: RefObject<{ sourceId: string; targetId: string; relationType: string; declaredBySlug: string | null; } | null>;
  selectedEdgeRef: RefObject<{ sourceId: string; targetId: string; relationType?: string; } | null>;
  clusterChipsRef: RefObject<readonly ClusterChip[]>;
  lastTapRef: RefObject<{ nodeId: string; at: number; x?: number; y?: number; } | null>;
  clusterBarLabelsRef: RefObject<ClusterBarLabels | null>;
  clusteredIdsRef: RefObject<ReadonlySet<string>>;
  hoveredClusterIdRef: RefObject<string | null>;
  realmParallaxRef: RefObject<{ depthById: ReadonlyMap<string, number>; depth2: DepthParallaxOffset; depth3: DepthParallaxOffset; } | null>;
  realmTierKindsRef: RefObject<ReadonlyMap<string, "capability" | "domain" | "element" | "project"> | null>;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  neuralRampRef: RefObject<number>;
  tierRevealRef: RefObject<TierRevealConfig>;
    pathEdgeIdsRef: RefObject<ReadonlySet<string> | null>;
  visitedTrailRef: RefObject<readonly string[]>;
  onSelect: ((slug: string, source: SelectionSource) => void) | undefined;
  onSelectEdge: ((edge: { sourceId: string; targetId: string; relationType: string; declaredBySlug: string | null; }) => void) | undefined;
  onLensLinePress: ((line: MapLensLine) => void) | undefined;
  onLensLinePoint: ((line: MapLensLine | null) => void) | undefined;
  onHoverEdge: ((edge: { sourceId: string; targetId: string; relationType: string; declaredBySlug: string | null; } | null, position: { x: number; y: number; avoid: readonly HoverAvoidRect[]; } | null) => void) | undefined;
  onPaneClick: (() => void) | undefined;
  onContextMenuNode: ((slug: string, position: { x: number; y: number; }) => void) | undefined;
  onContextMenuPane: ((position: { x: number; y: number; }) => void) | undefined;
  onToggleCluster: ((parentId: string) => void) | undefined;
  onHoverCluster: ((cluster: { parentId: string; count: number; descendantTotal: number; expanded: boolean; position: { x: number; y: number; }; } | null) => void) | undefined;
  egoRevealBatchesRef: RefObject<number>;
  clusterRevealBatchesRef: RefObject<Map<string, number>>;
  realmEnterButtonRef: RefObject<HTMLButtonElement | null> | undefined;
  realmEnterTargetRef: RefObject<string | null>;
  onEnterRealmRef: RefObject<((slug: string) => void) | undefined>;
  lastInputMsRef: RefObject<number>;
  lastActiveMsRef: RefObject<number>;
  onWalkDeadEnd: ((point: { x: number; y: number; } | null) => void) | null;
  runOverviewFit: () => void;
  /** Showing the whole map is the person's own move: no path, set or lens takes them back from it. */
  letBorrowedPlaceGo: () => void;
  beginCameraTween: (target: CameraTarget, durationOverrideMs?: number, ease?: CameraTweenEase) => void;
  flyToNode: (slug: string) => void;
  /** A reopened camera, let go by the person's first move of its view. */
  heldCamera: HeldCameraSeam;
  /** Where the person's moves of the free camera are reported (`free-camera-report.ts`). */
  onFreeCameraMoveRef: RefObject<FreeCameraMove | undefined>;
}

/** Bind pointer, wheel, keyboard walk, and realm-entry input; clean up native listeners. */
export function useTopologyInput({
  navigationSpeed,
  worldRef,
  cameraRef,
  cameraTargetRef,
  cameraTweenRef,
  zoomEaseRef,
  dampingRef,
  cameraAngularFreqRef,
  viewportRef,
  pointerMachineRef,
  dragHistoryRef,
  domeGripRef,
  camStartAtDownRef,
  canvasRectRef,
  canvasRef,
  focusedSlugRef,
  hoveredNodeIdRef,
  rippleStartRef,
  reducedMotionRef,
  userDrivenCameraRef,
  cameraGestureRevisionRef,
  simRef,
  heatRef,
  nodeDragRef,
  dragAffectedSetRef,
  dragStartPosRef,
  overviewScaleRef,
  activeTouchesRef,
  pinchRef,
  hoveredEdgeRef,
  selectedEdgeRef,
  clusterChipsRef,
  lastTapRef,
  clusterBarLabelsRef,
  clusteredIdsRef,
  hoveredClusterIdRef,
  realmParallaxRef,
  realmTierKindsRef,
  domeRuntimeRef,
  neuralRampRef,
  tierRevealRef, pathEdgeIdsRef,
  visitedTrailRef,
  onSelect,
  flyToNode,
  onSelectEdge,
  onLensLinePress,
  onLensLinePoint,
  onHoverEdge,
  onPaneClick,
  onContextMenuNode,
  onContextMenuPane,
  onToggleCluster,
  onHoverCluster,
  egoRevealBatchesRef,
  clusterRevealBatchesRef,
  realmEnterButtonRef,
  realmEnterTargetRef,
  onEnterRealmRef,
  lastInputMsRef,
  lastActiveMsRef,
  onWalkDeadEnd,
  runOverviewFit,
  letBorrowedPlaceGo,
  beginCameraTween,
  heldCamera,
  onFreeCameraMoveRef,
}: Dependencies) {

  // refs below are only dereferenced inside the returned event-handler
  // closures (pointerdown/move/up/wheel), never synchronously during this
  // render — `createTopologyPointerHandlers` is a plain closure factory, not
  // a render-time read; the lint rule can't see into the imported function body.
  /* eslint-disable react-hooks/refs */
  const handlersRef = useRef<TopologyPointerHandlers | null>(null);
  const navigationSpeedRef = useRef(navigationSpeed);
  const pinchWheelRef = useRef(createPinchWheelStream());

  const handlers = createTopologyPointerHandlers({
    navigationSpeedRef,
    pinchWheelRef,
    worldRef,
    cameraRef,
    cameraTargetRef,
    cameraTweenRef,
    zoomEaseRef,
    dampingRef,
    cameraAngularFreqRef,
    viewportRef,
    pointerMachineRef,
    dragHistoryRef,
    domeGripRef,
    camStartAtDownRef,
    canvasRectRef,
    canvasRef,
    focusedSlugRef,
    hoveredNodeIdRef,
    rippleStartRef,
    reducedMotionRef,
    userDrivenCameraRef,
    cameraGestureRevisionRef,
    simRef,
    heatRef,
    nodeDragRef,
    dragAffectedSetRef,
    dragStartPosRef,
    overviewScaleRef,
    activeTouchesRef,
    pinchRef,
    hoveredEdgeRef,
    selectedEdgeRef,
    clusterChipsRef,
    lastTapRef,
    clusterBarLabelsRef,
    clusteredIdsRef,
    hoveredClusterIdRef,
    realmParallaxRef,
    realmTierKindsRef,
    domeRuntimeRef,
    neuralRampRef,
    tierRevealRef,
    pathEdgeIdsRef,
    visitedTrailRef,
    onSelect,
    onFlyToNode: flyToNode,
    onSelectEdge,
    onLensLinePress,
    onLensLinePoint,
    onHoverEdge,
    onPaneClick,
    onContextMenuNode,
    onContextMenuPane,
    onToggleCluster,
    onHoverCluster,
    // A "neighbours +N" chip click lights the next neighbour batch
    // (session-only). The click gesture just kept the canvas active (inside the
    // idle grace window), so the next frame redraws with the new batch — no
    // separate wake needed.
    onExpandEgoNeighbors: () => {
      egoRevealBatchesRef.current += 1;
    },
    // A "+N more" chip click increments that parent's batch count
    // (session-only, not persisted to the URL). Same as above: the click kept
    // the canvas active, so the next frame redraws the new batch with its
    // DOI-ordered stagger.
    onExpandClusterBatch: (parentId: string) => {
      const map = clusterRevealBatchesRef.current;
      map.set(parentId, (map.get(parentId) ?? 1) + 1);
    },
  });

  /* eslint-enable react-hooks/refs */
  // Lets the inspection hook (`edgeAt`) see the latest handlers from inside an
  // effect with empty deps. Written in an effect rather than during render:
  // this repo's lint blocks ref writes during render, rightly — render must be
  // pure.
  useEffect(() => {
    handlersRef.current = handlers;
    navigationSpeedRef.current = navigationSpeed;
  });

  // A JSX `onWheel` prop binds to React's passive delegated listener, where `preventDefault()` throws on every tick and does not
  // stop the page scrolling; the SAME handler is attached natively with `{ passive: false }`. `handleWheelRef` always points at the
  // latest closure so the effect stays mount-only (`handlers` is not memoized, so it is no safe dep).
  const handleWheelRef = useRef(handlers.handleWheel);

  // `noteInput` is declared further down; the mount-only listener reaches it
  // through this ref (kept in sync by the effect beside noteInput's declaration).
  const wheelNoteInputRef = useRef<() => void>(() => { });
  const freeCameraReportRef = useRef<((settled: boolean, pointer?: boolean) => void) | null>(null);
  useEffect(() => {
    freeCameraReportRef.current = createFreeCameraReport({ cameraTargetRef, cameraGestureRevisionRef, domeRuntimeRef, heldCamera, onFreeCameraMoveRef });
  }, [cameraTargetRef, cameraGestureRevisionRef, domeRuntimeRef, heldCamera, onFreeCameraMoveRef]);
  const reportFreeCamera = useCallback((settled: boolean, pointer = false) => freeCameraReportRef.current?.(settled, pointer), []);

  useEffect(() => {
    handleWheelRef.current = handlers.handleWheel;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // The native listener must go through `noteInput` like every other input path, else wheel zoom leaves
    // `lastInputMs` stale and the ambient factor stays 0 after ambient sleep.
    const listener = (e: WheelEvent) => {
      wheelNoteInputRef.current();
      handleWheelRef.current(e);
      reportFreeCamera(false);
    };
    canvas.addEventListener("wheel", listener, { passive: false });
    const stopGesturePinch = listenForGesturePinch(canvas, (ratio, clientX, clientY) => {
      wheelNoteInputRef.current();
      handlersRef.current?.handleGesturePinch(ratio, clientX, clientY);
      reportFreeCamera(false);
    });
    return () => {
      canvas.removeEventListener("wheel", listener);
      stopGesturePinch();
    };
  }, [canvasRef, reportFreeCamera]);

  // Clicking the orbit enter button enters the realm of the slug currently
  // targeted. rAF updates the button's position every frame; the target slug is
  // shared through `realmEnterTargetRef`.
  useEffect(() => {
    const button = realmEnterButtonRef?.current;
    if (!button) return;
    const listener = (e: MouseEvent) => {
      e.stopPropagation();
      const slug = realmEnterTargetRef.current;
      if (slug) onEnterRealmRef.current?.(slug);
    };
    button.addEventListener("click", listener);
    return () => button.removeEventListener("click", listener);
  }, [onEnterRealmRef, realmEnterButtonRef, realmEnterTargetRef]);

  /**
   * The ambient-sleep wake signal: records when pointer or wheel input arrived. It wraps the returned handlers at one boundary,
   * the surface this hook hands outward, because planting the call at each site in `createTopologyPointerHandlers` lets a new handler omit it.
   */
  const noteInput = useCallback(() => {
    lastInputMsRef.current = performance.now();
    // Writing the activity clock wakes a sleeping loop.
    lastActiveMsRef.current = lastInputMsRef.current;
  }, [lastActiveMsRef, lastInputMsRef]);

  useEffect(() => {
    wheelNoteInputRef.current = noteInput;
  }, [noteInput]);

  /**
   * Announces a dead end when no connected node lies in the arrow-key direction (no wrap-around).
   * Wording and toast stay out of this widget (tests have no provider); only `onWalkDeadEnd` goes out.
   */
  const onWalkDeadEndRef = useRef(onWalkDeadEnd);

  useEffect(() => {
    onWalkDeadEndRef.current = onWalkDeadEnd;
  });

  /** When it last announced, so holding an arrow key does not repeat itself. */
  const deadEndAtRef = useRef<number | null>(null);

  const announceDeadEnd = useCallback(() => {
    const now = performance.now();
    if (!shouldAnnounceDeadEnd(deadEndAtRef.current, now)) return;
    deadEndAtRef.current = now;
    /*
     * Sends the blocked node's screen position, from the formula the `nodes()` window and draw already
     * share. When none can be produced it sends `null` and the receiver shows nothing.
     */
    const world = worldRef.current;
    const camera = cameraRef.current;
    const id = focusedSlugRef.current;
    const node = world && id ? world.nodeById.get(id) : null;
    const { width, height } = viewportRef.current;
    const point =
      node && camera && width > 0 && height > 0
        ? {
          x: (node.x - camera.x.value) * camera.scale.value + width / 2,
          y: (node.y - camera.y.value) * camera.scale.value + height / 2,
        }
        : null;
    onWalkDeadEndRef.current?.(point);
  }, [cameraRef, focusedSlugRef, viewportRef, worldRef]);

  /**
   * Arrow keys walk the graph by moving the selection, identical in meaning to a click (indigo already
   * means selected, so no separate focus ring). Collapsed nodes are skipped: a chip replaced them.
   */
  const handleKeyDown = useCallback((e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    /*
     * Fly-to keys, the twin of the double-click: Enter zooms to the selected node; on the 3D dome Home
     * flies back or frames the whole structure, and Esc flies back too and still reaches its other handlers.
     */
    if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      const dome = domeRuntimeRef.current;
      const focused = focusedSlugRef.current;
      if (e.key === "Enter" && focused !== null) {
        e.preventDefault();
        if (dome !== null && dome.active) {
          dome.flyRequest = { slug: focused };
          lastActiveMsRef.current = performance.now();
        } else flyToNode(focused);
        return;
      }
      if (dome !== null && dome.active && e.key === "Home") {
        e.preventDefault();
        dome.flyRequest = { slug: null };
        lastActiveMsRef.current = performance.now();
        return;
      }
      if (dome !== null && dome.active && e.key === "Escape" && dome.flight !== null) {
        dome.flyRequest = { slug: null };
        lastActiveMsRef.current = performance.now();
      }
    }
    const zoomIntent = keyboardZoomIntent(e, navigationSpeedRef.current.zoom);
    if (zoomIntent !== null) {
      e.preventDefault();
      if (zoomIntent.kind === "fit") {
        // The usual framing again: a reopened camera goes, and the view keeps no camera of its own.
        heldCamera.letGo();
        letBorrowedPlaceGo();
        runOverviewFit();
        onFreeCameraMoveRef.current?.(domeRuntimeRef.current?.active ? "neural" : "flat", null, true);
        return;
      }
      const tokens = readOntologyMapTokensOrNull();
      if (!tokens) return;
      const target = cameraTargetRef.current;
      const overviewEntryScale = overviewScaleRef.current * tokens.overviewEntryRatio;
      const scaleMax = computeEffectiveCameraScaleMax(overviewEntryScale, tokens.cameraMaxZoomRatio, tokens.cameraScaleMax, worldRef.current?.dialScaleMax ?? undefined);
      let scaleMin = computeEffectiveCameraScaleMin(overviewEntryScale, tokens.cameraMinZoomRatio, tokens.cameraScaleMin, drawsFlatGraph(worldRef.current));
      const dome = domeRuntimeRef.current;
      let running = cameraTweenRef.current;
      if (dome !== null && dome.active) {
        if (dome.fitScale !== null) scaleMin = Math.min(scaleMin, dome.fitScale);
        commitDomeEntrySweep(dome);
        // The key stops a turn of the model, and the place the camera was going to was chosen for the turned pose.
        if (dome.poseTween !== null) running = null;
        dome.poseTween = null;
      }
      const tscale = Math.min(scaleMax, Math.max(scaleMin, target.tscale * zoomIntent.factor));
      if (Math.abs(tscale - target.tscale) < 1e-6) return;
      const camera = cameraRef.current;
      const { width, height } = viewportRef.current;
      const selectedNode = worldRef.current?.nodeById.get(focusedSlugRef.current ?? "");
      const selected = domeNodePlace(dome, selectedNode) ?? selectedNode ?? null;
      const { target: next, held, offset } = keyboardZoomTarget(camera, running, selected, { width, height }, tscale);
      cameraTargetRef.current = next;
      userDrivenCameraRef.current = true;
      cameraGestureRevisionRef.current += 1;
      dampingRef.current = tokens.cameraDampingDefault;
      cameraAngularFreqRef.current = tokens.cameraSpringAngFreqInteractive;
      if (running !== null) {
        beginCameraTween(next, undefined, "out");
        return;
      }
      cameraTweenRef.current = null;
      zoomEaseRef.current = {
        target: next,
        anchorX: width / 2 + offset.x,
        anchorY: height / 2 + offset.y,
        worldX: held.x,
        worldY: held.y,
        fromScale: camera.scale.value,
        startMs: Math.min(performance.now(), e.timeStamp > 0 ? e.timeStamp : Infinity),
      };
      cameraRef.current = {
        ...camera,
        x: { value: camera.x.value, velocity: 0 },
        y: { value: camera.y.value, velocity: 0 },
      };
      return;
    }
    const direction = walkDirectionForKey(e.key);
    if (!direction) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;

    const world = worldRef.current;
    const camera = cameraRef.current;
    if (!world || !camera) return;

    const clustered = clusteredIdsRef.current;
    const visible = (id: string) => !clustered.has(id);

    const currentId = focusedSlugRef.current;
    let nextId: string | null = null;

    if (currentId === null || !world.nodeById.has(currentId)) {
      // With no focus, start from **what is being looked at**: the camera's
      // x/y are the world coordinates of the screen centre (the same formula
      // the `nodes()` window uses). Only what the last frame drew is looked at:
      // a concept this zoom fades out is not, and a press could not take it either.
      const drawn = lastDrawnNodeAlphas();
      nextId = pickInitialFocus(
        world.nodes
          .filter((n) => visible(n.id) && (drawn.get(n.id) ?? 1) >= HITTABLE_MIN_TIER_ALPHA)
          .map((n) => ({ id: n.id, x: n.x, y: n.y })),
        { x: camera.x.value, y: camera.y.value });
    } else {
      const from = world.nodeById.get(currentId);
      if (!from) return;
      /*
       * Reachable means connected neighbours plus siblings (same parent): domains ringing the project have
       * no edges to each other. Parentless roots count as siblings of each other.
       */
      const candidateIds = new Set<string>(world.neighborMap.get(currentId) ?? []);
      for (const node of world.nodes) {
        if (node.id === currentId) continue;
        if (node.parentId === from.parentId) candidateIds.add(node.id);
      }
      const candidates: { id: string; x: number; y: number; }[] = [];
      for (const id of candidateIds) {
        if (!visible(id)) continue;
        const node = world.nodeById.get(id);
        if (node) candidates.push({ id: node.id, x: node.x, y: node.y });
      }
      if (candidates.length === 0) {
        // A node with nowhere to go. Say why, rather than doing nothing.
        e.preventDefault();
        announceDeadEnd();
        return;
      }
      nextId = pickNeighborInDirection({ id: from.id, x: from.x, y: from.y }, candidates, direction);
    }

    // The arrow keys are ours: the page must not scroll even when there is no
    // neighbour in that direction.
    e.preventDefault();
    if (nextId === null) {
      announceDeadEnd();
      return;
    }

    const target = world.nodeById.get(nextId);
    if (!target) return;
    onSelect?.(nextId, "arrow");

    /*
     * The camera only follows, and only when the focus is about to leave the free area; recentring on
     * every step would keep the map sliding. Test and target both use the free area.
     */
    const { width, height } = viewportRef.current;
    const canvasElement = canvasRef.current;
    if (width > 0 && height > 0 && canvasElement) {
      const scale = camera.scale.value;
      const canvasBox = canvasElement.getBoundingClientRect();
      const canvasRect: Rect = {
        x: canvasBox.x,
        y: canvasBox.y,
        width: canvasBox.width,
        height: canvasBox.height,
      };
      const obstacles = collectCanvasObstacles(canvasElement, canvasRect);
      const free = computeFreeArea(canvasRect, obstacles);

      // Is the focus comfortably inside the free area (compared in document
      // coordinates).
      const sx = canvasBox.x + (target.x - camera.x.value) * scale + width / 2;
      const sy = canvasBox.y + (target.y - camera.y.value) * scale + height / 2;
      const margin = Math.min(free.width, free.height) * 0.18;
      const outside =
        sx < free.x + margin ||
        sx > free.x + free.width - margin ||
        sy < free.y + margin ||
        sy > free.y + free.height - margin;
      if (outside) {
        /*
         * The target comes from the camera-math formula (`centerForInsets`); a local copy would be the one that goes missing (the focus dive
         * was). The free area stays only in the "has it gone outside" test, which needs a containing rectangle that insets cannot express.
         */
        const centered = centerForInsets(target.x, target.y, { ...measureCanvasInsets(canvasElement, canvasRect), top: 0, bottom: 0 }, scale);
        const cameraTarget = { tx: centered.tx, ty: centered.ty, tscale: scale };
        /*
         * Starting the tween alone is not enough: when it ends the spring takes over from `cameraTargetRef`, and a stale one pulls the
         * camera back to the old target (measured: the node 188 px off the free area's centre). Every programmatic path sets both.
         */
        cameraTargetRef.current = cameraTarget;
        userDrivenCameraRef.current = false;
        beginCameraTween(cameraTarget);
      }
    }
  }, [worldRef, cameraRef, clusteredIdsRef, focusedSlugRef, onSelect, viewportRef, canvasRef, cameraTargetRef, cameraTweenRef, zoomEaseRef, overviewScaleRef, domeRuntimeRef, lastActiveMsRef, userDrivenCameraRef, cameraGestureRevisionRef, dampingRef, cameraAngularFreqRef, beginCameraTween, runOverviewFit, letBorrowedPlaceGo, announceDeadEnd, flyToNode, heldCamera, onFreeCameraMoveRef]);

  const wrappedHandlers = useMemo(
    () => ({
      handleKeyDown: (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
        noteInput();
        handleKeyDown(e);
        reportFreeCamera(false);
      },
      handlePointerDown: (e: ReactPointerEvent<HTMLCanvasElement>) => {
        noteInput();
        handlers.handlePointerDown(e);
        reportFreeCamera(false);
      },
      handlePointerMove: (e: ReactPointerEvent<HTMLCanvasElement>) => {
        noteInput();
        handlers.handlePointerMove(e);
        reportFreeCamera(false, true);
      },
      handlePointerUp: (e?: ReactPointerEvent<HTMLCanvasElement>) => {
        noteInput();
        handlers.handlePointerUp(e);
        reportFreeCamera(true, true);
      },
      handleWheel: (e: WheelEvent) => {
        noteInput();
        handlers.handleWheel(e);
        reportFreeCamera(false);
      },
    }),
    [handlers, noteInput, handleKeyDown, reportFreeCamera]);
    return { handlersRef, handlers, wrappedHandlers };
}
