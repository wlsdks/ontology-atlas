import type { LimitWindow } from '@/entities/agent-usage';

const HOUR_MS = 3_600_000;

export const LENGTH_MS: Record<LimitWindow, number> = { fiveHour: 5 * HOUR_MS, weekly: 7 * 24 * HOUR_MS };

/** Figures read longer ago are drawn back and say when they were read. */
const OLD_AFTER_MS = HOUR_MS;

/** The page's clock ticks once a minute, so a reading may be a tick newer than its now. */
const TICK_MS = 60_000;

export const isOldReading = (readAt: number, nowMs: number) => nowMs - readAt > OLD_AFTER_MS;

/**
 * The share of a limit's window that is over, from 0 to 1. Null where the clock and the reading do not agree, or the reading
 * is too old to be held against the time now: a line drawn then would say something nobody knows.
 */
export function timePassed({ window, resetsAt, readAt }: { window: LimitWindow; resetsAt: number; readAt: number }, nowMs: number): number | null {
  const left = resetsAt - nowMs;
  const wasSetBack = readAt - nowMs > TICK_MS;
  if (wasSetBack || isOldReading(readAt, nowMs) || left <= 0 || left > LENGTH_MS[window]) return null;
  return 1 - left / LENGTH_MS[window];
}
