import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import { axesAt, type CameraAxes, type CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { PointerMachineState } from "@/shared/lib/map-canvas/pointer/pointer-state-machine";
import { followOrbitTarget, startOrbitCadence, type OrbitCadence } from "../../model/camera/orbit-cadence";
import {
  CAMERA_TRANSITION_MIN_MS,
  cameraTransitionDurationMs,
  easeInOutCubic,
  easeOutCubic,
  type CameraKeyframe,
  type CameraTweenAltitude,
} from "../../model/camera/camera-easing";
import {
  chargeTierLag,
  commitDomeEntrySweep,
  setDomeFolding,
  DOME_ASSEMBLE_TOTAL_MS,
  DOME_ENTRY_SWEEP_MS,
  DOME_POSE_LAG_SCALE,
  DOME_TIER_LAG_DECAY_PER_MS,
  updateDomeFrame,
} from "../../model/dome-view/frame";
import { flatAnchorOf } from "../../model/dome-view/flat-anchor";
import { askNeuralCloud, sameCloudInputs, type NeuralCloud } from "../../model/dome-view/neural-cloud";
import { holdNeuralGraph, neuralGraphOf } from "../../model/dome-view/neural/neural-graph";
import {
  clampDomePitch,
  DOME_POSE_MS,
  domeFocusYaw,
  domeNearestYawTurn,
  stepDomeDragSpring,
} from "../../model/dome-view/camera/orbit";
import { domeNudgeSlidePx } from "../../model/dome-view/camera/nudge-slide";
import { stepOrbitRelease } from "../../model/dome-view/camera/orbit-release";
import {
  DOME_NODE_FIT_ALLOWANCE_PX,
  domeEgoWorldBounds,
  domeWorldBounds,
  projectDomeCoord,
} from "../../model/dome-view/camera/projection";
import {
  beginDomeMorph,
  createDomeRuntime,
  DOME_FLY_MS,
  restDomeAtFit,
  settleDomeRuntimeOffscreen,
  type DomeRuntime,
} from "../../model/dome-view/runtime";
import { standLeftDome } from "../../model/dome-view/left-dome";
import type { DomeModel } from "../../model/dome-view/dome-shapes";
import type { RealmTransitionState } from "../../model/realm/realm-transition";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { computeOverviewCameraTarget, computeOverviewFitScale } from "../camera/target/fit-targets";
import { computeDomeFocusCameraTarget } from "../camera/target/focus-fit";
import { overviewBoundsFor, type OverviewFit } from "../camera/topology-overview-fit";
import { dialOverviewFit } from "../world/framing/dial-world-framing";
import { radiusForKind } from "../world/geometry/node-radius";
import type { ArrangeFailure } from "../world/lifecycle/use-topology-world-lifecycle";
import { type TopologyWorld } from "../world/topology-world";
import type { HeldCameraSeam } from "../camera/held-camera";

type SourceRef<T> = { current: T; };

/**
 * How far inside the free canvas a nudged node lands (CSS px) — enough for its disc, its
 * selection ring and the start of its name to clear the panel edge.
 */
const DOME_NUDGE_MARGIN_PX = 64;

/** A cloud asked of Rust: `"asked"` until it answers, and the failure's code when it gave none. */
export interface PendingCloud {
  /** The world the cloud is for; a rebuilt one with the same concepts and relations takes its place. */
  world: TopologyWorld;
  answer: NeuralCloud | "asked" | { code: string };
}

export interface DomeFrameStageSources {
  view3dRef: SourceRef<boolean>;
  realmTransitionRef: SourceRef<RealmTransitionState>;
  domeRuntimeRef: SourceRef<DomeRuntime | null>;
  domeWorldSourceRef: SourceRef<TopologyWorld | null>;
  domeModelBuildRef: SourceRef<PendingCloud | null>;
  domeFitPendingRef: SourceRef<boolean>;
  domeFitDurationRef: SourceRef<number | undefined>;
  flatFitPendingRef: SourceRef<boolean>;
  domeFocusPendingRef: SourceRef<{ slug: string | null; } | null>;
  cameraRef: SourceRef<CameraAxes>;
  cameraTargetRef: SourceRef<CameraTarget>;
  dampingRef: SourceRef<number>;
  cameraAngularFreqRef: SourceRef<number | null>;
  userDrivenCameraRef: SourceRef<boolean>;
  overviewScaleRef: SourceRef<number>;
  overviewFitRef: SourceRef<OverviewFit>;
  expandedParentsRef: SourceRef<ReadonlySet<string>>;
  clusteredIdsRef: SourceRef<ReadonlySet<string>>;
  pointerMachineRef: SourceRef<PointerMachineState>;
  reducedMotionRef: SourceRef<boolean>;
  lastActiveMsRef: SourceRef<number>;
  viewportRef: SourceRef<{ width: number; height: number; dpr: number; }>;
  beginCameraTween: (target: CameraTarget, durationOverrideMs?: number, ease?: "out", altitude?: CameraTweenAltitude) => void;
  cameraTokens: (tokens: OntologyMapTokens) => OntologyMapTokens & { obstacleInsetLeft?: number; obstacleInsetRight?: number };
  domeFitTarget: (
    model: DomeModel,
    yaw: number,
    pitch: number,
    width: number,
    height: number,
    tokens: OntologyMapTokens,
  ) => CameraTarget | null;
  /** A cloud Rust did not give, and `null` once one is drawn, it is asked for again or 3D is off. */
  onCloudFailureChange: (failure: ArrangeFailure | null) => void;
  /** A reopened Neural camera: the first cloud stands at its turn and tilt, and its fit lands on it. */
  heldCamera: HeldCameraSeam;
}

/** Whether a viewport at `target` sees any of `bounds`, in the same world units. */
function seesBounds(target: CameraTarget, bounds: { minX: number; minY: number; maxX: number; maxY: number }, width: number, height: number): boolean {
  const halfW = width / 2 / target.tscale;
  const halfH = height / 2 / target.tscale;
  return target.tx + halfW >= bounds.minX && target.tx - halfW <= bounds.maxX && target.ty + halfH >= bounds.minY && target.ty - halfH <= bounds.maxY;
}

function sameTarget(a: CameraTarget, b: CameraTarget): boolean {
  return Math.abs(a.tx - b.tx) < 0.01 && Math.abs(a.ty - b.ty) < 0.01 && Math.abs(a.tscale - b.tscale) < 1e-4;
}

/** The click's own move, while the camera still stands where it landed. */
function standingNudge(dome: DomeRuntime, current: CameraTarget): DomeRuntime["nudgeReturn"] {
  return dome.nudgeReturn !== null && sameTarget(current, dome.nudgeReturn.landed) ? dome.nudgeReturn : null;
}

/** The whole-cloud fit, while the camera, or the view a click's move left from, is still on it. */
function untouchedRestFit(dome: DomeRuntime, current: CameraTarget): DomeRuntime["restFit"] {
  const rest = dome.restFit;
  return rest !== null && sameTarget(standingNudge(dome, current)?.before ?? current, rest) ? rest : null;
}

/** Would the camera at `fit` put this cell, where the cloud stands now, under a side panel? */
function fitHidesCell(dome: DomeRuntime, slug: string, fit: CameraTarget, width: number, panels: { left: number; right: number }): boolean {
  const coord = dome.model.coords.get(slug);
  if (coord === undefined) return false;
  const x = (projectDomeCoord(dome.model, coord, dome.yaw, dome.pitch).wx - fit.tx) * fit.tscale + width / 2;
  return x < panels.left + DOME_NODE_FIT_ALLOWANCE_PX || x > width - panels.right - DOME_NODE_FIT_ALLOWANCE_PX;
}

export function createDomeFrameStage(sources: DomeFrameStageSources) {
  const {
    view3dRef,
    realmTransitionRef,
    domeRuntimeRef,
    domeWorldSourceRef,
    domeModelBuildRef,
    domeFitPendingRef,
    domeFitDurationRef,
    flatFitPendingRef,
    domeFocusPendingRef,
    cameraRef,
    cameraTargetRef,
    dampingRef,
    cameraAngularFreqRef,
    userDrivenCameraRef,
    overviewScaleRef,
    overviewFitRef,
    expandedParentsRef,
    clusteredIdsRef,
    pointerMachineRef,
    reducedMotionRef,
    lastActiveMsRef,
    viewportRef,
    beginCameraTween,
    cameraTokens,
    domeFitTarget,
    onCloudFailureChange,
    heldCamera,
  } = sources;
  let orbitCadence: OrbitCadence | null = null;
  /** The world Rust gave no cloud for, not asked about again until Arrange again or 3D turned off and on. */
  let unanswered: TopologyWorld | null = null;
  let failureShown = false;

  const reportFailure = (code: string | null) => {
    if (code === null && !failureShown) return;
    failureShown = code !== null;
    onCloudFailureChange(code === null ? null : { code, arrangeAgain });
  };
  const arrangeAgain = () => {
    unanswered = null;
    reportFailure(null);
    lastActiveMsRef.current = performance.now();
  };

  const askCloud = (world: TopologyWorld): PendingCloud => {
    const pending: PendingCloud = { world, answer: "asked" };
    askNeuralCloud(world, () => domeModelBuildRef.current === pending).then(
      (cloud) => {
        pending.answer = cloud;
      },
      (error: unknown) => {
        pending.answer = { code: failureCodeOf(error) ?? "layout-failed" };
      },
    );
    return pending;
  };

  /** The cloud and camera as the person left them; null on a first arrival, and where that camera would see none of the cloud. */
  const comeBack = (coords: DomeModel["coords"], width: number, height: number): DomeRuntime | null => {
    const left = heldCamera.left();
    if (left === null || left.dome === null) return null;
    const dome = standLeftDome(left.dome, coords, left.camera, left.fitted);
    const cloud = domeWorldBounds(dome.model, dome.yaw, dome.pitch);
    if (cloud !== null && !seesBounds(left.camera, cloud, width, height)) {
      heldCamera.forgetLeft();
      return null;
    }
    cameraTargetRef.current = left.camera;
    cameraRef.current = axesAt(left.camera);
    userDrivenCameraRef.current = left.userDriven;
    return dome;
  };

  return function runDomeFrameStage(
    now: number,
    dt: number,
    tokens: OntologyMapTokens,
    world: TopologyWorld,
    width: number,
    height: number,
  ): boolean {
    {
      const domeTargetOn = view3dRef.current && realmTransitionRef.current.phase === "idle";
      if (!view3dRef.current) {
        unanswered = null;
        reportFailure(null);
        const answer = domeModelBuildRef.current?.answer;
        if (typeof answer === "object" && "code" in answer) domeModelBuildRef.current = null;
      } else if (unanswered !== null && unanswered !== world && sameCloudInputs(unanswered, world)) {
        unanswered = world;
      }
      let dome = domeRuntimeRef.current;
      if (domeTargetOn || (dome !== null && dome.rampClock > 0)) {
        const shown = domeWorldSourceRef.current;
        if (dome !== null && shown !== null && shown !== world && unanswered !== world && sameCloudInputs(shown, world)) {
          domeModelBuildRef.current = null;
          domeWorldSourceRef.current = world;
          holdNeuralGraph(world.edges, neuralGraphOf(shown.edges));
          dome.settling = false;
          unanswered = null;
          reportFailure(null);
        }
        if (domeTargetOn && unanswered !== world && (dome === null || domeWorldSourceRef.current !== world)) {
          let pending = domeModelBuildRef.current;
          if (pending !== null && pending.world !== world && sameCloudInputs(pending.world, world)) pending.world = world;
          if (pending === null || pending.world !== world) {
            unanswered = null;
            pending = askCloud(world);
            domeModelBuildRef.current = pending;
          }
          if (pending.answer === "asked") {
            lastActiveMsRef.current = now;
            // The first cloud is awaited over the flat map, or over bare ground by a person coming back to
            // it; a later one behind the picture it replaces, held because the new world's concepts have no
            // place in the cloud that is drawn.
            if (dome === null) return !heldCamera.left()?.dome;
            dome.settling = true;
            return false;
          }
          domeModelBuildRef.current = null;
          if ("code" in pending.answer) {
            unanswered = world;
            if (dome !== null) dome.settling = false;
            reportFailure(pending.answer.code);
          } else {
            reportFailure(null);
            const { coords, graph } = pending.answer;
            domeWorldSourceRef.current = world;
            holdNeuralGraph(world.edges, graph);
            const stood = dome === null ? comeBack(coords, width, height) : null;
            if (stood !== null) {
              dome = stood;
              domeRuntimeRef.current = dome;
            } else if (dome === null) {
              dome = createDomeRuntime({ ...flatAnchorOf(world.nodes), coords });
              domeRuntimeRef.current = dome;
              // A reopened map stands at the turn and tilt the person left, with no entry sweep to
              // swing it there: the first frame is the stored picture.
              const held = heldCamera.neural();
              if (held !== null) {
                dome.yaw = dome.yawTarget = held.yaw;
                dome.pitch = dome.pitchTarget = clampDomePitch(held.pitch);
                dome.entryArmed = false;
              }
              // When the map loads with 3D already on (a saved preference on
              // revisit) the toggle effect never runs, so the first fit is
              // scheduled here.
              domeFitPendingRef.current = true;
              domeFitDurationRef.current = DOME_ASSEMBLE_TOTAL_MS;
            } else {
              dome.settling = false;
              /*
               * **The structure stays where it stood.** A selection opens its ancestors in
               * the flat layout, which rebuilds the world, and the model's anchor
               * (`centerX/Y`, `unit`) is derived from that flat layout, so a new cloud keeps
               * the anchor it was drawn at.
               */
              const { centerX, centerY, unit } = dome.model;
              beginDomeMorph(dome, { centerX, centerY, unit, coords }, now, reducedMotionRef.current ? 0 : DOME_POSE_MS);
              dome.drawnBounds = null;
              dome.drag = null;
              // Refit only when the new shape does not fit the viewport at the current zoom.
              const b = domeWorldBounds(dome.model, dome.yaw, dome.pitch);
              if (b !== null) {
                const scale = cameraRef.current.scale.value;
                const spanX = (b.maxX - b.minX) * 1.3 * scale;
                const spanY = (b.maxY - b.minY) * 1.3 * scale;
                if (spanX > width || spanY > height) {
                  domeFitPendingRef.current = true;
                  domeFitDurationRef.current = Math.max(DOME_POSE_MS, DOME_ASSEMBLE_TOTAL_MS - dome.rampClock);
                }
              }
            }
          }
        }
        // With no cloud, the flat map stays and is used as it is, under the notice that says so.
        if (dome === null) return true;
        dome.active = domeTargetOn;
        if (domeFitPendingRef.current && domeTargetOn) {
          domeFitPendingRef.current = false;
          const fit = domeFitTarget(dome.model, dome.yaw, dome.pitch, width, height, tokens);
          if (fit !== null) {
            // A reopened camera stands in for the fit, unless it would see none of the cloud.
            let held = heldCamera.target();
            const cloud = domeWorldBounds(dome.model, dome.yaw, dome.pitch);
            if (held !== null && cloud !== null && !seesBounds(held, cloud, width, height)) {
              heldCamera.letGo();
              held = null;
            }
            const target = held ?? fit;
            cameraTargetRef.current = target;
            // If the fit scale is below the 2D floor, lower the floor to it.
            // Otherwise target ≠ value persists and the wheel anchor computes
            // against a zoom that does not exist (see the `fitScale` JSDoc).
            restDomeAtFit(dome, fit, dome.yaw, dome.pitch);
            userDrivenCameraRef.current = false;
            dampingRef.current = tokens.cameraDampingDefault;
            cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
            if (held !== null) {
              // Already where the flat frames before the cloud stood; nothing to travel.
              cameraRef.current = axesAt(held);
            } else {
              /*
               * The fit rides the choreography clock: entry takes the assembly length, a refit the morph
               * length (`domeFitDurationRef`).
               */
              beginCameraTween(target, domeFitDurationRef.current);
            }
            domeFitDurationRef.current = undefined;
          }
        }
        const dtMs = dt * 1000;
        setDomeFolding(dome, !domeTargetOn);
        if (reducedMotionRef.current) {
          dome.rampClock = domeTargetOn ? DOME_ASSEMBLE_TOTAL_MS : 0;
          /*
           * Under reduced motion there is no entry sweep at all (app-generated motion, so WCAG 2.3.3's direct-manipulation exception
           * does not apply). `commitDomeEntrySweep` is not used: it folds a drawn sweep into the pose, which would add an angle never drawn.
           */
          dome.entryArmed = false;
        } else {
          dome.rampClock = Math.max(
            0,
            Math.min(DOME_ASSEMBLE_TOTAL_MS, dome.rampClock + (domeTargetOn ? dtMs : -dtMs * 1.6)),
          );
          /*
           * The entry sweep runs on its own clock and outlives assembly (`DOME_ENTRY_SWEEP_MS`; tier ramps are low during assembly, so
           * turning barely moves a node); spent, it disarms itself and the branch disappears from later frames.
           */
          if (dome.entryArmed) {
            dome.entryClock += domeTargetOn ? dtMs : dtMs * 4;
            if (dome.entryClock >= DOME_ENTRY_SWEEP_MS) dome.entryArmed = false;
          }
        }

        /*
         * The return fit starts with the teardown and lasts as long; the 2D overview bounds do not depend
         * on the ramp, so the target is known on the first frame.
         */
        if (flatFitPendingRef.current && !domeTargetOn) {
          flatFitPendingRef.current = false;
          const teardownMs = reducedMotionRef.current ? 0 : dome.rampClock / 1.6;
          // Use the same live panel measurement as fit-view; static reservations
          // can send the returning map underneath INDEX before a later fit corrects it.
          const fitTokens = cameraTokens(tokens);
          const flatTarget = computeOverviewCameraTarget(
            overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current),
            width,
            height,
            fitTokens,
            world.nodes.length,
            dialOverviewFit(world),
          );
          cameraTargetRef.current = flatTarget;
          overviewScaleRef.current = computeOverviewFitScale(
            overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current),
            width,
            height,
            fitTokens,
            world.nodes.length,
            dialOverviewFit(world),
          );
          // This is a programmatic move, so it uses the transition easing
          // rather than the interactive spring a preceding wheel gesture left
          // behind — same contract as 2D fit-view.
          userDrivenCameraRef.current = false;
          dampingRef.current = tokens.cameraDampingDefault;
          cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
          beginCameraTween(flatTarget, teardownMs > 0 ? teardownMs : undefined, undefined, "held-at-target");
          lastActiveMsRef.current = now;
        }
        // 3D selection reframe: consume the ticket the focus effect left (`domeFocusPendingRef`). The node may be on the far side, so zoom
        // and pan alone would enlarge it while still occluded: the yaw (to the front) and the camera pan/zoom ride the same cubic
        // ease-in-out clock and arrive together.
        if (
          domeFocusPendingRef.current !== null &&
          domeTargetOn &&
          // Gestures win: while the user is orbiting or dragging, the ticket
          // is dropped rather than starting a programmatic move — input
          // always wins, symmetric with the tween-interrupt contract.
          !dome.orbiting &&
          pointerMachineRef.current.phase !== "dragging"
        ) {
          const pending = domeFocusPendingRef.current;
          domeFocusPendingRef.current = null;
          const { width, height } = viewportRef.current;
          if (width > 0 && height > 0) {
            if (pending.slug === null) {
              // A resize with nothing selected. The fit is made again for its own pose, so a turn since then moves nothing.
              const { yaw, pitch } = untouchedRestFit(dome, cameraTargetRef.current) ?? dome;
              const target = domeFitTarget(dome.model, yaw, pitch, width, height, tokens);
              if (target !== null) {
                cameraTargetRef.current = target;
                restDomeAtFit(dome, target, yaw, pitch);
                userDrivenCameraRef.current = false;
                dampingRef.current = tokens.cameraDampingDefault;
                cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
                beginCameraTween(target);
              }
            } else {
              // A selection is interaction, so the entry sweep folds into the pose, even for a
              // node with no coordinate (a kind outside the dome model).
              commitDomeEntrySweep(dome);
              const coord = dome.model.coords.get(pending.slug);
              if (coord !== undefined) {
                dome.orbiting = false;
                dome.yawVel = 0;
                // Drop the landing target too — new input and an explicit
                // reset always win.
                dome.yawSnap = null;
                dome.pitchVel = 0;
                const targetYaw = domeFocusYaw(coord, dome.yaw);
                const targetPitch = clampDomePitch(dome.pitch);
                const egoIds = [pending.slug, ...(world.neighborMap.get(pending.slug) ?? [])];
                const b = domeEgoWorldBounds(dome.model, egoIds, targetYaw, targetPitch);
                if (b !== null) {
                  const overviewEntryScale = overviewScaleRef.current * tokens.overviewEntryRatio;
                  const anchorAtTarget = projectDomeCoord(dome.model, coord, targetYaw, targetPitch);
                  const target = computeDomeFocusCameraTarget(
                    b,
                    cameraTokens(tokens),
                    width,
                    height,
                    overviewEntryScale,
                    dome.fitScale,
                    { x: anchorAtTarget.wx, y: anchorAtTarget.wy },
                  );
                  const start: CameraKeyframe = {
                    x: cameraRef.current.x.value,
                    y: cameraRef.current.y.value,
                    scale: cameraRef.current.scale.value,
                  };
                  // Duration is the larger of the camera term (distance
                  // proportional, the existing formula) and the pose term
                  // (half a turn = `DOME_POSE_MS`), so both axes arrive
                  // together on one clock.
                  const yawSpan = Math.abs(targetYaw - dome.yaw) + Math.abs(targetPitch - dome.pitch);
                  const yawMs =
                    CAMERA_TRANSITION_MIN_MS +
                    Math.min(1, yawSpan / Math.PI) * (DOME_POSE_MS - CAMERA_TRANSITION_MIN_MS);
                  const durationMs = Math.max(
                    cameraTransitionDurationMs(start, { x: target.tx, y: target.ty, scale: target.tscale }),
                    yawMs,
                  );
                  dome.poseTween = { startYaw: dome.yaw, startPitch: dome.pitch, targetYaw, targetPitch, startMs: now, durationMs };
                  cameraTargetRef.current = target;
                  userDrivenCameraRef.current = false;
                  dampingRef.current = tokens.cameraDampingDefault;
                  cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
                  beginCameraTween(target, durationMs);
                }
              }
            }
          }
        }
        /*
         * Double-click or Enter writes `flyRequest`; Esc / Home write null, flying back to the view the
         * first fly-to left from. Gestures win over programmatic moves.
         */
        if (
          dome.flyRequest !== null &&
          domeTargetOn &&
          !dome.settling &&
          !dome.orbiting &&
          pointerMachineRef.current.phase !== "dragging"
        ) {
          const request = dome.flyRequest;
          dome.flyRequest = null;
          const { width: vw, height: vh } = viewportRef.current;
          const rest = untouchedRestFit(dome, cameraTargetRef.current);
          if (request.unnudge === true || request.panelClosed === true) {
            const current = cameraTargetRef.current;
            const back = dome.nudgeReturn;
            let target: CameraTarget | null = null;
            if (request.unnudge === true) {
              // The selection cleared: undo the click's nudge if the view is still where it put it.
              dome.nudgeReturn = null;
              if (back !== null && dome.flight === null && sameTarget(current, back.landed)) target = { ...back.before };
            } else if (rest !== null && dome.flight === null && vw > 0 && vh > 0) {
              target = domeFitTarget(dome.model, rest.yaw, rest.pitch, vw, vh, tokens);
              if (target !== null) restDomeAtFit(dome, target, rest.yaw, rest.pitch);
            }
            if (target !== null && !sameTarget(current, target)) {
              cameraTargetRef.current = target;
              userDrivenCameraRef.current = false;
              dampingRef.current = tokens.cameraDampingDefault;
              cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
              beginCameraTween(target);
              lastActiveMsRef.current = now;
            }
          } else if (request.nudge === true && request.slug !== null && vw > 0 && vh > 0 && rest !== null) {
            /*
             * At the rest fit Neural lights dependencies across the whole cloud, so a click refits the cloud, as
             * it stands, into the area the panels leave free. A resize repeats the fit it finds, so a turn since
             * then moves nothing, unless that hides the cell; the pose it then takes stays for the next resize.
             */
            const current = cameraTargetRef.current;
            const standing = standingNudge(dome, current);
            let { yaw, pitch } = request.resized === true ? (standing?.pose ?? rest) : dome;
            let target = domeFitTarget(dome.model, yaw, pitch, vw, vh, tokens);
            if (request.resized === true && target !== null) {
              const { obstacleInsetLeft: left = 0, obstacleInsetRight: right = 0 } = cameraTokens(tokens);
              if (fitHidesCell(dome, request.slug, target, vw, { left, right })) {
                ({ yaw, pitch } = dome);
                target = domeFitTarget(dome.model, yaw, pitch, vw, vh, tokens);
              }
            }
            if (target !== null && !sameTarget(current, target)) {
              dome.nudgeReturn = { before: standing?.before ?? { ...current }, landed: { ...target }, pose: { yaw, pitch } };
              dome.fitScale = Math.min(dome.fitScale ?? target.tscale, target.tscale);
              cameraTargetRef.current = target;
              userDrivenCameraRef.current = false;
              dampingRef.current = tokens.cameraDampingDefault;
              cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
              beginCameraTween(target);
              lastActiveMsRef.current = now;
            }
          } else if (request.nudge === true && request.slug !== null && vw > 0 && vh > 0) {
            /*
             * The click's one allowed move (see `DomeRuntime.flyRequest`): slide sideways
             * until the selected node clears the panels, and nothing else.
             */
            const coord = dome.model.coords.get(request.slug);
            if (coord !== undefined) {
              const at = projectDomeCoord(dome.model, coord, dome.yaw, dome.pitch);
              const measured = cameraTokens(tokens);
              const current = cameraTargetRef.current;
              const toScreenX = (wx: number) => (wx - current.tx) * current.tscale + vw / 2;
              const sx = toScreenX(at.wx);
              const lo = measured.safeInsetLeft + DOME_NUDGE_MARGIN_PX;
              const hi = vw - measured.safeInsetRight - DOME_NUDGE_MARGIN_PX;
              // The slide clears the node: into the free area, always keeping the node itself clear.
              const shift = domeNudgeSlidePx(sx, sx, sx, lo, hi);
              if (Math.abs(shift) > 0.5) {
                const target = { tx: current.tx + shift / current.tscale, ty: current.ty, tscale: current.tscale };
                // Chained nudges keep the first view as the one a deselect returns to.
                const before = standingNudge(dome, current)?.before ?? { ...current };
                dome.nudgeReturn = { before, landed: { ...target } };
                cameraTargetRef.current = target;
                userDrivenCameraRef.current = false;
                dampingRef.current = tokens.cameraDampingDefault;
                cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
                beginCameraTween(target);
                lastActiveMsRef.current = now;
              }
            }
          } else if (vw > 0 && vh > 0) {
            commitDomeEntrySweep(dome);
            dome.yawVel = 0;
            dome.pitchVel = 0;
            dome.yawSnap = null;
            const flyCamera = (target: CameraTarget) => {
              cameraTargetRef.current = target;
              userDrivenCameraRef.current = false;
              dampingRef.current = tokens.cameraDampingDefault;
              cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
              beginCameraTween(target, DOME_FLY_MS, "out");
            };
            const flyer = dome;
            const flyPose = (targetYaw: number, targetPitch: number) => {
              flyer.poseTween = {
                startYaw: flyer.yaw,
                startPitch: flyer.pitch,
                targetYaw,
                targetPitch,
                startMs: now,
                durationMs: DOME_FLY_MS,
                ease: "out",
              };
            };
            if (request.slug === null) {
              const back = dome.flight;
              dome.flight = null;
              if (back !== null) {
                flyPose(domeNearestYawTurn(back.returnYaw, dome.yaw), clampDomePitch(back.returnPitch));
                flyCamera({ ...back.returnCamera });
              } else {
                const target = domeFitTarget(dome.model, dome.yaw, dome.pitch, vw, vh, tokens);
                if (target !== null) {
                  restDomeAtFit(dome, target, dome.yaw, dome.pitch);
                  flyCamera(target);
                }
              }
            } else {
              const coord = dome.model.coords.get(request.slug);
              if (coord !== undefined) {
                const targetYaw = domeFocusYaw(coord, dome.yaw);
                const targetPitch = clampDomePitch(dome.pitch);
                const egoIds = [request.slug, ...(world.neighborMap.get(request.slug) ?? [])];
                const b = domeEgoWorldBounds(dome.model, egoIds, targetYaw, targetPitch);
                if (b !== null) {
                  const overviewEntryScale = overviewScaleRef.current * tokens.overviewEntryRatio;
                  const anchorAtTarget = projectDomeCoord(dome.model, coord, targetYaw, targetPitch);
                  const target = computeDomeFocusCameraTarget(
                    b,
                    cameraTokens(tokens),
                    vw,
                    vh,
                    overviewEntryScale,
                    dome.fitScale,
                    { x: anchorAtTarget.wx, y: anchorAtTarget.wy },
                  );
                  // The first fly-to remembers where the reader was; a second one keeps
                  // that memory, so Esc always lands on the view they chose.
                  dome.flight = {
                    slug: request.slug,
                    returnYaw: dome.flight?.returnYaw ?? dome.yaw,
                    returnPitch: dome.flight?.returnPitch ?? dome.pitch,
                    // A nudge before the flight is the click's, not the reader's: return past it.
                    returnCamera:
                      dome.flight?.returnCamera ??
                      { ...(standingNudge(dome, cameraTargetRef.current)?.before ?? cameraTargetRef.current) },
                  };
                  dome.nudgeReturn = null;
                  flyPose(targetYaw, targetPitch);
                  flyCamera(target);
                }
              }
            }
            lastActiveMsRef.current = now;
          }
        }
        // Programmatic pose moves (reset, selection reframe). If an orbit
        // drag starts, the gesture wins and continues from the current pose.
        const pose = dome.poseTween;
        if (pose !== null) {
          if (dome.orbiting) {
            dome.poseTween = null;
          } else {
            const t = (now - pose.startMs) / pose.durationMs;
            if (t >= 1 || reducedMotionRef.current) {
              dome.yaw = pose.targetYaw;
              dome.pitch = pose.targetPitch;
              dome.poseTween = null;
            } else {
              const e = pose.ease === "out" ? easeOutCubic(t) : easeInOutCubic(t);
              const previousPoseYaw = dome.yaw;
              dome.yaw = pose.startYaw + (pose.targetYaw - pose.startYaw) * e;
              dome.pitch = pose.startPitch + (pose.targetPitch - pose.startPitch) * e;
              chargeTierLag(dome.lag, dome.yaw - previousPoseYaw, DOME_POSE_LAG_SCALE);
            }
            dome.yawVel = 0;
            // Drop the landing target too — new input and an explicit reset
            // always win.
            dome.yawSnap = null;
            dome.pitchVel = 0;
            dome.yawTarget = dome.yaw;
            dome.pitchTarget = dome.pitch;
          }
        }
        if (dome.orbiting) {
          orbitCadence ??= startOrbitCadence(dome.yawTarget, dome.pitchTarget);
          followOrbitTarget(dome, orbitCadence, reducedMotionRef.current);
        } else {
          orbitCadence = null;
        }
        if (!dome.orbiting && dome.poseTween === null) stepOrbitRelease(dome, dtMs);
        // Tier torsion decay (spring-back) — the hero's elastic torsion.
        const lagDecay = Math.pow(DOME_TIER_LAG_DECAY_PER_MS, dtMs);
        dome.lag.domain = Math.abs(dome.lag.domain) < 1e-5 ? 0 : dome.lag.domain * lagDecay;
        dome.lag.capability = Math.abs(dome.lag.capability) < 1e-5 ? 0 : dome.lag.capability * lagDecay;
        dome.lag.element = Math.abs(dome.lag.element) < 1e-5 ? 0 : dome.lag.element * lagDecay;
        // In-plane node drag: a critically damped spring, reusing the crisp
        // layer's angular frequency.
        if (dome.drag !== null) {
          const coord = dome.model.coords.get(dome.drag.nodeId);
          if (coord === undefined) {
            dome.drag = null;
          } else {
            if (reducedMotionRef.current) {
              dome.drag.spring.px = dome.drag.targetPx;
              dome.drag.spring.pz = dome.drag.targetPz;
              dome.drag.spring.vx = 0;
              dome.drag.spring.vz = 0;
            } else {
              stepDomeDragSpring(
                dome.drag.spring,
                dome.drag.targetPx,
                dome.drag.targetPz,
                dtMs,
                tokens.cameraSpringAngFreqInteractive,
              );
            }
            coord.px = dome.drag.spring.px;
            coord.pz = dome.drag.spring.pz;
            const settled =
              Math.abs(dome.drag.spring.px - dome.drag.targetPx) < 0.05 &&
              Math.abs(dome.drag.spring.pz - dome.drag.targetPz) < 0.05 &&
              Math.abs(dome.drag.spring.vx) < 0.05 &&
              Math.abs(dome.drag.spring.vz) < 0.05;
            if (dome.drag.released === true && (settled || reducedMotionRef.current)) dome.drag = null;
          }
        }
        if (dome.rampClock > 0) {
          // The dot radius denominator — the same formula draw and
          // hit-testing multiply by.
          updateDomeFrame(
            dome,
            world.nodes,
            (n) => radiusForKind(n.kind, tokens) * n.magnitudeScale,
            now,
            // A Neural node is a fixed number of SCREEN pixels, so the zoom has
            // to be divided back out here (`DOME_NODE_PX`).
            cameraRef.current.scale.value,
          );
        } else if (dome.frame.size > 0) {
          dome.frame.clear();
          dome.drawnBounds = null;
          dome.fitScale = null;
          dome.restFit = null;
          dome.frameEpoch++;
        }
      } else if (dome !== null) {
        dome.active = false;
        // Fully off screen: rest every in-flight motion so the idle gate can
        // fold (see `settleDomeRuntimeOffscreen` — before this, a single 3D
        // visit kept the 2D map awake at 120 frames/s for the whole session).
        settleDomeRuntimeOffscreen(dome);
        domeFocusPendingRef.current = null;
        if (dome.frame.size > 0) {
          dome.frame.clear();
          dome.drawnBounds = null;
          dome.fitScale = null;
          dome.restFit = null;
          dome.frameEpoch++;
        }
      }
    }

    return true;
  };
}
