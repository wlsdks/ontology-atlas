import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import { clearDialFrame, lastDialFrame } from "../../dial/frame/frame";
import type { CameraAxes } from "@/shared/lib/map-canvas/camera/camera";
import { createLightFrameStage } from "../../light/light-frame-stage";
import { createNeuralGlStage } from "../../neural-gl/neural-gl-stage";
import { ambientSleepFactor } from "../../model/ambient/ambient-sleep";
import { shouldSkipFrame } from "../../model/ambient/idle-gate";
import { projectDomeEdgeControl } from '../../model/dome-view/dome-edge';
import { neuralTractsFor } from "../frame-draw/neural/paint-neural";
import { readOntologyMapTokensOrNull } from "../../tokens/topology-read-tokens";
import { createStillFrame } from "../frame-cache/still-frame";
import { createCameraFrameStage } from "./topology-camera-frame-stage";
import { createClusterFrameStage } from "./topology-cluster-frame-stage";
import { createDomeFrameStage } from "./topology-dome-frame-stage";
import { createFrameGate, FRAME_ASLEEP, FRAME_NOT_READY, IDLE_GRACE_MS } from "./topology-frame-gate";
import { advanceTopologyComets } from "./topology-physics-step";
import { createPresentationFrameStage } from "./topology-presentation-frame-stage";
import { createRealmFrameStage } from "./topology-realm-frame-stage";
import { createRevealFrameStage } from "./topology-reveal-frame-stage";
import { type WorldEdge } from "../world/topology-world";
import { createWorldMotionFrameStage } from "./topology-world-motion-frame-stage";
import { createFrameLoop } from "@/shared/lib/scheduling/frame-loop";

interface Configuration {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  projection: Pick<Parameters<typeof createPresentationFrameStage>[0], "domeRuntimeRef" | "reducedMotionRef" | "neuralRampRef"> & { cameraRef: RefObject<CameraAxes>; };
  recovery: Pick<Parameters<typeof createFrameGate>[0], "lastActiveMsRef" | "viewportRebuildPendingRef"> & {
    wakeFrameLoopRef: RefObject<() => void>;
    /** A selection waiting for the map to be framable; each frame asks it again. */
    pendingFocusRef: RefObject<(() => boolean) | null>;
  };
  domeFrameStage: Parameters<typeof createDomeFrameStage>[0];
  worldMotionFrameStage: Parameters<typeof createWorldMotionFrameStage>[0];
  cameraFrameStage: Parameters<typeof createCameraFrameStage>[0];
  clusterFrameStage: Parameters<typeof createClusterFrameStage>[0];
  realmFrameStage: Parameters<typeof createRealmFrameStage>[0];
  revealFrameStage: Parameters<typeof createRevealFrameStage>[0];
  frameGate: Omit<Parameters<typeof createFrameGate>[0], "lightActiveRef">;
  presentationFrameStage: Omit<Parameters<typeof createPresentationFrameStage>[0], "ctx" | "domeEdgeControlForFrame" | "nodeLayerRef" | "neuralSurface">;
}

const frameRequests = new Set<() => void>();

/**
 * What is left of a motion this long after the last activity is a fade's faint end, so until the
 * grace runs out the map draws thirty times a second, not at the display's 120.
 */
const EBB_AFTER_MS = 400;
const EBB_FRAME_MS = 32;

type Frame = Exclude<ReturnType<ReturnType<typeof createFrameGate>>, typeof FRAME_ASLEEP | typeof FRAME_NOT_READY>;

export function requestOntologyMapFrame(): void {
  for (const requestFrame of frameRequests) requestFrame();
}

