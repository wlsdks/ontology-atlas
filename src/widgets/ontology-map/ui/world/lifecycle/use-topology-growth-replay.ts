import {
  useCallback,
  useEffect,
  type RefObject
} from "react";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { growthReplayWaits, dropGrowthReplayRequest, subscribeGrowthReplayRequest } from "@/shared/lib/map-canvas/growth-replay-request";
import { createFrameLoop } from "@/shared/lib/scheduling/frame-loop";
import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { lastDialFrame } from "../../../dial/frame/frame";
import type { DomeRuntime } from "../../../model/dome-view/runtime";
import { createGrowthReplay, type GrowthReplay } from "../../../model/ambient/growth-replay";
import { computeZoomRatio, nodeTierAlpha, type TierRevealConfig } from "../../../model/visibility/tier-visibility";
import { readOntologyMapTokensOrNull } from "../../../tokens/topology-read-tokens";
import { type TopologyWorld } from "../topology-world";

interface Dependencies {
  dataSourceKey: string | null;
  growthReplayToken: number;
  growthReplayTokenSeenRef: RefObject<number>;
  growthReplayRef: RefObject<GrowthReplay | null>;
  endGrowthReplay: () => void;
  worldRef: RefObject<TopologyWorld | null>;
  reducedMotionRef: RefObject<boolean>;
  runOverviewFit: () => void;
  cameraTargetRef: RefObject<CameraTarget>;
  overviewScaleRef: RefObject<number>;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  clusteredIdsRef: RefObject<ReadonlySet<string>>;
  tierRevealRef: RefObject<TierRevealConfig>;
  growthReplayAppearRef: RefObject<Map<string, number>>;
  appearRef: RefObject<Map<string, number>>;
  lastActiveMsRef: RefObject<number>;
  onGrowthReplayingChangeRef: RefObject<((running: boolean) => void) | undefined>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
}

/** Start and cancel growth replays from controls, keyboard, and pointer input. */
export function useTopologyGrowthReplay({
  dataSourceKey,
  growthReplayToken,
  growthReplayTokenSeenRef,
  growthReplayRef,
  endGrowthReplay,
  worldRef,
  reducedMotionRef,
  runOverviewFit,
  cameraTargetRef,
  overviewScaleRef,
  domeRuntimeRef,
  clusteredIdsRef,
  tierRevealRef,
  growthReplayAppearRef,
  appearRef,
  lastActiveMsRef,
  onGrowthReplayingChangeRef,
  canvasRef,
}: Dependencies) {

  const start = useCallback(() => {
    const running = growthReplayRef.current;
    const world = worldRef.current;
    if (!world || reducedMotionRef.current) return;
    const tokens = readOntologyMapTokensOrNull();
    if (!tokens) return;
    // Fit first so the whole ontology is on screen while it grows; the fit tween
    // and the first nodes start on the same frame.
    runOverviewFit();
    const now = performance.now();
    /*
     * Schedule only what the screen shows. The Flat map decides that itself, so its last frame is
     * the list. Elsewhere the density gate hides elements at overview altitude: tier alpha is read
     * at the fit target scale, where the camera is heading; 3D draws every tier.
     */
    const zoomRatio = computeZoomRatio(cameraTargetRef.current.tscale, overviewScaleRef.current * tokens.overviewEntryRatio);
    const dome = domeRuntimeRef.current;
    const domeOn = dome !== null && dome.active;
    const clustered = clusteredIdsRef.current;
    const flatDrawn = world.dial && !domeOn ? lastDialFrame()?.alphas ?? null : null;
    const shown = world.nodes.filter(
      (n) => !clustered.has(n.id) && (flatDrawn !== null
        ? (flatDrawn.get(n.id) ?? 0) > 0
        : domeOn || nodeTierAlpha(n.kind, n.isHub, zoomRatio, tierRevealRef.current) > 0.05),
    );
    growthReplayRef.current = createGrowthReplay(
      shown.map((n) => ({ id: n.id, kind: n.kind, parentId: n.parentId })),
      now,
      running !== null ? growthReplayAppearRef.current : appearRef.current,
    );
    growthReplayAppearRef.current = new Map();
    lastActiveMsRef.current = now;
    onGrowthReplayingChangeRef.current?.(true);
  }, [appearRef, cameraTargetRef, clusteredIdsRef, domeRuntimeRef, growthReplayAppearRef, growthReplayRef, lastActiveMsRef, onGrowthReplayingChangeRef, overviewScaleRef, reducedMotionRef, runOverviewFit, tierRevealRef, worldRef]);

  /**
   * The replay is a toggle, not a hold. Deliberate exits, all through `endGrowthReplay`: a second
   * press of the control, `Escape`, any press on the canvas. Pointer move, hover and wheel keep it
   * running. A stopped replay is still rising back; a press then starts a new one from there.
   */
  useEffect(() => {
    if (growthReplayToken === growthReplayTokenSeenRef.current) return;
    growthReplayTokenSeenRef.current = growthReplayToken;
    // A press while one runs is the second press: stop, and start nothing.
    const running = growthReplayRef.current;
    if (running !== null && !running.settling) {
      endGrowthReplay();
      return;
    }
    start();
  }, [endGrowthReplay, growthReplayRef, growthReplayToken, growthReplayTokenSeenRef, start]);

  /*
   * Settings asks from any screen or view, so the request can come before this map has a world or its
   * first Flat frame: it starts on the first frame drawn here, and one already playing goes on.
   */
  useEffect(() => {
    const before = lastDialFrame();
    const loop = createFrameLoop(() => {
      if (!growthReplayWaits(dataSourceKey)) return false;
      if (worldRef.current === null || lastDialFrame() === before) return true;
      dropGrowthReplayRequest();
      const running = growthReplayRef.current;
      if (running === null || running.settling) start();
      return false;
    });
    const unsubscribe = subscribeGrowthReplayRequest(loop.request);
    loop.request();
    return () => {
      unsubscribe();
      loop.stop();
    };
  }, [dataSourceKey, growthReplayRef, start, worldRef]);

  // Escape is the one exit that needs no pointer. The replay lives in a ref, so this stands from mount,
  // behind whatever opens later, and leaves the key alone while nothing plays.
  useEscapeLayer({
    open: true,
    onEscape: () => {
      if (growthReplayRef.current === null || growthReplayRef.current.settling) return false;
      endGrowthReplay();
      return true;
    },
  });

  /**
   * A press on the canvas ends it. One listener, because `onPaneClick` fires only with a selection to
   * clear. `pointerdown`, not `click`, so it stops when the map is touched; a press opens every drag.
   */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onDown = () => endGrowthReplay();
    canvas.addEventListener("pointerdown", onDown);
    return () => canvas.removeEventListener("pointerdown", onDown);
  }, [canvasRef, endGrowthReplay]);

}
