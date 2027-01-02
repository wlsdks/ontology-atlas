import type { WorkedSpan } from '@/shared/contract/task-asks';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const STEPS_MS = [5 * MINUTE_MS, 10 * MINUTE_MS, 15 * MINUTE_MS, 30 * MINUTE_MS, HOUR_MS, 2 * HOUR_MS, 3 * HOUR_MS, 6 * HOUR_MS, 12 * HOUR_MS, 24 * HOUR_MS, 7 * 24 * HOUR_MS];

/** One bar is four wide and has six beside it. */
export const BAR_PITCH_PX = 10;
export const BARS = 42;
export const AXIS_PX = BARS * BAR_PITCH_PX;

/** Of the words at a time: what is left of them, and what follows. */
const AFTER_CLOSING_PX = 80;
const BEFORE_OPENING_PX = 56;
const APART_PX = 100;

export interface Span {
  fromMs: number;
  toMs: number;
}

export interface Tick {
  atMs: number;
  px: number;
}

/** The round times between both ends, in the zone that is `offsetMs` ahead, as many as have room for their words. */
export function ticksOf({ fromMs, toMs }: Span, offsetMs: number): Tick[] {
  const pxOf = (ms: number) => (ms / (toMs - fromMs)) * AXIS_PX;
  const step = STEPS_MS.find((ms) => pxOf(ms) >= APART_PX);
  if (step === undefined) return [];
  const ticks: Tick[] = [];
  for (let atMs = Math.ceil((fromMs + offsetMs) / step) * step - offsetMs; atMs < toMs; atMs += step) {
    const px = pxOf(atMs - fromMs);
    if (px >= AFTER_CLOSING_PX && px <= AXIS_PX - BEFORE_OPENING_PX) ticks.push({ atMs, px });
  }
  return ticks;
}

/** How much of each slot of the axis something was drawn in, 0 to 1, up to the last one with anything. */
export function barsOf(worked: readonly WorkedSpan[], { fromMs, toMs }: Span): number[] {
  const slotMs = (toMs - fromMs) / BARS;
  const filled = Array.from({ length: BARS }, () => 0);
  for (const { beganAt, endedAt } of worked) {
    const from = Math.max(fromMs, Date.parse(beganAt));
    const to = Math.min(toMs, Date.parse(endedAt));
    if (!(to >= from)) continue;
    const last = Math.min(BARS - 1, Math.floor((to - fromMs) / slotMs));
    for (let slot = Math.min(BARS - 1, Math.floor((from - fromMs) / slotMs)); slot <= last; slot += 1) {
      const start = fromMs + slot * slotMs;
      const share = (Math.min(to, start + slotMs) - Math.max(from, start)) / slotMs;
      filled[slot] = Math.min(1, filled[slot]! + Math.max(share, Number.EPSILON));
    }
  }
  return filled.slice(0, filled.findLastIndex((share) => share > 0) + 1);
}
