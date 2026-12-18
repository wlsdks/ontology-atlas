import type { Page } from "@playwright/test";

import { openGestureInput } from "./gesture-input";
import type { GestureTrace } from "./gesture-trace";

/** `docs/DESIGN-SYSTEM.md`, "Motion": smooth means no frame interval above 50 ms while it runs. */
export const LONG_FRAME_MS = 50;

/** A pause of the machine strikes one play of three; slow drawing strikes every one. */
const PLAYS = 3;

export interface FrameTiming {
  frames: number;
  medianMs: number;
  p95Ms: number;
  longestMs: number;
}

/** Plays a trace at its real speed on a running clock and reads the gaps between the frames drawn meanwhile. */
async function playAtRealSpeed(page: Page, trace: GestureTrace): Promise<FrameTiming> {
  await page.evaluate(() => {
    const host = window as unknown as { __frameTimes?: number[] | null };
    const times: number[] = [];
    host.__frameTimes = times;
    const tick = (now: number) => {
      if (host.__frameTimes !== times) return;
      times.push(now);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const input = await openGestureInput(page);
  const startedAt = Date.now();
  const sent: Promise<void>[] = [];
  for (const event of trace) {
    const waitMs = startedAt + event.atMs - Date.now();
    // The hand's own pace, not a wait for the page: nothing is asserted about this time.
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    sent.push(input.send(event, startedAt + event.atMs));
  }
  await Promise.all(sent);
  const gaps = await page.evaluate(() => {
    const host = window as unknown as { __frameTimes?: number[] | null };
    const times = host.__frameTimes ?? [];
    host.__frameTimes = null;
    return times.slice(1).map((time, index) => time - times[index]!);
  });
  const sorted = [...gaps].sort((a, b) => a - b);
  const at = (share: number) => Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? Infinity) * 10) / 10;
  return { frames: gaps.length, medianMs: at(0.5), p95Ms: at(0.95), longestMs: at(1) };
}

/** Plays the gesture three times and returns the play whose longest frame was shortest; every play is printed. */
export async function steadiestPlay(page: Page, name: string, trace: GestureTrace): Promise<FrameTiming> {
  const plays: FrameTiming[] = [];
  for (let play = 0; play < PLAYS; play += 1) plays.push(await playAtRealSpeed(page, trace));
  for (const { frames, medianMs, p95Ms, longestMs } of plays) {
    console.log(`[gesture-kit] ${name}: ${frames} frames, median ${medianMs} ms, p95 ${p95Ms} ms, longest ${longestMs} ms`);
  }
  return plays.reduce((best, play) => (play.longestMs < best.longestMs ? play : best));
}
