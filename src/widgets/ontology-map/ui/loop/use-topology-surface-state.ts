import {
  useRef
} from "react";
import type { DustPoint } from "../../render/starfield";

/** Own the canvas, measured viewport, and viewport-dependent drawing buffers. */
export function useTopologySurfaceState() {

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);

  const gridCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const viewportRef = useRef({ width: 0, height: 0, dpr: 1 });

  /**
   * The latest size **measured** by the ResizeObserver. Committing it (swapping
   * the canvas backing size) does not happen here — an rAF frame picks it up.
   * Why: see the resize effect below.
   */
  const pendingViewportRef = useRef<{ width: number; height: number; dpr: number; } | null>(null);

  /** Do the viewport-dependent layers need rebuilding (once, after the size settles). */
  const viewportRebuildPendingRef = useRef(false);

  /** The backing-resolution scale in force right now — changes only when an interaction starts or ends. */
  const appliedDprScaleRef = useRef<number | null>(null);

  /** Consecutive frames with no new size — compared against `VIEWPORT_SETTLE_FRAMES`. */
  const viewportSettleFramesRef = useRef(0);

  const commitViewportSizeRef = useRef<(() => boolean) | null>(null);

  const rebuildViewportLayersRef = useRef<(() => void) | null>(null);

  const dustPointsRef = useRef<DustPoint[]>([]);


  const realmStarPointsRef = useRef<DustPoint[]>([]);

  const gridPatternRef = useRef<CanvasPattern | null>(null);

  return {
    canvasRef, containerRef, gridCanvasRef, viewportRef, pendingViewportRef, viewportRebuildPendingRef,
    appliedDprScaleRef, viewportSettleFramesRef, commitViewportSizeRef, rebuildViewportLayersRef,
    dustPointsRef, realmStarPointsRef, gridPatternRef,
  };
}
