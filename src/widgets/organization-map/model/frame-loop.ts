import { MAX_FRAME_DELTA_SECONDS } from '@/shared/lib/map-canvas/camera/spring';

/**
 * A frame loop that sleeps: a frame is requested only after `wake` or while the last frame said
 * something still moves, so a map at rest, idle or covered, requests nothing.
 */

export interface FrameScheduler {
  request(callback: (timeMs: number) => void): number;
  cancel(handle: number): void;
}

export interface FrameLoop {
  wake(): void;
  isAsleep(): boolean;
  stop(): void;
}

const FIRST_FRAME_SECONDS = 1 / 60;

/** `frame(dtSeconds)` paints and answers whether another frame is needed. */
export function createFrameLoop(frame: (dtSeconds: number) => boolean, scheduler: FrameScheduler): FrameLoop {
  let handle: number | null = null;
  let lastMs: number | null = null;
  let stopped = false;
  const tick = (timeMs: number) => {
    handle = null;
    if (stopped) return;
    const dt = lastMs === null ? FIRST_FRAME_SECONDS : Math.min(MAX_FRAME_DELTA_SECONDS, Math.max(0, (timeMs - lastMs) / 1000));
    lastMs = timeMs;
    if (frame(dt)) handle = scheduler.request(tick);
    else lastMs = null;
  };
  return {
    wake() {
      if (stopped || handle !== null) return;
      handle = scheduler.request(tick);
    },
    isAsleep: () => handle === null,
    stop() {
      stopped = true;
      if (handle !== null) scheduler.cancel(handle);
      handle = null;
    },
  };
}
