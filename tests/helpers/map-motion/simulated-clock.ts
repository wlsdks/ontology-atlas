import { vi } from "vitest";

/** One 60 Hz frame. */
export const FRAME_MS = 1000 / 60;

type Timer = { id: number; at: number; every: number | null; run: () => void };

/**
 * The page's clock, stepped by hand: `performance.now`, animation frames and timers move only when
 * `drawFrame` is called, so every run draws the same frames and a second of motion costs what its
 * frames cost to compute. `vi.unstubAllGlobals` and `vi.restoreAllMocks` give the real clock back.
 */
export function stopClock(startMs = 10_000) {
  let now = startMs;
  let next = 1;
  let frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, Timer>();
  const afterFrame = new Set<() => void>();
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
    frames.set(next, run);
    return next++;
  });
  let running: Map<number, FrameRequestCallback> | null = null;
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.delete(id);
    // One due in the frame that runs now is cancelled too.
    running?.delete(id);
  });
  const addTimer = (every: boolean) => (run: () => void, ms = 0) => {
    timers.set(next, { id: next, at: now + ms, every: every ? Math.max(1, ms) : null, run });
    return next++;
  };
  const clearTimer = (id: number) => void timers.delete(id);
  vi.stubGlobal("setTimeout", addTimer(false));
  vi.stubGlobal("setInterval", addTimer(true));
  vi.stubGlobal("clearTimeout", clearTimer);
  vi.stubGlobal("clearInterval", clearTimer);

  /** The time passes `ms`: the timers due by then run. */
  const pass = (ms: number): void => {
    now += ms;
    for (const timer of [...timers.values()].sort((a, b) => a.at - b.at)) {
      if (timer.at > now || !timers.has(timer.id)) continue;
      if (timer.every === null) timers.delete(timer.id);
      else timer.at = now + timer.every;
      timer.run();
    }
  };

  return {
    now: () => now,
    pass,
    /** Runs `callback` after each frame's callbacks, where a browser lays out and reports sizes. */
    afterEachFrame: (callback: () => void) => void afterFrame.add(callback),
    /** The time passes one frame: due timers run, then the frame's callbacks, as a page runs them. */
    drawFrame(ms = FRAME_MS): void {
      pass(ms);
      const due = (running = frames);
      frames = new Map();
      for (const [id, run] of due) {
        if (!due.has(id)) continue;
        run(now);
      }
      running = null;
      for (const callback of afterFrame) callback();
    },
  };
}
