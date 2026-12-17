import {
  useRef
} from "react";
import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { DomeModelBuild } from "../../model/dome-view/model-build";
import type { DomeRuntime } from "../../model/dome-view/runtime";
interface Dependencies {
    view3d: boolean;
}


export function useTopologyDomeState({
  view3d, }: Dependencies) {
    /** 3D view target — mirrored because draw reads it per frame and hit-testing reads it per event. */
    const view3dRef = useRef<boolean>(view3d);

  /** Flat camera move waits for its coordinates, so the sky never shrinks around scattered stars. */
  const pendingFlatCameraRef = useRef<{
    target: CameraTarget;
    overviewScale: number;
    gestureRevision: number;
    userDriven: boolean;
  } | null>(null);

  const neuralRampRef = useRef<number>(0);

  /**
   * Dome runtime (`model/dome-view/runtime.ts#DomeRuntime`) — one box holding the
   * model, pose (yaw/pitch), inertia, assembly clock, and this frame's
   * projection map. The loop updates it each frame; the pointer handlers
   * (orbit, flat drag, hit-testing) and the instrumentation read the same box.
   */
  const domeRuntimeRef = useRef<DomeRuntime | null>(null);

  /** Which world the dome model was computed from — a different world forces a relayout. */
  const domeWorldSourceRef = useRef<unknown>(null);

  /**
   * The in-progress, time-sliced dome model build: each frame with 3D on advances `DOME_BUILD_SLICE_MS`, it waits while 3D is off.
   * `world` is recorded with it: a change mid-slice makes the build stale input and it restarts.
   */
  const domeModelBuildRef = useRef<{
    world: unknown;
    build: DomeModelBuild;
    settlesOnScreen: boolean;
  } | null>(null);

  /**
   * Pending 3D reframe on selection: written by the focus effect, consumed by the loop's dome step. At effect time the world may still be
   * rebuilding (a selection also expands ancestor clusters), so computing it there fails silently; the loop holds the live world.
   */
  const domeFocusPendingRef = useRef<{ slug: string | null; } | null>(null);

  /** One-shot after 3D turns on: cinematically fit the camera to the dome bbox. Turning it off leaves the camera alone. */
  const domeFitPendingRef = useRef(false);

  /**
   * Duration for the next dome fit tween (ms), set together with
   * `domeFitPendingRef`: the assembly length on entry, the morph length on a
   * refit. Undefined falls back to the 2D transition rule.
   */
  const domeFitDurationRef = useRef<number | undefined>(undefined);

  /**
   * Debt to refit the 2D overview after 3D turns off — written by the `view3d`
   * effect, paid by the loop's dome step **once teardown has finished**.
   * Fitting while the ramp is still running would frame mid-morph coordinates.
   */
  const flatFitPendingRef = useRef(false);

  return {
    view3dRef,
        pendingFlatCameraRef, neuralRampRef, domeRuntimeRef, domeWorldSourceRef, domeModelBuildRef,
    domeFocusPendingRef, domeFitPendingRef, domeFitDurationRef, flatFitPendingRef,
  };
}
