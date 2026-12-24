import { pollAgain, type CancelDelay } from "@/shared/lib/scheduling/delays";

import type { Tween } from "./tween";

const SLOW_FRAME_MS = 33;
/** What a slow machine gives up, one step at a time. */
export const DROP = { widening: 1, burstFades: 2, wave: 3, glide: 4 } as const;

/**
 * What keeps the map painting for marks of its own: a frame only while one of their clocks runs, a
 * timer for the next one that will, and how much of the motion a slow machine has given up.
 */
export class FrameClock {
  dropped = 0;
  private slowFrames = 0;
  private drawnAt = Number.NaN;
  private asked = false;
  private moving = false;
  private wakeAt = Number.POSITIVE_INFINITY;
  private timer: CancelDelay | null = null;

  private readonly requestFrame: () => void;

  constructor(requestFrame: () => void) {
    this.requestFrame = requestFrame;
  }

  /** Whether the map must be painted: something was told, or a clock runs. */
  get wantsFrame(): boolean {
    return this.asked || this.moving;
  }

  ask(): void {
    this.asked = true;
    this.requestFrame();
  }

  /** Nothing of these marks was drawn, so nothing keeps the map awake for them. */
  sleep(): void {
    this.asked = false;
    this.moving = false;
  }

  stop(): void {
    this.timer?.();
    this.timer = null;
  }

  forgetPace(): void {
    this.dropped = 0;
    this.slowFrames = 0;
  }

  /** Call as a frame starts, before any clock is noted. */
  begin(now: number): void {
    // Two frames in a row this late, and the machine cannot keep up with all of it.
    const late = this.moving && now - this.drawnAt > SLOW_FRAME_MS;
    this.slowFrames = late ? this.slowFrames + 1 : 0;
    if (this.slowFrames >= 2) {
      this.dropped = Math.min(DROP.glide, this.dropped + 1);
      this.slowFrames = 0;
    }
    this.drawnAt = now;
    this.sleep();
    this.wakeAt = Number.POSITIVE_INFINITY;
  }

  /** Call once every clock is noted: with none running, a timer asks for the next one's frame. */
  end(now: number): void {
    this.stop();
    if (this.moving || this.wakeAt === Number.POSITIVE_INFINITY) return;
    this.timer = pollAgain(() => {
      this.timer = null;
      this.ask();
    }, this.wakeAt - now);
  }

  keepMoving(): void {
    this.moving = true;
  }

  wake(at: number): void {
    this.wakeAt = Math.min(this.wakeAt, at);
  }

  /** Notes a clock that starts at `at` and runs `ms`, so the loop stays awake for it and no longer. */
  run(now: number, at: number, ms: number): void {
    if (ms <= 0 ? now >= at : now >= at + ms) return;
    if (now < at) this.wake(at);
    else this.moving = true;
  }

  runTween(now: number, tween: Tween): void {
    if (now < tween.at && tween.before) this.run(now, tween.before.at, tween.before.ms);
    this.run(now, tween.at, tween.from === tween.to ? 0 : tween.ms);
  }
}
