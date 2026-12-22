import { MOTION } from '@/shared/motion';

import type { Mark } from './field-marks';

/** A file touched less than this long ago glows. */
export const GLOW_MS = 60_000;
const RISE_MS = MOTION.settle.duration * 1000;
const SETTLE_MS = MOTION.choreography.duration * 1000;
const FADE_MS = MOTION.expressive.duration * 1000;
const PEAK = 1.5;

/** When each glowing dot lit up on this page; `null` for one that already glowed when it was first read. */
export type Risen = ReadonlyMap<number, number | null>;

const glows = (mark: Mark, nowMs: number) => mark.parts[0]!.atMs !== null && nowMs - mark.parts[0]!.atMs < GLOW_MS;

/** `before` with the dots that light up now; one that glows already holds its glow and does not pulse. */
export function risenWith(before: Risen | null, marks: readonly Mark[], nowMs: number): Risen {
  return new Map(marks.filter(mark => glows(mark, nowMs)).map(mark => [mark.dot, before === null ? null : before.has(mark.dot) ? before.get(mark.dot)! : nowMs]));
}

/** How strong a glow stands: up to 1.5 as it arrives, 1 for its minute, then out. Still marks only when `still`. */
export function glowAt(actMs: number | null, risenAtMs: number | null, nowMs: number, still: boolean): number {
  if (actMs === null) return 0;
  const over = nowMs - actMs - GLOW_MS;
  if (over >= (still ? 0 : FADE_MS)) return 0;
  const out = over <= 0 ? 1 : 1 - over / FADE_MS;
  if (still || risenAtMs === null) return out;
  const risen = Math.max(0, nowMs - risenAtMs);
  if (risen < RISE_MS) return Math.min(out, (PEAK * risen) / RISE_MS);
  if (risen < RISE_MS + SETTLE_MS) return Math.min(out < 1 ? out : PEAK, PEAK - ((PEAK - 1) * (risen - RISE_MS)) / SETTLE_MS);
  return out;
}

/**
 * When the glows next look different: `nowMs` while one rises or goes out, else the end of the first
 * minute to pass, else `null`. Nothing is drawn in between.
 */
export function nextGlowAtMs(marks: readonly Mark[], risen: Risen, nowMs: number, still: boolean): number | null {
  let next: number | null = null;
  for (const mark of marks) {
    const { atMs } = mark.parts[0]!;
    if (atMs === null) continue;
    const endsAtMs = atMs + GLOW_MS;
    const risenAtMs = risen.get(mark.dot) ?? null;
    const isRising = risenAtMs !== null && nowMs < risenAtMs + RISE_MS + SETTLE_MS && nowMs < endsAtMs;
    const isFading = nowMs >= endsAtMs && nowMs < endsAtMs + FADE_MS;
    if (!still && (isRising || isFading)) return nowMs;
    if (nowMs < endsAtMs) next = Math.min(next ?? Infinity, endsAtMs);
  }
  return next;
}
