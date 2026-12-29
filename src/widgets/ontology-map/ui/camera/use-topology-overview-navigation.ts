import {
  useCallback,
  type RefObject
} from "react";
import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { DOME_PITCH_DEFAULT, DOME_POSE_MS, DOME_YAW_DEFAULT, domeNearestYawTurn } from "../../model/dome-view/camera/orbit";
import { restDomeAtFit, type DomeRuntime } from "../../model/dome-view/runtime";
import type { DomeModel } from "../../model/dome-view/dome-shapes";
import {
  type RealmTransitionState
} from "../../model/realm/realm-transition";
import { landTierAssembly } from "../../morph/tier-assembly";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import type { TopologyMapLensKind } from "../../model/visibility/path-lens";
import { computeOverviewCameraTarget, computeOverviewFitScale } from "./target/fit-targets";
import {
  overviewBoundsFor,
  overviewFitTokens
} from "./topology-overview-fit";
import { readOntologyMapTokensOrNull } from "../../tokens/topology-read-tokens";
import { realmCameraTarget, realmVisibleBounds, type RealmRuntimeData } from "../world/realm/topology-realm-runtime";
import { dialOverviewFit } from "../world/framing/dial-world-framing";
import { type TopologyWorld } from "../world/topology-world";
import { branchFocusTarget } from "./branch-frame/target";
import type { HeldCameraSeam } from "./held-camera";

interface Dependencies {
  worldRef: RefObject<TopologyWorld | null>;
  viewportRef: RefObject<{ width: number; height: number; dpr: number; }>;
  hasInitializedRef: RefObject<boolean>;
  realmDataRef: RefObject<RealmRuntimeData | null>;
  realmTransitionRef: RefObject<RealmTransitionState>;
  expandedParentsRef: RefObject<ReadonlySet<string>>;
  cameraTargetRef: RefObject<CameraTarget>;
  userDrivenCameraRef: RefObject<boolean>;
  dampingRef: RefObject<number>;
  cameraAngularFreqRef: RefObject<number | null>;
  beginCameraTween: (target: CameraTarget, durationOverrideMs?: number) => void;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  domeFitTarget: (model: DomeModel, yaw: number, pitch: number, width: number, height: number, tokens: OntologyMapTokens) => CameraTarget | null;
  lastActiveMsRef: RefObject<number>;
  overviewFitRef: RefObject<"full" | "spine">;
  spotlightIdsRef: RefObject<ReadonlySet<string> | null>;
  mapLensKindRef: RefObject<TopologyMapLensKind>;
  runSpotlightFitRef: RefObject<(() => boolean) | null>;
    clusteredIdsRef: RefObject<ReadonlySet<string>>;
  cameraTokens: <T extends { safeInsetLeft: number; safeInsetRight: number; }>(tokens: T) => T;
  overviewScaleRef: RefObject<number>;
  /** A reopened camera: a fit the page raised lands on it until the person moves the map or presses Fit. */
  heldCamera: HeldCameraSeam;
}

