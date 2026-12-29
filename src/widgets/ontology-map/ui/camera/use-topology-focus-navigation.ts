import { measureEdgeFitObstacle, measureTalkReach, measureNameObstacles, type PanelInsets } from "../../interaction/free-area";
import type { HeldCameraSeam } from "./held-camera";
import {
  useCallback,
  useEffect,
  useRef,
  type RefObject
} from "react";
import { clampPointToPanBounds, type CameraAxes, type CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { CameraTweenEase } from "../../model/camera/camera-easing";
import {
  deselectCamera,
  recordSelectionCamera,
  sameCameraTarget,
  selectionZoomBase,
  type MapSelection,
  type SelectionCamera
} from "../../model/camera/flat-selection-camera";
import { commitDomeEntrySweep } from "../../model/dome-view/frame";
import type { DomeRuntime } from "../../model/dome-view/runtime";
import { isPathTargetPick, type TopologyMapLensKind } from "../../model/visibility/path-lens";
import {
  type RealmTransitionState
} from "../../model/realm/realm-transition";
import { computeOverviewCameraTarget } from "./target/fit-targets";
import { computeFocusCameraTarget } from "./target/focus-fit";
import { focusPanBounds, focusTargetLeashPx, type FocusLeashPx } from "./target/pan-leash";
import {
  foldedPanelTokens,
  overviewBoundsFor
} from "./topology-overview-fit";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { readOntologyMapTokensOrNull } from "../../tokens/topology-read-tokens";
import { realmCameraTarget, realmVisibleBounds, type RealmRuntimeData } from "../world/realm/topology-realm-runtime";
import { computePathPickBounds } from "../world/framing/world-bounds";
import { dialFocusFrame, type DialFocusFrame } from "../world/framing/dial-world-framing";
import { type TopologyWorld } from "../world/topology-world";
import { lastDialFrame } from "../../dial/frame/frame";
import { readDialTokens } from "../../dial/tokens";
import { landTierAssembly } from "../../morph/tier-assembly";
import { selectionSlideTarget } from "./branch-frame/selection-margin";
import { branchFocusTarget, branchTargetLeash } from "./branch-frame/target";

export function liveDialFocusFrame(world: TopologyWorld, focusId: string): DialFocusFrame | undefined {
  if (!world.dial && lastDialFrame() === null) return undefined;
  try {
    return dialFocusFrame(world, focusId, readDialTokens());
  } catch {
    return undefined;
  }
}

interface Dependencies {
  isAside: boolean;
  panelInsetsRef?: RefObject<PanelInsets | null>;
  lastFocusedSlugRef: RefObject<string | null>;
  focusedSlug: string | null;
  egoRevealBatchesRef: RefObject<number>;
  selectionPulseRef: RefObject<{ nodeId: string; startAtMs: number; } | null>;
  cameraTargetRef: RefObject<CameraTarget>;
  cameraRef: RefObject<CameraAxes>;
  constellationFocusId: string | null;
  cameraGestureRevisionRef: RefObject<number>;
  userDrivenCameraRef: RefObject<boolean>;
  dampingRef: RefObject<number>;
  cameraAngularFreqRef: RefObject<number | null>;
  lastActiveMsRef: RefObject<number>;
  /** A focus waiting for the map's next frame; the frame loop asks it each frame until it lands. */
  pendingFocusRef: RefObject<(() => boolean) | null>;
  beginCameraTween: (target: CameraTarget, durationOverrideMs?: number, ease?: CameraTweenEase) => void;
  focusedSlugRef: RefObject<string | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  worldRef: RefObject<TopologyWorld | null>;
  viewportRef: RefObject<{ width: number; height: number; dpr: number; }>;
  overviewScaleRef: RefObject<number>;
  view3dRef: RefObject<boolean>;
  realmTransitionRef: RefObject<RealmTransitionState>;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  realmDataRef: RefObject<RealmRuntimeData | null>;
  expandedParentsRef: RefObject<ReadonlySet<string>>;
  cameraTokens: <T extends { safeInsetLeft: number; safeInsetRight: number; }>(tokens: T) => T;
  focusLeashPxRef: RefObject<FocusLeashPx | null>;
  overviewFitRef: RefObject<"full" | "spine">;
  clusteredIdsRef: RefObject<ReadonlySet<string>>;
  mapLensKindRef: RefObject<TopologyMapLensKind>;
  spotlightIdsRef: RefObject<ReadonlySet<string> | null>;
  selectionCameraRef: RefObject<SelectionCamera | null>;
  selectionSourceRef: RefObject<MapSelection | null>;
  /** Bumped when side chrome settles at a new width, so a selection it now covers slides clear. */
  selectionReframeToken: number;
  /** A reopened camera, where a deselect returns until the person moves the map. */
  heldCamera: HeldCameraSeam;
}

function leashFor(width: number, height: number, tokens: OntologyMapTokens): FocusLeashPx {
  return focusTargetLeashPx(tokens, width, height);
}

/** Own focus camera transitions and reversible inspection targets. */
export function useTopologyFocusNavigation({
  isAside,
  panelInsetsRef,
  pendingFocusRef,
  lastFocusedSlugRef,
  focusedSlug,
  egoRevealBatchesRef,
  selectionPulseRef, cameraTargetRef,
  cameraRef,
  constellationFocusId,
  cameraGestureRevisionRef,
  userDrivenCameraRef,
  dampingRef,
  cameraAngularFreqRef,
  lastActiveMsRef,
  beginCameraTween,
  focusedSlugRef,
  canvasRef,
  worldRef,
  viewportRef,
  overviewScaleRef,
  view3dRef,
  realmTransitionRef,
  domeRuntimeRef,
  realmDataRef,
  expandedParentsRef,
  cameraTokens,
  focusLeashPxRef,
  overviewFitRef,
  clusteredIdsRef,
  mapLensKindRef,
  spotlightIdsRef,
  selectionCameraRef,
  selectionSourceRef,
  selectionReframeToken,
  heldCamera,
}: Dependencies) {
  const handledInitialFocus = useRef(false);
  const handledReframeTokenRef = useRef(selectionReframeToken);

  /** The overview fit a deselect lands on: the free map as it is now, with no concept's panel open. */
  const overviewFitTarget = useCallback((world: TopologyWorld, tokens: OntologyMapTokens, measured: OntologyMapTokens, width: number, height: number) => {
    const bounds = overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current);
    return computeFocusCameraTarget(world, foldedPanelTokens(tokens, measured, canvasRef.current), width, height, null, overviewScaleRef.current * tokens.overviewEntryRatio, null, bounds);
  }, [canvasRef, clusteredIdsRef, expandedParentsRef, overviewFitRef, overviewScaleRef]);

  /** Whether `current` is that fit now, so a selection made there returns to the fit. */
  const holdsOverviewFit = useCallback((current: CameraTarget, world: TopologyWorld, tokens: OntologyMapTokens, measured: OntologyMapTokens, width: number, height: number) => {
    const fit = overviewFitTarget(world, tokens, measured, width, height);
    return fit !== null && sameCameraTarget(current, fit);
  }, [overviewFitTarget]);

  const moveCamera = useCallback((target: CameraTarget, tokens: OntologyMapTokens, ease?: CameraTweenEase) => {
    dampingRef.current = tokens.cameraDampingDefault;
    cameraTargetRef.current = target;
    userDrivenCameraRef.current = false;
    cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
    lastActiveMsRef.current = performance.now();
    beginCameraTween(target, undefined, ease);
  }, [beginCameraTween, cameraAngularFreqRef, cameraTargetRef, dampingRef, lastActiveMsRef, userDrivenCameraRef]);

  /** The flat map's zoom gesture (double-click, Enter): frame the node and its neighbours. */
  const flyToNode = useCallback((slug: string) => {
    const phase = realmTransitionRef.current.phase;
    const realm = phase === "active" ? realmDataRef.current : null;
    if (view3dRef.current || (phase !== "idle" && !realm?.flat)) return;
    const raw = readOntologyMapTokensOrNull();
    const world = worldRef.current;
    const { width, height } = viewportRef.current;
    if (!raw || !world || width <= 0 || height <= 0 || !world.nodeById.has(slug)) return;
    const tokens = cameraTokens(raw);
    const activeDial = realm?.dial ?? world.dial;
    const target = branchFocusTarget(world, activeDial, slug, tokens, width, height, { scopedCapability: realm?.flat }) ?? computeFocusCameraTarget(
      world, tokens, width, height, slug,
      overviewScaleRef.current * raw.overviewEntryRatio,
      realm?.memberIds ?? null,
      realm?.bounds ?? overviewBoundsFor(overviewFitRef.current, world, raw, expandedParentsRef.current, clusteredIdsRef.current),
      activeDial ? dialFocusFrame({ dial: activeDial }, slug, readDialTokens()) : liveDialFocusFrame(world, slug));
    if (!target) return;
    selectionCameraRef.current = recordSelectionCamera(selectionCameraRef.current, {
      slug, framed: true, current: cameraTargetRef.current, landed: target, gesture: cameraGestureRevisionRef.current,
      fromOverview: !realm && holdsOverviewFit(cameraTargetRef.current, world, raw, tokens, width, height),
    });
    focusLeashPxRef.current = branchTargetLeash(world.nodeById.get(slug)!, target, width, height, tokens);
    moveCamera(target, raw);
  }, [cameraGestureRevisionRef, cameraTargetRef, cameraTokens, clusteredIdsRef, expandedParentsRef, holdsOverviewFit, selectionCameraRef, focusLeashPxRef, moveCamera, overviewFitRef, overviewScaleRef, realmDataRef, realmTransitionRef, view3dRef, viewportRef, worldRef]);

  useEffect(() => {
    if (lastFocusedSlugRef.current === focusedSlug && (focusedSlug === null || view3dRef.current || handledInitialFocus.current)) return;
    const preselectedOnArrival = !handledInitialFocus.current && focusedSlug !== null && lastFocusedSlugRef.current === focusedSlug;
    const releasedSlug = lastFocusedSlugRef.current;
    const releasedLeash = focusLeashPxRef.current;
        /*
         * In 3D a click only selects: the camera and pose stay put, and flying to a node is its own gesture
         * (double-click or Enter, consumed by the dome frame, `DOME_FLY_MS`). The nudge off the inspector
         * is undone on deselect. Esc and Home fly back, a click does not.
         */
        if (view3dRef.current && realmTransitionRef.current.phase === "idle" && domeRuntimeRef.current !== null) {
      handledInitialFocus.current = true;
      lastFocusedSlugRef.current = focusedSlug;
      egoRevealBatchesRef.current = 1;
      selectionPulseRef.current = focusedSlug !== null ? { nodeId: focusedSlug, startAtMs: performance.now() } : null;
      const dome = domeRuntimeRef.current;
      if (focusedSlug !== null) {
        commitDomeEntrySweep(dome);
      } else if (dome.nudgeReturn !== null) {
        dome.flyRequest = { slug: null, unnudge: true };
      }
      lastActiveMsRef.current = performance.now();
      return;
    }

    const requested3d = view3dRef.current;
    /* Lands the focus once the map can frame it; `false` while it cannot yet. */
    const resolveFocus = (): boolean => {
      if (view3dRef.current !== requested3d) return true;
      const tokens = readOntologyMapTokensOrNull();
      const world = worldRef.current;
      const { width, height } = viewportRef.current;
      const isolated = !!canvasRef.current?.closest('[aria-hidden="true"], [inert]');
      if (isolated || !tokens || !world || width <= 0 || height <= 0 || (focusedSlug !== null && (!world.nodeById.has(focusedSlug) || realmTransitionRef.current.phase === "entering"))) {
        return false;
      }
      handledInitialFocus.current = true;
      lastFocusedSlugRef.current = focusedSlug;
      egoRevealBatchesRef.current = 1;
      selectionPulseRef.current = focusedSlug !== null ? { nodeId: focusedSlug, startAtMs: performance.now() } : null;
      // A selection ends the opening assembly (the physics step settles it while one is held), and this
      // lands before the frame's stages move the concepts: frame them where they stand, not mid-rise.
      if (focusedSlug !== null) landTierAssembly(world);
      // Beside a document the choice follows what is read, and the map holds still under it.
      if (isAside) return true;
      // The person came back to the selection they left: the map already stands where they left it.
      if (preselectedOnArrival && heldCamera.left() !== null) {
        selectionPulseRef.current = null;
        return true;
      }
      const realmActive = realmTransitionRef.current.phase !== "idle";
      const realmData = realmDataRef.current;
      const pending = selectionSourceRef.current;
      selectionSourceRef.current = null;
      const picked = focusedSlug !== null && pending?.slug === focusedSlug ? pending : null;
      const source = picked?.source ?? null;
      // An arrow key moved the camera to its concept before this frame; the view it moved from is the one to return to.
      const from = picked?.from ?? cameraTargetRef.current;
      const phase = realmTransitionRef.current.phase;
      if (phase === "exiting" || (phase === "entering" && focusedSlug === null)) return true;
      const measured = cameraTokens(tokens);
      if (focusedSlug === null && panelInsetsRef?.current) {
        const canvas = canvasRef.current;
        const right = Math.max(tokens.safeInsetRight, canvas ? measureEdgeFitObstacle(canvas, "right")?.reach ?? 0 : 0, canvas ? measureTalkReach(canvas) : 0);
        // The detail panel is still on screen while it folds, so names stop yielding to it now.
        const nameObstacles = canvas ? measureNameObstacles(canvas, { left: true, right: false }) : [];
        panelInsetsRef.current = { left: measured.safeInsetLeft, right, nameObstacles };
      }
      const memory = selectionCameraRef.current;
      const gesture = cameraGestureRevisionRef.current;
      const pathPick = focusedSlug !== null && isPathTargetPick(mapLensKindRef.current, focusedSlug, spotlightIdsRef.current);

      if (!realmActive && focusedSlug === null) {
        selectionCameraRef.current = null;
        focusLeashPxRef.current = null;
        // A reopened map's deselect returns to the free camera the person left it at.
        const reopened = heldCamera.target();
        if (reopened !== null) {
          moveCamera(reopened, tokens, memory?.framed ? undefined : "spring");
          return true;
        }
        // A view the reader moved since the selection framed it is theirs and stays; an untouched one goes back.
        // On the Flat graph a selection no memory describes has no view to go back to and stays, and so does one a path or a set took the camera from.
        const back = memory === null && (world.dial?.scene.graph || mapLensKindRef.current === "path" || mapLensKindRef.current === "constellation") ? { kind: "stay" as const } : deselectCamera(memory, cameraTargetRef.current, gesture, userDrivenCameraRef.current);
        const returnTo = back.kind === "return" ? back.target : back.kind === "refit" ? overviewFitTarget(world, tokens, measured, width, height) : null;
        if (returnTo) moveCamera(returnTo, tokens, memory?.framed ? undefined : "spring");
        // The released leash must not carry on a pan it was holding short, nor pull back its stretch.
        const anchor = releasedSlug === null ? undefined : world.nodeById.get(releasedSlug);
        const held = cameraTargetRef.current;
        if (back.kind === "stay" && anchor && releasedLeash && held.tscale > overviewScaleRef.current) {
          const bounds = focusPanBounds(anchor, releasedLeash, held.tscale, measured.cameraFocusPanMargin);
          const edge = clampPointToPanBounds(held.tx, held.ty, bounds);
          const seen = cameraRef.current;
          const between = (value: number, a: number, b: number) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), value));
          cameraTargetRef.current = { tx: between(seen.x.value, edge.x, held.tx), ty: between(seen.y.value, edge.y, held.ty), tscale: held.tscale };
        }
        if (back.kind !== "overview") return true;
      }
      // A double-click already framed this node.
      if ((!realmActive || realmData?.flat) && focusedSlug !== null && memory?.slug === focusedSlug && memory.framed) {
        // The first fly precedes the inspector mount; this frame can measure its occupied width.
        flyToNode(focusedSlug);
        return true;
      }

      // On the Flat graph a selection from outside the canvas (explorer, search, link) frames its lit set as a click does.
      const framesLikeClick = source === "canvas-click" || (source === null && !realmActive && Boolean(world.dial?.scene.graph));
      if ((!realmActive || realmData?.flat) && framesLikeClick && !pathPick && focusedSlug !== null) {
        const node = world.nodeById.get(focusedSlug);
        const current = cameraTargetRef.current;
        const activeDial = realmData?.dial ?? world.dial;
        // A pick from outside the canvas left no pointer on the map to stay under, so it centres the selection.
        const nudge = selectionSlideTarget(world, activeDial, focusedSlug, current, { width, height }, measured, overviewScaleRef.current, selectionZoomBase(memory, current, gesture), source !== "canvas-click");
        const landed = nudge ?? current;
        const fromOverview = !realmActive && holdsOverviewFit(current, world, tokens, measured, width, height);
        selectionCameraRef.current = recordSelectionCamera(memory, { slug: focusedSlug, framed: false, current, landed, gesture, arrived: preselectedOnArrival, fromOverview, centred: source !== "canvas-click" });
        const leash = leashFor(width, height, measured);
        focusLeashPxRef.current = node
          ? { x: Math.max(leash.x, Math.abs(node.x - landed.tx) * landed.tscale + 1), y: Math.max(leash.y, Math.abs(node.y - landed.ty) * landed.tscale + 1) }
          : leash;
        if (nudge) moveCamera(nudge, tokens, "spring");
        return true;
      }

      const overviewEntryScale = overviewScaleRef.current * tokens.overviewEntryRatio;
      let target: CameraTarget | null;
      let branchTarget: CameraTarget | null = null;
      if (focusedSlug === null && realmActive && realmData) {
        const bounds = realmVisibleBounds(
          world,
          realmData,
          new Set([...expandedParentsRef.current, realmData.rootId]),
          tokens);
        target = branchFocusTarget(world, realmData.dial, realmData.rootId, measured, width, height, { scopedCapability: realmData.flat })
          ?? realmCameraTarget(bounds, measured, width, height, realmData.dial?.overviewPadPx);
      } else {
        const realmMembers = realmActive ? realmData?.memberIds ?? null : null;
        // A deselect lands where the fit tile will.
        const focusTokens = focusedSlug === null ? foldedPanelTokens(tokens, measured, canvasRef.current) : measured;
        focusLeashPxRef.current = focusedSlug === null ? null : leashFor(width, height, focusTokens);
        const overviewBounds = overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current);
        branchTarget = focusedSlug !== null && !pathPick ? branchFocusTarget(world, realmActive ? realmData?.dial : world.dial, focusedSlug, focusTokens, width, height, { scopedCapability: realmActive && realmData?.flat }) : null;
        target =
          focusedSlug !== null && !realmActive && pathPick
            ? // A path's source waits for its target: frame the map the target is picked
              // from, the source's own neighbours included, rather than dive into them.
              computeOverviewCameraTarget(
                computePathPickBounds(world, tokens, focusedSlug, overviewBounds, expandedParentsRef.current),
                width,
                height,
                focusTokens,
                world.nodes.length)
            : branchTarget ?? computeFocusCameraTarget(world, focusTokens, width, height, focusedSlug, overviewEntryScale, realmMembers, overviewBounds, realmActive || focusedSlug === null ? undefined : liveDialFocusFrame(world, focusedSlug));
      }
      if (branchTarget && focusedSlug !== null) focusLeashPxRef.current = branchTargetLeash(world.nodeById.get(focusedSlug)!, branchTarget, width, height, measured);
      selectionCameraRef.current =
        target !== null && focusedSlug !== null && !realmActive && !preselectedOnArrival
          ? recordSelectionCamera(memory, {
            slug: focusedSlug, framed: true, current: from, landed: target, gesture,
            fromOverview: holdsOverviewFit(from, world, tokens, measured, width, height),
          })
          : null;
      if (!target) return true;
      moveCamera(target, tokens);
      return true;
    };
    /*
     * The focus lands at the start of the map's next frame, after the frames before it ran their
     * stages (an overview refit among them), and is asked again each frame while the map cannot frame it: the world, the viewport, the
     * tokens or the realm entrance are not there yet, or a cover holds the map inert. The loop runs
     * on its own until all but the cover are ready; the cover's lifting wakes it.
     */
    const pending = () => {
      if (!resolveFocus()) return false;
      stop();
      return true;
    };
    const wake = () => {
      lastActiveMsRef.current = performance.now();
    };
    const observer = new MutationObserver(wake);
    const stop = () => {
      observer.disconnect();
      if (pendingFocusRef.current === pending) pendingFocusRef.current = null;
    };
    pendingFocusRef.current = pending;
    observer.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["inert", "aria-hidden"] });
    wake();
    return stop;
  }, [focusedSlug, pendingFocusRef, panelInsetsRef, flyToNode, holdsOverviewFit, overviewFitTarget, beginCameraTween, cameraTokens, constellationFocusId, lastFocusedSlugRef, egoRevealBatchesRef, selectionPulseRef, view3dRef, realmTransitionRef, domeRuntimeRef, worldRef, viewportRef, overviewScaleRef, realmDataRef, cameraTargetRef, cameraGestureRevisionRef, userDrivenCameraRef, dampingRef, cameraAngularFreqRef, lastActiveMsRef, focusedSlugRef, canvasRef, expandedParentsRef, focusLeashPxRef, overviewFitRef, clusteredIdsRef, mapLensKindRef, spotlightIdsRef, selectionCameraRef, selectionSourceRef, cameraRef, moveCamera, heldCamera, isAside]);

  // Chrome that widened over the selection (the code reader taking its seat) slides it clear, as a
  // click would frame it; a selection already in the free map stays where it is.
  useEffect(() => {
    if (handledReframeTokenRef.current === selectionReframeToken) return;
    handledReframeTokenRef.current = selectionReframeToken;
    const slug = focusedSlugRef.current;
    const world = worldRef.current;
    const tokens = readOntologyMapTokensOrNull();
    const { width, height } = viewportRef.current;
    if (!slug || !world || !tokens || width <= 0 || height <= 0 || view3dRef.current) return;
    if (realmTransitionRef.current.phase !== "idle") return;
    const node = world.nodeById.get(slug);
    if (!node) return;
    const measured = cameraTokens(tokens);
    const current = cameraTargetRef.current;
    const screenX = (node.x - current.tx) * current.tscale + width / 2;
    if (screenX >= measured.safeInsetLeft && screenX <= width - measured.safeInsetRight) return;
    const target = selectionSlideTarget(world, world.dial, slug, current, { width, height }, measured, overviewScaleRef.current, current.tscale);
    if (!target || sameCameraTarget(target, current)) return;
    focusLeashPxRef.current = branchTargetLeash(node, target, width, height, measured);
    moveCamera(target, tokens, "spring");
  }, [selectionReframeToken, cameraTargetRef, cameraTokens, focusLeashPxRef, focusedSlugRef, moveCamera, overviewScaleRef, realmTransitionRef, view3dRef, viewportRef, worldRef]);

  /** Brings a concept to the middle of the free map at the zoom the map has, choosing nothing. */
  const showNode = useCallback((slug: string) => {
    const tokens = readOntologyMapTokensOrNull();
    const node = worldRef.current?.nodeById.get(slug);
    const { width, height } = viewportRef.current;
    if (!tokens || !node || width <= 0 || height <= 0 || view3dRef.current) return;
    const insets = cameraTokens(tokens);
    const { tscale } = cameraTargetRef.current;
    moveCamera({
      tx: node.x - (insets.safeInsetLeft - insets.safeInsetRight) / 2 / tscale,
      ty: node.y - (insets.safeInsetTop - insets.safeInsetBottom) / 2 / tscale,
      tscale,
    }, tokens);
  }, [cameraTargetRef, cameraTokens, moveCamera, view3dRef, viewportRef, worldRef]);

  return { flyToNode, showNode };
}
