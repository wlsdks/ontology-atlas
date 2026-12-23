import { branchFocusTarget, branchTargetLeash } from "./branch-frame/target";
import { selectionSlideTarget } from "./branch-frame/selection-margin";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type RefObject
} from "react";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import type { CameraAxes, CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { type CameraTween, type CameraTweenEase } from "../../model/camera/camera-easing";
import { recordSelectionCamera, selectionZoomBase, type SelectionCamera } from "../../model/camera/flat-selection-camera";
import type { DomeRuntime } from "../../model/dome-view/runtime";
import type { DomeModel } from "../../model/dome-view/dome-shapes";
import { isPathTargetPick, type TopologyMapLensKind } from "../../model/visibility/path-lens";
import {
  type RealmTransitionState
} from "../../model/realm/realm-transition";
import { resolveViewportReframeMode } from "../../model/camera/viewport-reframe";
import { spotlightRevealsHidden } from "../../model/visibility/tier-visibility";
import { landTierAssembly } from "../../morph/tier-assembly";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { measureBottomFitObstacle } from "../../interaction/free-area";
import { computeLensFitTarget, computeOverviewCameraTarget, computeOverviewFitScale, type LensFitBand } from "./target/fit-targets";
import { computeFocusCameraTarget } from "./target/focus-fit";
import { type FocusLeashPx } from "./target/pan-leash";
import {
  foldedPanelTokens,
  overviewBoundsFor,
  overviewFitTokens
} from "./topology-overview-fit";
import { readOntologyMapTokensOrNull } from "../../tokens/topology-read-tokens";
import { realmCameraTarget, realmVisibleBounds, type RealmRuntimeData } from "../world/realm/topology-realm-runtime";
import { computeDrawnSpineBounds, computePathPickBounds } from "../world/framing/world-bounds";
import { dialOverviewFit } from "../world/framing/dial-world-framing";
import { type TopologyWorld } from "../world/topology-world";
import { liveDialFocusFrame } from "./use-topology-focus-navigation";
import {
  type ViewportReframeMotion
} from "./use-topology-viewport-lifecycle";

interface Dependencies {
  focusLeashPxRef?: RefObject<FocusLeashPx | null>;
  runOverviewFit: () => void;
  worldRef: RefObject<TopologyWorld | null>;
  viewportRef: RefObject<{ width: number; height: number; dpr: number; }>;
  hasInitializedRef: RefObject<boolean>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  realmDataRef: RefObject<RealmRuntimeData | null>;
  realmTransitionRef: RefObject<RealmTransitionState>;
  expandedParentsRef: RefObject<ReadonlySet<string>>;
  cameraTargetRef: RefObject<CameraTarget>;
  userDrivenCameraRef: RefObject<boolean>;
  dampingRef: RefObject<number>;
  cameraAngularFreqRef: RefObject<number | null>;
  beginCameraTween: (target: CameraTarget, durationOverrideMs?: number, ease?: CameraTweenEase) => void;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  domeFitTarget: (model: DomeModel, yaw: number, pitch: number, width: number, height: number, tokens: OntologyMapTokens) => CameraTarget | null;
  lastActiveMsRef: RefObject<number>;
  overviewFitRef: RefObject<"full" | "spine">;
  spotlightIdsRef: RefObject<ReadonlySet<string> | null>;
  /** While a lens with ranked concepts is open, the concepts the spotlight fit frames instead of the spotlight. */
  lensFitIdsRef: RefObject<ReadonlySet<string> | null>;
  runSpotlightFitRef: RefObject<(() => boolean) | null>;
  clusteredIdsRef: RefObject<ReadonlySet<string>>;
  cameraTokens: <T extends { safeInsetLeft: number; safeInsetRight: number; }>(tokens: T) => T;
  overviewScaleRef: RefObject<number>;
  initialFitTokensRef: RefObject<{ relayout: number; fitView: number; }>;
  relayoutToken: number;
  fitViewToken: number;
  mapLensKindRef: RefObject<TopologyMapLensKind>;
  mapLensKind: TopologyMapLensKind;
  constellationFocusId: string | null;
  constellationCameraRef: RefObject<{ returnTarget: CameraTarget; dataSourceKey: string | null; } | null>;
  dataSourceKey: string | null;
  cameraTweenRef: RefObject<CameraTween | null>;
  cameraRef: RefObject<CameraAxes>;
  spotlightFitToken: number;
  lastProcessedSpotlightFitTokenRef: RefObject<number | null>;
  pendingSpotlightFitRef: RefObject<boolean>;
  previousConstellationFocusIdRef: RefObject<string | null>;
  focusedSlugRef: RefObject<string | null>;
  selectedEdgeRef: RefObject<{ sourceId: string; targetId: string; relationType?: string; } | null>;
  domeFocusPendingRef: RefObject<{ slug: string | null; } | null>;
  reframeViewportRef: RefObject<((motion: ViewportReframeMotion) => boolean) | null>;
  selectionCameraRef: RefObject<SelectionCamera | null>;
  cameraGestureRevisionRef: RefObject<number>;
}

type SpotlightMotion = "tween" | "follow" | "snap";
function invokeSpotlightFit(ref: RefObject<(motion?: SpotlightMotion) => boolean>, motion?: SpotlightMotion) {
  return ref.current(motion);
}
function invokeViewportReframe(ref: RefObject<(motion: ViewportReframeMotion) => boolean>, motion: ViewportReframeMotion) {
  return ref.current(motion);
}

/**
 * The band a lens's ranks fit in: its overlay draws a rank only between the map's safe top and
 * bottom (`paintLensOverlay`), and above a strip the lens stands over the map's bottom
 * (`data-map-fit-obstacle="bottom"`).
 */
function lensFitBand(tokens: OntologyMapTokens, canvas: HTMLCanvasElement | null): LensFitBand {
  return { top: tokens.safeInsetTop, bottom: Math.max(tokens.safeInsetBottom, canvas ? measureBottomFitObstacle(canvas) : 0) };
}

/** Own overview, spotlight, constellation, and viewport camera navigation. */
export function useTopologyCameraNavigation({
  focusLeashPxRef,
  runOverviewFit,
  worldRef,
  viewportRef,
  hasInitializedRef,
  canvasRef,
  realmDataRef,
  realmTransitionRef,
  expandedParentsRef,
  cameraTargetRef,
  userDrivenCameraRef,
  dampingRef,
  cameraAngularFreqRef,
  beginCameraTween,
  domeRuntimeRef,
  lastActiveMsRef,
  overviewFitRef,
  spotlightIdsRef,
  lensFitIdsRef,
  runSpotlightFitRef, clusteredIdsRef,
  cameraTokens,
  overviewScaleRef,
  initialFitTokensRef,
  relayoutToken,
  fitViewToken,
  mapLensKindRef,
  mapLensKind,
  constellationFocusId,
  constellationCameraRef,
  dataSourceKey,
  cameraTweenRef,
  cameraRef,
  spotlightFitToken,
  lastProcessedSpotlightFitTokenRef,
  pendingSpotlightFitRef,
  previousConstellationFocusIdRef,
  focusedSlugRef,
  selectedEdgeRef,
  domeFocusPendingRef,
  reframeViewportRef,
  selectionCameraRef,
  cameraGestureRevisionRef,
}: Dependencies) {

  useEffect(() => {
    // Skip while both tokens still equal their captured mount-time values —
    // this effect's own mount-time fire (see `initialFitTokensRef` above).
    // `trySnapInitialCamera` already set the correct initial camera; this
    // effect should only react to an actual "fit view"/relayout click after.
    const initial = initialFitTokensRef.current;
    if (relayoutToken === initial.relayout && fitViewToken === initial.fitView) return;
    runOverviewFit();
  }, [relayoutToken, fitViewToken, runOverviewFit, initialFitTokensRef]);

  /**
   * A path frames its source and then itself, so leaving it gives back the camera the person had
   * before it, unless they moved the map since; opened on a path, the map has none and shows the whole.
   * No gesture has been counted when the map mounts. It stands above the spotlight fit, which runs in the same commit as a path that opens whole.
   */
  const beforePathRef = useRef<{ kind: TopologyMapLensKind; camera: CameraTarget | null; userDriven: boolean; gesture: number; folder: string | null }>({ kind: mapLensKind, camera: null, userDriven: false, gesture: 0, folder: dataSourceKey });
  useEffect(() => {
    const before = beforePathRef.current;
    if (before.kind === mapLensKind) return;
    beforePathRef.current = { kind: mapLensKind, camera: mapLensKind === "path" ? { ...cameraTargetRef.current } : null, userDriven: userDrivenCameraRef.current, gesture: cameraGestureRevisionRef.current, folder: dataSourceKey };
    // The lenses that frame something of their own take the camera from here.
    if (before.kind !== "path" || mapLensKind !== "recent" || before.folder !== dataSourceKey) return;
    if (before.gesture !== cameraGestureRevisionRef.current || domeRuntimeRef.current?.active || realmTransitionRef.current.phase !== "idle") return;
    // The path's source held the pan near itself; nothing does now.
    if (focusLeashPxRef) focusLeashPxRef.current = null;
    if (before.camera === null) {
      runOverviewFit();
      return;
    }
    const tokens = readOntologyMapTokensOrNull();
    if (!tokens) return;
    cameraTargetRef.current = before.camera;
    userDrivenCameraRef.current = before.userDriven;
    dampingRef.current = tokens.cameraDampingDefault;
    cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
    lastActiveMsRef.current = performance.now();
    beginCameraTween(before.camera);
  }, [beginCameraTween, cameraAngularFreqRef, cameraGestureRevisionRef, cameraTargetRef, dampingRef, dataSourceKey, domeRuntimeRef, focusLeashPxRef, lastActiveMsRef, mapLensKind, realmTransitionRef, runOverviewFit, userDrivenCameraRef]);

  /*
   * Spotlight fit: when the recent-changes lens turns on or its window changes, frame every spotlit
   * node. Fits once per token, never after a pan or zoom; with no spotlit nodes it does not move.
   * Returns `true` on success. "Not ready" lets the caller record debt; "nothing to fit" ends there.
   */
  const spotlightFitImplementation = (motion: SpotlightMotion = "tween"): boolean => {
    const lensIds = lensFitIdsRef.current;
    const lensFit = lensIds !== null && lensIds.size > 0;
    const ids = lensFit ? lensIds : spotlightIdsRef.current;
    if (ids === null || ids.size === 0 || (!lensFit && !spotlightRevealsHidden(mapLensKindRef.current, ids.size))) return true; // No debt to record.
    const tokens = readOntologyMapTokensOrNull();
    const world = worldRef.current;
    const { width, height } = viewportRef.current;
    if (!tokens || !world || width <= 0 || height <= 0 || !hasInitializedRef.current) return false;
    landTierAssembly(world);

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let hit = 0;
    for (const node of world.nodes) {
      if (!ids.has(node.id)) continue;
      const point = node;
      hit += 1;
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
    // None of the spotlit ids may exist in the current world (inside a
    // collapsed cluster, say). With no bbox to fit, leave the camera alone —
    // and record no debt, because retrying gives the same result.
    if (hit === 0) return true;
    // A path is read against the ring it sits in; fitting only its endpoints crops the rest of the
    // spine. The ring is as drawn: a hub folded behind a crowded parent counts only if the path
    // runs through it.
    if (!lensFit && mapLensKindRef.current === "path") {
      const spine = computeDrawnSpineBounds(world, tokens, expandedParentsRef.current);
      if (spine.minX < minX) minX = spine.minX;
      if (spine.minY < minY) minY = spine.minY;
      if (spine.maxX > maxX) maxX = spine.maxX;
      if (spine.maxY > maxY) maxY = spine.maxY;
    }

    // Pad so nothing sits flush against the edge: fitting the raw bbox clips
    // labels, rings and footprints.
    const padX = Math.max(48, (maxX - minX) * 0.18);
    const padY = Math.max(48, (maxY - minY) * 0.18);
    const focusBounds = {
      minX: minX - padX,
      minY: minY - padY,
      maxX: maxX + padX,
      maxY: maxY + padY,
    };
    const target = constellationFocusId !== null
      ? computeOverviewCameraTarget(
        focusBounds,
        width,
        height,
        { ...cameraTokens(tokens), overviewEntryRatio: 1 })
      // Fit beside the panels, not on the raw viewport, which would leave expand-all off the free
      // centre; never closer than the overview, which on a large Flat graph sits below the token floor.
      // A lens's ranks fit in the band its overlay draws them in (`lensFitBand`).
      : computeLensFitTarget(focusBounds, width, height, { ...cameraTokens(tokens), cameraScaleMin: Math.min(tokens.cameraScaleMin, overviewScaleRef.current) },
        lensFit ? lensFitBand(tokens, canvasRef.current) : undefined);
    if (constellationFocusId !== null && constellationCameraRef.current === null) {
      constellationCameraRef.current = {
        returnTarget: { ...cameraTargetRef.current },
        dataSourceKey,
      };
    }
    cameraTargetRef.current = target;
    userDrivenCameraRef.current = false;
    dampingRef.current = tokens.cameraDampingDefault;
    // Live viewport tracking is a target that moves every frame like a wheel. Using
    // a slow narrative transition spring makes the camera linger after the dock stops,
    // appearing as two actions.
    cameraAngularFreqRef.current =
      motion === "follow"
        ? tokens.cameraSpringAngFreqInteractive
        : tokens.cameraSpringAngFreqTransition;
    if (motion === "snap") {
      cameraTweenRef.current = null;
      cameraRef.current = {
        x: { value: target.tx, velocity: 0 },
        y: { value: target.ty, velocity: 0 },
        scale: { value: target.tscale, velocity: 0 },
      };
    } else if (motion === "follow") cameraTweenRef.current = null;
    else beginCameraTween(target);
    return true;
  };
  const spotlightImplementationRef = useLatestRef(spotlightFitImplementation);
  const runSpotlightFit = useMemo(() => invokeSpotlightFit.bind(null, spotlightImplementationRef), [spotlightImplementationRef]);

  useLayoutEffect(() => {
    runSpotlightFitRef.current = runSpotlightFit;
    return () => { runSpotlightFitRef.current = null; };
  }, [runSpotlightFit, runSpotlightFitRef]);

  useEffect(() => {
    if (spotlightFitToken === lastProcessedSpotlightFitTokenRef.current) return;
    lastProcessedSpotlightFitTokenRef.current = spotlightFitToken;
    if (!runSpotlightFit()) pendingSpotlightFitRef.current = true;
  }, [spotlightFitToken, runSpotlightFit, lastProcessedSpotlightFitTokenRef, pendingSpotlightFitRef]);

  useEffect(() => {
    const previousId = previousConstellationFocusIdRef.current;
    previousConstellationFocusIdRef.current = constellationFocusId;
    if (previousId === null || constellationFocusId !== null) return;
    const saved = constellationCameraRef.current;
    constellationCameraRef.current = null;
    if (!saved || saved.dataSourceKey !== dataSourceKey) return;
    const tokens = readOntologyMapTokensOrNull();
    if (!tokens) return;
    cameraTargetRef.current = saved.returnTarget;
    userDrivenCameraRef.current = false;
    dampingRef.current = tokens.cameraDampingDefault;
    cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
    lastActiveMsRef.current = performance.now();
    beginCameraTween(saved.returnTarget);
  }, [beginCameraTween, cameraAngularFreqRef, cameraTargetRef, constellationCameraRef, constellationFocusId, dampingRef, dataSourceKey, lastActiveMsRef, previousConstellationFocusIdRef, userDrivenCameraRef]);

  /**
   * Follows docking width transitions to recalculate the viewed meaning into the new area: `tracking` moves only the spring target
   * in the width's frame, `finalize-tracking` lands on the final target at velocity 0 (no underdamped bounce), `settled` uses the tween.
   * It re-derives each selection, area, lens and 3D meaning and keeps directly panned or zoomed screens, not an unconditional overview.
   */
  const viewportReframeImplementation = (motion: ViewportReframeMotion): boolean => {
    const rawTokens = readOntologyMapTokensOrNull();
    const world = worldRef.current;
    const { width, height } = viewportRef.current;
    if (!rawTokens || !world || width <= 0 || height <= 0 || !hasInitializedRef.current) {
      return false;
    }

    // Put the actual DOM width of INDEX/selection inspector into the same safe inset syntax.
    const tokens = cameraTokens(rawTokens);
    const fitTokens = overviewFitTokens(tokens);
        const overviewBounds = overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current);
    const dialFit = dialOverviewFit(world);
    // The overview a deselect lands on: a concept's panel, open or folding behind a deselect in flight, does not count.
    const panelFolds = focusedSlugRef.current !== null || cameraTweenRef.current?.ease === "spring";
    const overviewTokens = panelFolds ? foldedPanelTokens(rawTokens, fitTokens, canvasRef.current) : fitTokens;
    overviewScaleRef.current = computeOverviewFitScale(
      overviewBounds,
      width,
      height,
      overviewTokens,
      world.nodes.length,
      dialFit);

    const realmPhase = realmTransitionRef.current.phase;
    const realmActive = realmPhase === "entering" || realmPhase === "active";
    const focused = focusedSlugRef.current;
    const dome = domeRuntimeRef.current;
    const mode = resolveViewportReframeMode({
      userDriven: userDrivenCameraRef.current,
      domeActive: dome !== null && dome.active,
      focused: focused !== null,
      pairFocused: selectedEdgeRef.current !== null,
      realmActive,
      spotlightActive: spotlightIdsRef.current !== null && spotlightIdsRef.current.size > 0 && spotlightRevealsHidden(mapLensKindRef.current, spotlightIdsRef.current.size),
    });

    if (mode === "preserve") return false;
    // A selection that just cleared hands the camera to its deselect, which decides on its next frame.
    if (mode === "overview" && selectionCameraRef.current !== null) return false;

    // 3D must be handled with live projection coordinates held by rAF. Do not reset
    // orientation; only feed the new viewport into the existing select/deselect reframe path.
    if (mode === "dome-focus" || mode === "dome-overview") {
      // The DOM owns its final bbox in its own projection step. Do not restart that
      // step every frame for width; only hand off the debt once upon settling.
      if (motion === "tracking") return false;
      if (mode === "dome-focus") {
        /*
         * A selection alone never moved the 3D view (a click only selects), so a new
         * viewport only re-checks the nudge (the node must not end up under a panel) — unless
         * a fly-to framed this node, which is re-flown against the new size (return view kept).
         */
        if (dome === null || focused === null) return false;
        dome.flyRequest = dome.flight !== null && dome.flight.slug === focused ? { slug: focused } : { slug: focused, nudge: true, resized: true };
        lastActiveMsRef.current = performance.now();
        return true;
      }
      domeFocusPendingRef.current = { slug: null };
      lastActiveMsRef.current = performance.now();
      return true;
    }

    const memory = selectionCameraRef.current;
    if (mode === "focus" && focused !== null && (!realmActive || realmDataRef.current?.flat) && memory?.slug === focused && !memory.framed) {
      // A click only selected, so a new viewport only re-checks that the panel does not cover the node.
      const node = world.nodeById.get(focused);
      const current = cameraTargetRef.current;
      const nudge = motion === "tracking" || !node ? null : selectionSlideTarget(world, realmDataRef.current?.dial ?? world.dial, focused, current, { width, height }, tokens, overviewScaleRef.current, selectionZoomBase(memory, current, cameraGestureRevisionRef.current), memory.centred === true);
      if (nudge === null) return false;
      selectionCameraRef.current = recordSelectionCamera(memory, { slug: focused, framed: false, current, landed: nudge, gesture: cameraGestureRevisionRef.current });
      cameraTargetRef.current = nudge;
      if (focusLeashPxRef) focusLeashPxRef.current = branchTargetLeash(node!, nudge, width, height, tokens);
      userDrivenCameraRef.current = false;
      dampingRef.current = tokens.cameraDampingDefault;
      cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
      lastActiveMsRef.current = performance.now();
      beginCameraTween(nudge, undefined, "spring");
      return true;
    }

    let target: CameraTarget | null = null;
    if (mode === "focus" && focused !== null && !realmActive && isPathTargetPick(mapLensKindRef.current, focused, spotlightIdsRef.current)) {
            target = computeOverviewCameraTarget(
        computePathPickBounds(world, tokens, focused, overviewBounds, expandedParentsRef.current),
        width,
        height,
        fitTokens,
        world.nodes.length,
        dialFit);
    } else if (mode === "focus" && focused !== null) {
      const realmData = realmDataRef.current;
      const dial = realmActive ? realmData?.dial : world.dial;
      const branchTarget = branchFocusTarget(world, dial, focused, tokens, width, height, { scopedCapability: realmActive && realmData?.flat });
      if (branchTarget && focusLeashPxRef) focusLeashPxRef.current = branchTargetLeash(world.nodeById.get(focused)!, branchTarget, width, height, tokens);
      target = branchTarget ?? computeFocusCameraTarget(
        world,
        tokens,
        width,
        height,
        focused,
        overviewScaleRef.current * tokens.overviewEntryRatio,
        realmActive ? realmData?.memberIds ?? null : null,
        undefined,
        realmActive ? undefined : liveDialFocusFrame(world, focused));
    } else if (mode === "realm") {
      const realmData = realmDataRef.current;
      if (realmData !== null) {
        const bounds = realmVisibleBounds(
          world,
          realmData,
          new Set([...expandedParentsRef.current, realmData.rootId]),
          tokens);
        target = branchFocusTarget(world, realmData.dial, realmData.rootId, tokens, width, height, { positions: realmPhase === "entering" ? realmData.insideTargets : undefined, scopedCapability: realmData.flat })
          ?? realmCameraTarget(bounds, tokens, width, height, realmData.dial?.overviewPadPx);
      }
    } else if (mode === "spotlight") {
      // Recent changes/path/full expand already own a single node-set fit in one place.
      return runSpotlightFit(
        motion === "tracking"
          ? "follow"
          : motion === "finalize-tracking"
            ? "snap"
            : "tween");
    } else if (mode === "overview") {
      target = computeOverviewCameraTarget(
        overviewBounds,
        width,
        height,
        overviewTokens,
        world.nodes.length,
        dialFit);
    }

    if (target === null) return false;
    if (mode === "focus" && memory !== null && memory.slug === focused) selectionCameraRef.current = { ...memory, landed: { ...target } };
    cameraTargetRef.current = target;
    userDrivenCameraRef.current = false;
    dampingRef.current = tokens.cameraDampingDefault;
    cameraAngularFreqRef.current =
      motion === "tracking"
        ? tokens.cameraSpringAngFreqInteractive
        : tokens.cameraSpringAngFreqTransition;
    lastActiveMsRef.current = performance.now();
    const running = cameraTweenRef.current;
    // A selection's frame or its undo already in flight keeps its motion; only its destination follows the map.
    if (running?.ease === "spring") cameraTweenRef.current = { ...running, target: { x: target.tx, y: target.ty, scale: target.tscale } };
    else if (motion === "finalize-tracking") {
      cameraTweenRef.current = null;
      cameraRef.current = {
        x: { value: target.tx, velocity: 0 },
        y: { value: target.ty, velocity: 0 },
        scale: { value: target.tscale, velocity: 0 },
      };
    } else if (motion === "tracking") cameraTweenRef.current = null;
    else beginCameraTween(target);
    return true;
  };
  const viewportImplementationRef = useLatestRef(viewportReframeImplementation);
  const reframeViewport = useMemo(() => invokeViewportReframe.bind(null, viewportImplementationRef), [viewportImplementationRef]);

  useEffect(() => {
    reframeViewportRef.current = reframeViewport;
    return () => {
      reframeViewportRef.current = null;
    };
  }, [reframeViewport, reframeViewportRef]);

}
