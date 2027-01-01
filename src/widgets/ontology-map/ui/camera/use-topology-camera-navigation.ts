import { branchFocusTarget, branchTargetLeash } from "./branch-frame/target";
import { holdNamedExtent } from "./branch-frame/named-extent";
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
import { landTierAssembly } from "../../morph/tier-assembly";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { readFlatGraphTokens } from "../../flat-graph/tokens";
import { measureBottomFitObstacle, measureTalkReach } from "../../interaction/free-area";
import { onMapRoomMoves } from "../../interaction/room-moves";
import { computeLensFitTarget, computeOverviewCameraTarget, computeOverviewFitScale, fitClearOfLeftPanel, pathCameraTarget, type LensFitBand } from "./target/fit-targets";
import type { HeldCameraSeam } from "./held-camera";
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
  /** The concepts that lens lights, none of which its fit leaves under the panel at the side. */
  lensLitIdsRef: RefObject<ReadonlySet<string> | null>;
  /** The list of visits is open and frames the walk in place of a lens. */
  visitsOpen: boolean;
  runSpotlightFitRef: RefObject<(() => boolean) | null>;
  clusteredIdsRef: RefObject<ReadonlySet<string>>;
  cameraTokens: <T extends { safeInsetLeft: number; safeInsetRight: number; }>(tokens: T) => T;
  overviewScaleRef: RefObject<number>;
  mapLensKindRef: RefObject<TopologyMapLensKind>;
  /** What the drawn path holds, null with no path answered: a new value is a new path to frame. */
  pathKey: string | null;
  constellationFocusId: string | null;
  cameraTweenRef: RefObject<CameraTween | null>;
  cameraRef: RefObject<CameraAxes>;
  spotlightFitToken: number;
  lastProcessedSpotlightFitTokenRef: RefObject<number | null>;
  pendingSpotlightFitRef: RefObject<boolean>;
  focusedSlugRef: RefObject<string | null>;
  selectedEdgeRef: RefObject<{ sourceId: string; targetId: string; relationType?: string; } | null>;
  domeFocusPendingRef: RefObject<{ slug: string | null; } | null>;
  /** Beside a document the whole of the map is framed, whatever is chosen on it. */
  isAside?: boolean;
  reframeViewportRef: RefObject<((motion: ViewportReframeMotion) => boolean) | null>;
  selectionCameraRef: RefObject<SelectionCamera | null>;
  talkReachRef: RefObject<number>;
  cameraGestureRevisionRef: RefObject<number>;
  heldCamera: Pick<HeldCameraSeam, "target">;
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
  isAside = false,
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
  lensLitIdsRef,
  visitsOpen,
  runSpotlightFitRef, clusteredIdsRef,
  cameraTokens,
  overviewScaleRef,
  mapLensKindRef,
  pathKey,
  constellationFocusId,
  cameraTweenRef,
  cameraRef,
  spotlightFitToken,
  lastProcessedSpotlightFitTokenRef,
  pendingSpotlightFitRef,
  focusedSlugRef,
  selectedEdgeRef,
  domeFocusPendingRef,
  reframeViewportRef,
  selectionCameraRef,
  talkReachRef,
  cameraGestureRevisionRef,
  heldCamera,
}: Dependencies) {

  /*
   * Spotlight fit: frames every node of a path, of expand-all or of an open list. The recent-changes
   * lens never moves the camera: it only lights what the person is already looking at.
   * Returns `true` on success. "Not ready" lets the caller record debt; "nothing to fit" ends there.
   */
  const lensHasTheMap = () => mapLensKindRef.current !== "path" && constellationFocusId === null;
  const spotlightFitImplementation = (motion: SpotlightMotion = "tween"): boolean => {
    const lensIds = lensFitIdsRef.current;
    // A path or a set opened over the lens is what the person looks at.
    const lensFit = lensIds !== null && lensIds.size > 0 && lensHasTheMap();
    const ids = lensFit ? lensIds : spotlightIdsRef.current;
    if (ids === null || ids.size === 0 || (!lensFit && mapLensKindRef.current === "recent")) return true; // No debt to record.
    const tokens = readOntologyMapTokensOrNull();
    const world = worldRef.current;
    const { width, height } = viewportRef.current;
    if (!tokens || !world || width <= 0 || height <= 0 || !hasInitializedRef.current) return false;
    landTierAssembly(world);

    const walkOnFlat = Boolean(world.dial?.scene.graph) && (lensFit ? visitsOpen : mapLensKindRef.current === "path");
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
    // runs through it. The Flat graph has no ring: there the path fills the free map by itself.
    if (!lensFit && !walkOnFlat && mapLensKindRef.current === "path") {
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
    const besidePanels = () => {
      const measured = cameraTokens(tokens);
      const fit = (framed: typeof focusBounds) => computeLensFitTarget(framed, width, height, { ...measured, cameraScaleMin: Math.min(measured.cameraScaleMin, overviewScaleRef.current) },
        lensFit ? lensFitBand(measured, canvasRef.current) : undefined);
      const litIds = lensFit ? lensLitIdsRef.current : null;
      if (litIds === null) return fit(focusBounds);
      return fitClearOfLeftPanel(focusBounds, world.nodes.filter((node) => litIds.has(node.id)), fit, { width, height, left: measured.safeInsetLeft });
    };
    const target = walkOnFlat
      ? pathCameraTarget({ minX, minY, maxX, maxY }, width, height, cameraTokens(tokens), overviewScaleRef.current, readFlatGraphTokens().paint.selectZoomMaxRatio)
      : constellationFocusId !== null
      ? computeOverviewCameraTarget(
        focusBounds,
        width,
        height,
        { ...cameraTokens(tokens), overviewEntryRatio: 1 })
      // Fit beside the panels, not on the raw viewport, which would leave expand-all off the free
      // centre; never closer than the overview, which on a large Flat graph sits below the token floor.
      // A lens's ranks fit in the band its overlay draws them in (`lensFitBand`).
      : besidePanels();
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
    if (mapLensKindRef.current === "path") return;
    if (!runSpotlightFit()) pendingSpotlightFitRef.current = true;
  }, [spotlightFitToken, runSpotlightFit, lastProcessedSpotlightFitTokenRef, mapLensKindRef, pendingSpotlightFitRef]);

  /*
   * A path is framed when its concepts are known, which the app answers after the address names its
   * ends: framed on the address it would find nothing to fit, or the path before it.
   */
  const framedPathRef = useRef<string | null>(null);
  useEffect(() => {
    if (pathKey === framedPathRef.current) return;
    framedPathRef.current = pathKey;
    if (pathKey !== null && !runSpotlightFit()) pendingSpotlightFitRef.current = true;
  }, [pathKey, pendingSpotlightFitRef, runSpotlightFit]);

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
        if (overviewFitRef.current === "full") holdNamedExtent(world, focusedSlugRef.current, { width, height }, fitTokens);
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
    const focused = isAside ? null : focusedSlugRef.current;
    const dome = domeRuntimeRef.current;
    const mode = resolveViewportReframeMode({
      userDriven: userDrivenCameraRef.current,
      domeActive: dome !== null && dome.active,
      focused: focused !== null,
      pairFocused: selectedEdgeRef.current !== null,
      realmActive,
      spotlightActive: (lensHasTheMap() && (lensFitIdsRef.current?.size ?? 0) > 0) || (spotlightIdsRef.current !== null && spotlightIdsRef.current.size > 0 && mapLensKindRef.current !== "recent"),
    });

    if (mode === "preserve") return false;
    // A reopened map keeps the camera it was left on, whatever size the window takes before the first gesture.
    if (mode === "overview" && heldCamera.target() !== null) return false;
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

  /*
   * A panel over the map: what is looked at is framed in the room left, in the panel's own time. A view
   * the person set themselves keeps its scale and slides by half of what the panel takes, so what stood
   * in the middle of the free map still does. A panel that stood open as the map came is told too, once
   * its code has come; the first fit left its room, so the camera, reopened or moved since, stays.
   */
  useEffect(() => onMapRoomMoves(({ durationMs }) => {
    if (!canvasRef.current || !hasInitializedRef.current) return;
    const reach = measureTalkReach(canvasRef.current);
    const takesFromRight = reach - talkReachRef.current;
    if (takesFromRight === 0) return;
    talkReachRef.current = reach;
    if (!reframeViewport("settled")) {
      if (!userDrivenCameraRef.current) return;
      const { tx, ty, tscale } = cameraTargetRef.current;
      const slid = { tx: tx + takesFromRight / 2 / tscale, ty, tscale };
      cameraTargetRef.current = slid;
      lastActiveMsRef.current = performance.now();
      beginCameraTween(slid);
    }
    const tween = cameraTweenRef.current;
    if (tween !== null && tween.ease !== "spring") cameraTweenRef.current = { ...tween, durationMs, ease: "panel" };
  }), [beginCameraTween, cameraTargetRef, cameraTweenRef, canvasRef, hasInitializedRef, lastActiveMsRef, reframeViewport, talkReachRef, userDrivenCameraRef]);

}