/** Provide the stable overview-fit command used by replay, keyboard, and fit controls. */
export function useTopologyOverviewNavigation({
  worldRef,
  viewportRef,
  hasInitializedRef,
  realmDataRef,
  realmTransitionRef,
  expandedParentsRef,
  cameraTargetRef,
  userDrivenCameraRef,
  dampingRef,
  cameraAngularFreqRef,
  beginCameraTween,
  domeRuntimeRef,
  domeFitTarget,
  lastActiveMsRef,
  overviewFitRef,
  spotlightIdsRef,
  mapLensKindRef,
  runSpotlightFitRef,
  clusteredIdsRef,
  cameraTokens,
  overviewScaleRef,
  heldCamera,
}: Dependencies) {

  // --- relayoutToken / fitViewToken — both mean "spring back to the full overview fit" ---
  /**
   * Spring back to the full overview fit — shared by the fit/relayout tokens
   * and the `0` key (`shared/lib/map-canvas/pointer/keyboard-zoom.ts`), so the keyboard fit is
   * byte for byte the fit the toolbar performs.
   */
  const runOverviewFit = useCallback(() => {
    const tokens = readOntologyMapTokensOrNull();
    const world = worldRef.current;
    const { width, height } = viewportRef.current;
    if (!tokens || !world || width <= 0 || height <= 0 || !hasInitializedRef.current) return;
    landTierAssembly(world);
    // Inside a realm, fit and relayout return to the realm's content bbox, not the global spine:
    // tweening to the global overview takes the camera out of the realm. Same contract as the
    // deselect return.
    const realmData = realmDataRef.current;
    const realmPhase = realmTransitionRef.current.phase;
    if (realmData !== null && (realmPhase === "entering" || realmPhase === "active")) {
      const bounds = realmVisibleBounds(
        world,
        realmData,
        new Set([...expandedParentsRef.current, realmData.rootId]),
        tokens);
      const measured = cameraTokens(tokens);
      const target = branchFocusTarget(world, realmData.dial, realmData.rootId, measured, width, height, {
        positions: realmPhase === "entering" ? realmData.insideTargets : undefined,
        scopedCapability: realmData.flat,
      }) ?? realmCameraTarget(bounds, measured, width, height, realmData.dial?.overviewPadPx);
      cameraTargetRef.current = target;
      userDrivenCameraRef.current = false;
      dampingRef.current = tokens.cameraDampingDefault;
      cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
      beginCameraTween(target);
      return;
    }
    // A fit the page raised by itself (the index folding, a lens) keeps a reopened camera; Fit and
    // the `0` key let it go before they get here.
    const held = heldCamera.target();
    if (held !== null) {
      cameraTargetRef.current = held;
      beginCameraTween(held);
      return;
    }
    // 3D "reset" — the way back after spinning the dome until you are lost.
    // Eases the pose to the rest pose (`DOME_YAW_DEFAULT`, `DOME_PITCH_DEFAULT`) and fits the camera
    // to that pose's dome bbox. The yaw target is the equivalent angle nearest
    // the current one, so it never takes the long way round.
    const dome = domeRuntimeRef.current;
    if (dome !== null && dome.active) {
      const targetYaw = domeNearestYawTurn(DOME_YAW_DEFAULT, dome.yaw);
      dome.yawVel = 0;
      // Drop the landing target too — new input and an explicit reset always win.
      dome.yawSnap = null;
      dome.pitchVel = 0;
      dome.orbiting = false;
      dome.poseTween = { startYaw: dome.yaw, startPitch: dome.pitch, targetYaw, targetPitch: DOME_PITCH_DEFAULT, startMs: performance.now(), durationMs: DOME_POSE_MS };
      const target = domeFitTarget(dome.model, targetYaw, DOME_PITCH_DEFAULT, width, height, tokens);
      if (target !== null) {
        cameraTargetRef.current = target;
        restDomeAtFit(dome, target, targetYaw, DOME_PITCH_DEFAULT);
        userDrivenCameraRef.current = false;
        dampingRef.current = tokens.cameraDampingDefault;
        cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
        beginCameraTween(target);
        lastActiveMsRef.current = performance.now();
        return;
      }
    }
    // Expand-all is a lens and its frame is the lens fit: the overview fit reserves the tool lane,
    // docking chips and readout, which would shrink and move the expanded map on "fit" or
    // "auto-arrange". One lens, one frame.
    if (overviewFitRef.current === "full" && mapLensKindRef.current !== "recent" && spotlightIdsRef.current !== null && runSpotlightFitRef.current?.()) {
      return;
    }
    // Panel-aware: spring back to the overview centered in the VISIBLE area, not
    // behind the left ReaderLens panel (design guardian's camera rejection). Fits the
    // SPINE bbox (not the full 295-node bounds) so "fit view" reframes the same
    // legible 8-node spine as the initial entry — and keeps `overviewScaleRef`
    // on the same spine bounds so the zoom-ratio/altitude anchor stays at ratio 1.
    const fitBounds = overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current);
    const measuredTokens = overviewFitTokens(cameraTokens(tokens));
    const overviewTarget = computeOverviewCameraTarget(fitBounds, width, height, measuredTokens, world.nodes.length, dialOverviewFit(world));
    cameraTargetRef.current = overviewTarget;
    userDrivenCameraRef.current = false;
    overviewScaleRef.current = computeOverviewFitScale(fitBounds, width, height, measuredTokens, world.nodes.length, dialOverviewFit(world));
    dampingRef.current = tokens.cameraDampingDefault;
    // Dive-zoom fix — "fit view"/relayout is a PROGRAMMATIC camera move, so it
    // eases via the cubic transition tween (reduced-motion → spring/snap), not
    // whatever a preceding wheel gesture left in interactive mode.
    cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
    beginCameraTween(overviewTarget);
  }, [beginCameraTween, cameraAngularFreqRef, cameraTargetRef, cameraTokens, clusteredIdsRef, dampingRef, domeFitTarget, domeRuntimeRef, expandedParentsRef, hasInitializedRef, heldCamera, lastActiveMsRef, mapLensKindRef, overviewFitRef, overviewScaleRef, realmDataRef, realmTransitionRef, runSpotlightFitRef, spotlightIdsRef, userDrivenCameraRef, viewportRef, worldRef]);
  return { runOverviewFit };
}
