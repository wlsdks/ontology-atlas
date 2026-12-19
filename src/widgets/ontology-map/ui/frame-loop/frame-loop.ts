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
