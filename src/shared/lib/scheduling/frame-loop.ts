/**
 * An animation-frame loop, for drawing that moves every frame: the map, the Hex board, a layout
 * morph. It is never a wait for React or for layout.
 */
export interface FrameLoop {
  /** Asks for the next frame; asking again before it runs asks for nothing more. The step asks again to keep going. */
  request(): void;
  /** Drops the frame asked for; a later `request` asks again. */
  cancel(): void;
  /** Ends the loop: drops the frame asked for, ignores every later `request`, and a frame already dispatched draws nothing. */
  stop(): void;
  /** A frame is asked for and has not run. */
  readonly pending: boolean;
}

/** Draws one frame; `true` asks for the next one. */
export type FrameStep = (now: number) => boolean | void;

/**
 * `step` may be a ref, so a component can create the loop once and keep its step current; the
 * frame calls whichever step the ref holds then.
 */
export function createFrameLoop(step: FrameStep | { readonly current: FrameStep }): FrameLoop {
  let handle: number | null = null;
  let stopped = false;
  const run = (now: number) => {
    handle = null;
    // A frame the browser had already dispatched when the loop stopped draws nothing.
    if (stopped) return;
    if ((typeof step === "function" ? step(now) : step.current(now)) === true) request();
  };
  const request = () => {
    if (handle === null && !stopped) handle = requestAnimationFrame(run);
  };
  const cancel = () => {
    if (handle !== null) cancelAnimationFrame(handle);
    handle = null;
  };
  return {
    request,
    cancel,
    stop: () => {
      stopped = true;
      cancel();
    },
    get pending() {
      return handle !== null;
    },
  };
}

/** Hands a callback to the next animation frame; a loop that takes its frames from outside (tests, a paused clock) takes this shape. */
export interface FrameScheduler {
  request(callback: (timeMs: number) => void): number;
  cancel(handle: number): void;
}

/** The browser's animation frames, for a loop that takes a `FrameScheduler`. */
export const animationFrames: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => cancelAnimationFrame(handle),
};

/**
 * Calls `step` once a frame with the time passed as a share of `durationMs`, from just above 0 up to
 * exactly 1, then stops; returns a stop for an earlier end. Serves a tween drawn by frames: a count
 * that rolls, a scroll that glides. A CSS transition does this for styles; this is for values.
 */
export function frameTween(durationMs: number, step: (progress: number) => void): () => void {
  const start = performance.now();
  const loop = createFrameLoop((now) => {
    const progress = durationMs > 0 ? Math.min(1, Math.max(0, (now - start) / durationMs)) : 1;
    step(progress);
    return progress < 1;
  });
  loop.request();
  return loop.stop;
}

/**
 * Runs `callback` at the next animation frame, before that frame paints; returns a cancel. Serves
 * two things only: an entry transition, whose start state must be on screen before the end state is
 * set, and work split off a long task so the first picture is not held behind it. Never a wait for
 * React, layout or focus: a commit has already placed them (`useFocusIntent`, a layout effect).
 */
export function nextFrame(callback: () => void): () => void {
  const frame = requestAnimationFrame(() => callback());
  return () => cancelAnimationFrame(frame);
}