export function useTopologyFrameLoop(configuration: Configuration) {
  const getConfiguration = useEffectEvent(() => configuration);
  const { beginCameraTween, cameraTokens, domeFitTarget } = configuration.domeFrameStage;
  const { endGrowthReplay } = configuration.frameGate;
  const renderedRef = useRef(true);
  useEffect(() => clearDialFrame, []);
  useEffect(() => {
    renderedRef.current = true;
    getConfiguration().recovery.wakeFrameLoopRef.current();
  });
  useEffect(() => {
    const configuration = getConfiguration();
    const { canvasRef, projection, recovery } = configuration;
    const { domeRuntimeRef, cameraRef, reducedMotionRef, neuralRampRef } = projection;
    const { lastActiveMsRef, viewportRebuildPendingRef, wakeFrameLoopRef, pendingFocusRef } = recovery;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { worldRef } = configuration.frameGate;
    const domeEdgeControlForFrame = (edge: WorldEdge) => {
      const dome = domeRuntimeRef.current;
      const world = worldRef.current;
      const tracts = dome !== null && world !== null ? neuralTractsFor(world, dome.frame, dome.frameEpoch) : null;
      return dome === null ? null : projectDomeEdgeControl(edge, dome.frame, cameraRef.current.scale.value, reducedMotionRef.current ? undefined : neuralRampRef.current, tracts);
    };
    const runDomeFrameStage = createDomeFrameStage(configuration.domeFrameStage);
    const runWorldMotionFrameStage = createWorldMotionFrameStage(configuration.worldMotionFrameStage);
    const runCameraFrameStage = createCameraFrameStage(configuration.cameraFrameStage);
    const runClusterFrameStage = createClusterFrameStage(configuration.clusterFrameStage);
    const runRealmFrameStage = createRealmFrameStage(configuration.realmFrameStage);
    const runRevealFrameStage = createRevealFrameStage(configuration.revealFrameStage);
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;
    // An opaque canvas shows black from its context and every resize until painted, and no frame is
    // drawn before the first layout answers; until then it shows the ground the map is laid on.
    const paintGroundWithoutWorld = () => {
      const ground = worldRef.current === null ? readOntologyMapTokensOrNull()?.canvasBgNear : undefined;
      if (ground === undefined) return;
      ctx.fillStyle = ground;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };
    paintGroundWithoutWorld();

    const loop = createFrameLoop((now) => frame(now));
    const requestFrame = loop.request;

    const lightActiveRef = { current: false };
    const runFrameGate = createFrameGate({ ...configuration.frameGate, lightActiveRef });

    const nodeLayerRef: { current: ((ctx: CanvasRenderingContext2D) => CanvasRenderingContext2D) | null;
        } = { current: null };
    const wakeOnce = () => {
      lastActiveMsRef.current = performance.now();
      requestFrame();
    };
    const neuralContextRef = { current: false };
    const neural = createNeuralGlStage({ canvasRef, requestFrame: wakeOnce, claimContext: () => light.standDown(), contextHeldRef: neuralContextRef });
    const runPresentationFrameStage = createPresentationFrameStage({ ...configuration.presentationFrameStage, ctx, domeEdgeControlForFrame, nodeLayerRef, neuralSurface: neural.surface });
    const light = createLightFrameStage({ canvasRef, refs: configuration.presentationFrameStage, lightActiveRef, requestFrame, contextHeldElsewhereRef: neuralContextRef });

    const { view3dRef, trailLensPropRef, lastInputMsRef, ambientSleepDelayRef } = configuration.frameGate;
    const { animatedBgRef } = configuration.presentationFrameStage;
    const flatAndPlain = () =>
      !view3dRef.current
            &&
      neuralRampRef.current <= 0.001 &&
      (domeRuntimeRef.current?.rampClock ?? 0) <= 0 &&
      animatedBgRef.current === null &&
      !(trailLensPropRef.current?.current ?? false);
    const still = createStillFrame(canvas, ctx);
    let gateActiveMs = Number.NaN;
    let gatedAt = Number.NEGATIVE_INFINITY;
    let wasAwake = true;
    let quietSince = Number.NEGATIVE_INFINITY;
    let stillFocusId: string | null = null;
    let lastDrawnAt = Number.NaN;

    const drawFull = (now: number, { tokens, world, width, height, dpr, dt }: Frame): boolean => {
      if (!runDomeFrameStage(now, dt, tokens, world, width, height)) return false;
      runWorldMotionFrameStage(now, dt, tokens, world, width, height);
      const {
        focusedNodeId,
        trailLensActive,
        hoveredNodeId,
        panelEmphasisNodeId,
        camera,
        farT,
        zoomRatio,
      } = runCameraFrameStage(now, dt, tokens, world, width, height, lastDrawnAt);
      const clusterFrame = runClusterFrameStage(now, tokens, world);
      const effectiveExpanded = clusterFrame.effectiveExpanded;
      let frameClusteredIds = clusterFrame.frameClusteredIds;
      let frameChips = clusterFrame.frameChips;
      const batchAppearVisible = clusterFrame.batchAppearVisible;
      const realmFrame = runRealmFrameStage(
        now,
        dt,
        tokens,
        world,
        camera,
        width,
        height,
        effectiveExpanded,
        frameClusteredIds,
        frameChips);
      frameClusteredIds = realmFrame.frameClusteredIds;
      frameChips = realmFrame.frameChips;
      const {
        realmWarding,
        realmTierKinds,
        realmDustParallax,
        realmDepthById,
        realmDepthParallax,
        realmOutsideReturnAlphaById,
      } = realmFrame;
      runRevealFrameStage(
        now,
        dt,
        tokens,
        world,
        effectiveExpanded,
        frameClusteredIds,
        frameChips,
        batchAppearVisible);
      light.prepare(now, tokens, world, camera, width, height, focusedNodeId, trailLensActive, frameClusteredIds);
      neural.beginFrame(dpr);
      runPresentationFrameStage(frameChips, frameClusteredIds, realmTierKinds, now, dt, tokens, trailLensActive, camera, width, height, dpr, world, farT, zoomRatio, focusedNodeId, hoveredNodeId, panelEmphasisNodeId, realmWarding, realmDepthById, realmDepthParallax, realmDustParallax, realmOutsideReturnAlphaById, clusterFrame.captionFoldedIds, realmFrame.realmDial);
      neural.endFrame();
      if (lastDialFrame()?.branchMembersAnimating) lastActiveMsRef.current = now;
      light.afterPaint();
      stillFocusId = focusedNodeId;
      return true;
    };

    const frame = (now: number) => {
      // A selection waiting for the map lands first, so this frame's stages move toward it.
      pendingFocusRef.current?.();
      drawFrame(now);
    };
    const drawFrame = (now: number) => {
      const bumped = lastActiveMsRef.current !== gateActiveMs;
      const isEbbing = !bumped && !wasAwake && !renderedRef.current && now - gateActiveMs > EBB_AFTER_MS;
      if (isEbbing && now - gatedAt < EBB_FRAME_MS) {
        requestFrame();
        return;
      }
      const frameState = runFrameGate(now);
      gateActiveMs = lastActiveMsRef.current;
      gatedAt = now;
      wasAwake = typeof frameState === "string" || frameState.awake;
      // The gate commits a resize first, which restarts the bitmap black.
      paintGroundWithoutWorld();
      if (frameState === FRAME_ASLEEP) {
        still.release();
        return;
      }
      if (frameState === FRAME_NOT_READY) {
        requestFrame();
        return;
      }
      const { tokens, world, dpr, dt, awake, sceneStill } = frameState;
      if (bumped || renderedRef.current || !sceneStill || !flatAndPlain()) {
        renderedRef.current = false;
        quietSince = now;
        still.invalidate();
      }
      const settled = now - quietSince >= IDLE_GRACE_MS;
      if (settled && still.ready(world, tokens, dpr, reducedMotionRef.current)) {
        advanceTopologyComets(world, still.comets, dt, reducedMotionRef.current, stillFocusId, tokens, ambientSleepFactor(now, lastInputMsRef.current, ambientSleepDelayRef.current));
        still.paint();
        requestFrame();
        return;
      }
      const building = settled && awake && still.begin(world, tokens, dpr, reducedMotionRef.current);
      if (building) nodeLayerRef.current = still.nodeLayer;
      let drawn = false;
      try {
        drawn = drawFull(now, frameState);
      } finally {
        if (still.building) {
          nodeLayerRef.current = null;
          still.end();
        }
      }
      if (!drawn) {
        requestFrame();
        return;
      }
      lastDrawnAt = performance.now();
      light.render();
      if (building && still.comets.length === 0 && lastActiveMsRef.current === gateActiveMs) {
        still.release();
        // A stage drawn this frame may have asked for another; a still map asks for none.
        loop.cancel();
        return;
      }
      if (frameState.lightOnly && !lightActiveRef.current && shouldSkipFrame(now, lastActiveMsRef.current, IDLE_GRACE_MS)) {
        still.release();
        return;
      }
      requestFrame();
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
    };
    const onContextRestored = () => {
      viewportRebuildPendingRef.current = true;
      lastActiveMsRef.current = performance.now();
    };
    canvas.addEventListener("contextlost", onContextLost);
    canvas.addEventListener("contextrestored", onContextRestored);

    wakeFrameLoopRef.current = requestFrame;
    frameRequests.add(requestFrame);
    requestFrame();
    return () => {
      loop.stop();
      frameRequests.delete(requestFrame);
      if (wakeFrameLoopRef.current === requestFrame) wakeFrameLoopRef.current = () => {};
      canvas.removeEventListener("contextlost", onContextLost);
      canvas.removeEventListener("contextrestored", onContextRestored);
      still.release();
      neural.dispose();
      light.dispose();
    };

  }, [beginCameraTween, cameraTokens, domeFitTarget, endGrowthReplay]);
}
