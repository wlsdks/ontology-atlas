import { MOTION } from "@/shared/motion";
import {
  type RefObject
} from "react";
import { lastDialFrame } from "../../dial/frame/frame";
import type { CameraAxes, CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { MAX_FRAME_DELTA_SECONDS } from "@/shared/lib/map-canvas/camera/spring";
import { type PointerMachineState } from "@/shared/lib/map-canvas/pointer/pointer-state-machine";
import { ambientSleepFactor, isAmbientAsleep } from "../../model/ambient/ambient-sleep";
import { easeInOutCubic } from "../../model/camera/camera-easing";
import { DOME_ASSEMBLE_TOTAL_MS } from "../../model/dome-view/frame";
import { clampDomePitch } from "../../model/dome-view/camera/orbit";
import type { DomeRuntime } from "../../model/dome-view/runtime";
import { stepGrowthReplay, type GrowthReplay } from "../../model/ambient/growth-replay";
import {
  extendsGrace,
  isCameraUnsettled,
  isEgoTailAnimating,
  isSceneActive,
  shouldSkipFrame,
} from "../../model/ambient/idle-gate";
import {
  type RealmTransitionState
} from "../../model/realm/realm-transition";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import type { FlatDialFrameProps } from "../loop/topology-loop-contract";
import type { OntologyMapProps } from "../OntologyMap";
import type { NodeDragState } from "../input/topology-pointer-types";
import { readOntologyMapTokensOrNull } from "../../tokens/topology-read-tokens";
import { type TopologyWorld } from "../world/topology-world";
import { isWorldBuilding } from "../world/lifecycle/world-swap";
import { isNeuralSignalTravelling } from "../frame-draw/neural/neural-spread";

export const IDLE_GRACE_MS = 1200;
const VIEWPORT_SETTLE_FRAMES = 2;
const INTERACTION_DPR_CAP = 1;

interface Dependencies {
  pointerMachineRef: RefObject<PointerMachineState>;
  nodeDragRef: RefObject<NodeDragState | null>;
  pendingViewportRef: RefObject<{ width: number; height: number; dpr: number; } | null>;
  appliedDprScaleRef: RefObject<number | null>;
  viewportRef: RefObject<{ width: number; height: number; dpr: number; }>;
  commitViewportSizeRef: RefObject<(() => boolean) | null>;
  viewportSettleFramesRef: RefObject<number>;
  lastActiveMsRef: RefObject<number>;
  viewportRebuildPendingRef: RefObject<boolean>;
  rebuildViewportLayersRef: RefObject<(() => void) | null>;
  worldRef: RefObject<TopologyWorld | null>;
  lastFrameTimeRef: RefObject<number>;
  previewEdgePropRef: RefObject<NonNullable<OntologyMapProps["previewEdge"]> | null>;
  previewSignatureRef: RefObject<string | null>;
  previewEdgeHeldRef: RefObject<NonNullable<OntologyMapProps["previewEdge"]> | null>;
  previewTransitionRef: RefObject<{ start: number; duration: number; fromAlpha: number; toAlpha: number; fromCommit: number; toCommit: number; } | null>;
  previewAlphaRef: RefObject<number>;
  previewCommitRef: RefObject<number>;
  reducedMotionRef: RefObject<boolean>;
  navYieldUntilRef: RefObject<number>;
  cameraRef: RefObject<CameraAxes>;
  cameraTargetRef: RefObject<CameraTarget>;
  previousCameraSampleRef: RefObject<{ x: number; y: number; s: number; } | null>;
  lastInputMsRef: RefObject<number>;
  ambientSleepDelayRef: RefObject<number | undefined>;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  view3dRef: RefObject<boolean>;
  realmTransitionRef: RefObject<RealmTransitionState>;
  domeFocusPendingRef: RefObject<{ slug: string | null; } | null>;
  growthReplayRef: RefObject<GrowthReplay | null>;
  growthReplayAppearRef: RefObject<Map<string, number>>;
  endGrowthReplay: () => void;
  heatRef: RefObject<number>;
  homingActiveRef: RefObject<boolean>;
  selectionPulseRef: RefObject<{ nodeId: string; startAtMs: number; } | null>;
  hasDependsEdgesRef: RefObject<boolean>;
  focusedSlugRef: RefObject<string | null>;
  hasContainsEdgesRef: RefObject<boolean>;
  hoveredNodeIdRef: RefObject<string | null>;
  panelEmphasisNodeIdRef: RefObject<string | null>;
  hoveredClusterIdRef: RefObject<string | null>;
  trailLensPropRef: RefObject<RefObject<boolean> | null>;
  trailBrushPropRef: RefObject<RefObject<string | null> | null>;
  panelHoverPropRef: RefObject<RefObject<string | null> | null>;
    neuralRampRef: RefObject<number>;
  drawnTrailLensRef: RefObject<boolean>;
  trailLensRampRef: RefObject<number>;
  visitedTrailRef: RefObject<readonly string[]>;
  colorFocusRef: RefObject<{ focusedNodeId: string | null; selectedEdge: { sourceId: string; targetId: string; relationType?: string; } | null; } | null>;
  selectedEdgeRef: RefObject<{ sourceId: string; targetId: string; relationType?: string; } | null>;
  spotlightRampRef: RefObject<number>;
  spotlightIdsRef: RefObject<ReadonlySet<string> | null>;
  idleDebugEnabledRef: RefObject<boolean>;
  lastActiveCausesRef: RefObject<{ t: number; causes: string[]; } | null>;
  lightActiveRef: RefObject<boolean>;
  flatDialRef: RefObject<Pick<FlatDialFrameProps, "agent">>;
}
interface FrameResult {
  tokens: OntologyMapTokens;
  world: TopologyWorld;
  width: number;
  height: number;
  dpr: number;
  dt: number;
  awake: boolean;
  sceneStill: boolean;
  lightOnly: boolean;
}

/** Nothing to draw yet, or the screen is being left: the loop asks again next frame. */
export const FRAME_NOT_READY = "not-ready";
/** Nothing moves and the grace window has passed: the loop stops until woken. */
export const FRAME_ASLEEP = "asleep";

/** Commit viewport changes, advance preview clocks, and decide whether this frame needs work. */
export function createFrameGate({
  pointerMachineRef,
  nodeDragRef,
  pendingViewportRef,
  appliedDprScaleRef,
  viewportRef,
  commitViewportSizeRef,
  viewportSettleFramesRef,
  lastActiveMsRef,
  viewportRebuildPendingRef,
  rebuildViewportLayersRef,
  worldRef,
  lastFrameTimeRef,
  previewEdgePropRef,
  previewSignatureRef,
  previewEdgeHeldRef,
  previewTransitionRef,
  previewAlphaRef,
  previewCommitRef,
  reducedMotionRef,
  navYieldUntilRef,
  cameraRef,
  cameraTargetRef,
  previousCameraSampleRef,
  lastInputMsRef,
  ambientSleepDelayRef,
  domeRuntimeRef,
  view3dRef,
  realmTransitionRef,
  domeFocusPendingRef,
  growthReplayRef,
  growthReplayAppearRef,
  endGrowthReplay,
  heatRef,
  homingActiveRef,
  selectionPulseRef,
  hasDependsEdgesRef,
  focusedSlugRef,
  hasContainsEdgesRef,
  hoveredNodeIdRef,
  panelEmphasisNodeIdRef,
  hoveredClusterIdRef,
  trailLensPropRef,
  trailBrushPropRef,
  panelHoverPropRef, neuralRampRef, drawnTrailLensRef,
  trailLensRampRef,
  visitedTrailRef,
  colorFocusRef,
  selectedEdgeRef,
  spotlightRampRef,
  spotlightIdsRef,
  idleDebugEnabledRef,
  lastActiveCausesRef,
  lightActiveRef,
  flatDialRef,
}: Dependencies) {
  const result = {} as FrameResult;
  return function runFrameGate(
    now: number): FrameResult | typeof FRAME_NOT_READY | typeof FRAME_ASLEEP {

    // Lower the backing resolution while dragging (`INTERACTION_DPR_CAP`).
    // The transition happens exactly **twice** — at the start and end of an
    // interaction — so the canvas is not reallocated per frame.
    {
      const deviceDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
      const interacting =
        pointerMachineRef.current.phase === "dragging" || nodeDragRef.current !== null;
      const wantScale = interacting ? Math.min(deviceDpr, INTERACTION_DPR_CAP) : deviceDpr;
      const pending = pendingViewportRef.current;
      if (pending) {
        // A pending resize has its dpr **overwritten**. `measure()` records
        // the device dpr, so a window change mid-drag would restore full
        // resolution for the rest of that drag — rare, but silent.
        pending.dpr = wantScale;
        appliedDprScaleRef.current = wantScale;
      } else if (appliedDprScaleRef.current !== wantScale) {
        appliedDprScaleRef.current = wantScale;
        const { width, height } = viewportRef.current;
        if (width > 0 && height > 0) {
          pendingViewportRef.current = { width, height, dpr: wantScale };
        }
      }
    }

    // The resize commit happens **immediately before drawing**. Doing it in
    // the ResizeObserver callback clears the canvas and then paints, so a
    // blank map reaches the screen (see the resize effect's `measure`
    // comment). Here it clears and redraws in the same frame.
    if (commitViewportSizeRef.current?.()) {
      viewportSettleFramesRef.current = 0;
      // If the idle gate skipped this frame, the cleared canvas would ship.
      lastActiveMsRef.current = now;
    } else if (viewportRebuildPendingRef.current) {
      viewportSettleFramesRef.current += 1;
      if (viewportSettleFramesRef.current >= VIEWPORT_SETTLE_FRAMES) {
        rebuildViewportLayersRef.current?.();
        viewportRebuildPendingRef.current = false;
        lastActiveMsRef.current = now;
      }
    }

    const tokens = readOntologyMapTokensOrNull();

    const world = worldRef.current;

    const { width, height, dpr } = viewportRef.current;

    // With no world and no build in flight (a refused first layout) nothing comes to draw; the next
    // build's swap records activity, which wakes the loop.
    if (tokens && !world && !isWorldBuilding(worldRef)) return FRAME_ASLEEP;
    if (!tokens || !world) return FRAME_NOT_READY;
    // A resize wakes the loop (`measure` in the viewport lifecycle).
    if (width <= 0 || height <= 0) return FRAME_ASLEEP;

    const dt =
      lastFrameTimeRef.current === 0
        ? 0
        : Math.min((now - lastFrameTimeRef.current) / 1000, MAX_FRAME_DELTA_SECONDS);

    lastFrameTimeRef.current = now;

    const previewProp = previewEdgePropRef.current;

    const previewSignature = previewProp
      ? `${previewProp.sourceId}>${previewProp.targetId}:${previewProp.relationType}:${previewProp.phase}`
            : "none";
        if (previewSignatureRef.current !== previewSignature) {
            const firstAppearance = previewSignatureRef.current === null || previewSignatureRef.current === "none";
            previewSignatureRef.current = previewSignature;
            if (previewProp)
                previewEdgeHeldRef.current = previewProp;
            const durationSeconds = previewProp === null
                ? MOTION.fast.duration
                : previewProp.phase === "committing"
                    ? MOTION.settle.duration
                    : MOTION.base.duration;
            previewTransitionRef.current = {
                start: now,
                duration: durationSeconds * 1000,
                fromAlpha: previewProp && !firstAppearance
                    ? Math.min(previewAlphaRef.current, 0.45)
                    : previewAlphaRef.current,
                toAlpha: previewProp ? 1 : 0,
                fromCommit: previewCommitRef.current,
                toCommit: previewProp?.phase === "committing" ? 1 : 0,
            };
        }
        const previewTransition = previewTransitionRef.current;
        if (previewTransition) {
            const progress = reducedMotionRef.current
                ? 1
                : Math.min(1, Math.max(0, (now - previewTransition.start) / previewTransition.duration));
            const eased = easeInOutCubic(progress);
            previewAlphaRef.current = previewTransition.fromAlpha +
                (previewTransition.toAlpha - previewTransition.fromAlpha) * eased;
            previewCommitRef.current = previewTransition.fromCommit +
                (previewTransition.toCommit - previewTransition.fromCommit) * eased;
            if (progress >= 1) {
                previewTransitionRef.current = null;
                if (previewTransition.toAlpha === 0)
                    previewEdgeHeldRef.current = null;
            }
        }
        // The navigation yield sits **ahead of** the idle gate: whatever the
        // activity flags say (comets, assembly ramp, a travelling signal), a screen that is
        // being left does not get drawn.
        if (now < navYieldUntilRef.current) {
            return FRAME_NOT_READY;
        }
        // --- Idle gate: re-evaluate the activity flags from the refs. Once they
        // are all off and the grace period has passed, the loop stops. Whatever
        // changes a flag outside a frame must wake it: input and every "draw once
        // more" write `lastActiveMsRef`, a render and a resize ask for one frame.
        {
            const cam = cameraRef.current;
            const target = cameraTargetRef.current;
            const previous = previousCameraSampleRef.current;
            // Watching only the camera's value movement would ignore a wheel tick
            // during an idle skip forever, because a wheel changes the target
            // alone. An unsettled spring (target ≠ value) is activity too — the
            // idle-gate contract.
            const cameraUnsettled = isCameraUnsettled({ x: cam.x.value, y: cam.y.value, scale: cam.scale.value }, target);
            const cameraMoving = previous === null ||
                cameraUnsettled ||
                Math.abs(cam.x.value - previous.x) > 0.01 ||
                Math.abs(cam.y.value - previous.y) > 0.01 ||
                Math.abs(cam.scale.value - previous.s) > 0.0001;
            previousCameraSampleRef.current = { x: cam.x.value, y: cam.y.value, s: cam.scale.value };
            // Comets and the fresh breathe sleep rather than switch off (`model/ambient/ambient-sleep.ts`).
            const ambientFactor = ambientSleepFactor(now, lastInputMsRef.current, ambientSleepDelayRef.current);
            const ambientAsleep = isAmbientAsleep(ambientFactor);
            // Does the dome still have to move — assembly/teardown ramp, orbit
            // inertia, twist spring-back, flat-drag spring, or the reset ease.
            const domeRt = domeRuntimeRef.current;
            const domeTargetOn = view3dRef.current && realmTransitionRef.current.phase === "idle";
            const domeMotion = (domeTargetOn && (domeRt === null || domeRt.rampClock < DOME_ASSEMBLE_TOTAL_MS)) ||
                (domeRt !== null &&
                    ((!domeTargetOn && domeRt.rampClock > 0) ||
                        domeRt.yawVel !== 0 ||
                        domeRt.pitchVel !== 0 ||
                        domeRt.drag !== null ||
                        domeRt.poseTween !== null ||
                        /*
                         * Every motion in flight must be named here or the idle gate freezes mid-animation: `yawSnap` keeps
                         * closing after velocity is 0, and `entryArmed` (1500 ms) outlasts the assembly clock (1120 ms).
                         */
                        domeRt.yawSnap !== null ||
                        domeRt.morph !== null ||
                        domeRt.entryArmed ||
                        domeFocusPendingRef.current !== null ||
                        Math.abs(domeRt.lag.domain) + Math.abs(domeRt.lag.capability) + Math.abs(domeRt.lag.element) > 1e-4 ||
                        domeRt.pitch !== clampDomePitch(domeRt.pitch)));
            // Growth replay — advance every node's appear value for this frame, and end
            // it when the last node has fully appeared. Nothing is left behind:
            // `appearRef` still holds every node at 1. The deliberate exits are listed
            // in the token effect's table; none of them is a pointer move.
            if (growthReplayRef.current !== null) {
                if (stepGrowthReplay(growthReplayRef.current, now, growthReplayAppearRef.current)) {
                    endGrowthReplay();
                }
                lastActiveMsRef.current = now;
            }
            // Neural paints no comets: once it alone is on screen, a focus rests after its signal.
            const neuralAlone = neuralRampRef.current >= 0.999;
            const flat = world.dial?.scene.graph !== undefined && !view3dRef.current && neuralRampRef.current <= 0.001 && (domeRt?.rampClock ?? 0) <= 0;
            const idleFlags = {
                pointerActive: pointerMachineRef.current.phase !== "idle",
                // The sim counts as warm only while a drag grab/release is charging
                // heat, or a node is pinned. There is no always-on physics toggle.
                simWarm: heatRef.current > 0 || nodeDragRef.current !== null,
                homing: homingActiveRef.current,
                selectionPulseActive: selectionPulseRef.current !== null &&
                    now - selectionPulseRef.current.startAtMs < tokens.selectPulseDurationMs,
                // Composed by a pure function in `idle-gate.ts` so ambient sleep applies to every branch, not only
                // the `depends` one.
                growthReplaying: growthReplayRef.current !== null,
                egoTailAnimating: isEgoTailAnimating({
                    reducedMotion: reducedMotionRef.current,
                    ambientAsleep,
                    hasDependsEdges: hasDependsEdgesRef.current && lastDialFrame() === null && !neuralAlone,
                    edgePulseSpeed: tokens.edgePulseSpeed,
                    focused: focusedSlugRef.current !== null,
                    hasContainsEdges: hasContainsEdgesRef.current && lastDialFrame() === null && !neuralAlone,
                }),
                // Lens brushing is an interaction in progress too: folding to idle
                // would freeze the hover ring or never draw it. Treated like canvas
                // hover.
                emphasisTarget: hoveredNodeIdRef.current !== null ||
                    panelEmphasisNodeIdRef.current !== null ||
                    hoveredClusterIdRef.current !== null ||
                    ((trailLensPropRef.current?.current ?? false) && (trailBrushPropRef.current?.current ?? null) !== null) ||
                    // Side-panel hover is an interaction in progress as well. Leaving
                    // it out lets the loop fold to idle, and hovering then does
                    // **nothing** — the value is right but nothing is drawn.
                    (panelHoverPropRef.current?.current ?? null) !== null,
                trailLensSettling: (trailLensPropRef.current?.current ?? false) !== drawnTrailLensRef.current ||
                    Math.abs(trailLensRampRef.current - ((trailLensPropRef.current?.current ?? false) ? 1 : 0)) > 0.01,
                /*
                 * The lens is open on a walk that has relations in it — so the twinkle and the
                 * light travelling each line have something to move. Same class as the depends
                 * comets: an ambient animation the ambient-sleep guard may stop, but the idle gate
                 * must not, or the constellation freezes the moment the sweep lands.
                 */
                trailMotionActive: (trailLensPropRef.current?.current ?? false) &&
                    !reducedMotionRef.current &&
                    visitedTrailRef.current.length > 1,
                // The fresh breathe is nearly always true when an agent edits the vault, so it needs the
                // ambient-sleep guard for the idle gate to close.
                // Flat draws no breathe, so an agent's write there must not keep it painting.
                breathing: !flat && !reducedMotionRef.current && !ambientAsleep && world.nodes.some((n) => n.fresh),
                cameraMoving,
                // Deselect fade: with no live focus but a retained colorFocus, the loop must stay awake until the focus ramp decays to 0; the decay and
                // the colorFocus clear happen only in the frame body, so count it as activity explicitly rather than rely on comets or the camera.
                focusFadeSettling: colorFocusRef.current !== null && focusedSlugRef.current === null && selectedEdgeRef.current === null,
                // A spotlight on/off transition whose ramp has not arrived is
                // activity, on the same contract as focusFadeSettling: the ramp steps
                // only inside the frame body.
                spotlightSettling: Math.abs(spotlightRampRef.current - (spotlightIdsRef.current !== null ? 1 : 0)) > 0.01,
                lightActive: lightActiveRef.current,
                agentMotionActive: flat && flatDialRef.current.agent?.wantsFrame === true,
                neuralSignalTravelling: neuralRampRef.current > 0 && isNeuralSignalTravelling(now, reducedMotionRef.current),
            };
            const activeBesidesLight = extendsGrace(idleFlags) ||
                previewTransitionRef.current !== null ||
                realmTransitionRef.current.phase === "entering" ||
                realmTransitionRef.current.phase === "exiting" ||
                domeMotion;
            const active = activeBesidesLight || idleFlags.lightActive || idleFlags.agentMotionActive;
            result.awake = active;
            result.lightOnly = !activeBesidesLight && !idleFlags.agentMotionActive && idleFlags.lightActive;
            result.sceneStill =
                !isSceneActive(idleFlags) &&
                    previewTransitionRef.current === null &&
                    realmTransitionRef.current.phase !== "entering" &&
                    realmTransitionRef.current.phase !== "exiting" &&
                    !domeMotion;
            if (active) {
                if (activeBesidesLight)
                    lastActiveMsRef.current = now;
                // e2e instrumentation: the names of the flags that just kept this
                // frame awake (see the `lastActiveCausesRef` doc-block). Recorded
                // only while the window is attached, so the product path pays zero.
                if (idleDebugEnabledRef.current) {
                    const causes: string[] = [];
                    for (const [k, v] of Object.entries(idleFlags))
                        if (v === true)
                            causes.push(k);
                    if (realmTransitionRef.current.phase !== "idle")
                        causes.push("realmTransition");
                    if (domeMotion)
                        causes.push("domeMotion");
                    if (previewTransitionRef.current !== null)
                        causes.push("previewEdge");
                    lastActiveCausesRef.current = { t: now, causes };
                }
            }
            else if (shouldSkipFrame(now, lastActiveMsRef.current, IDLE_GRACE_MS)) {
                return FRAME_ASLEEP;
            }
        }
        result.tokens = tokens;
        result.world = world;
        result.width = width;
        result.height = height;
        result.dpr = dpr;
        result.dt = dt;
        return result;
    };
}
