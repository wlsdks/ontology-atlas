/** Bars across the last hour. */
export const BARS = 30;
const BAR_MS = (60 * 60_000) / BARS;
/** This many steps in one bar, or more, fill it: the same height means the same work in every row. */
const FULL_BAR = 24;

/** From when to when a row was there to do anything; outside it no bar stands. */
export interface BarsSpan {
  fromMs: number | null;
  toMs: number | null;
}

/** How high each bar of the last hour stands, from 0 to 1, the newest last; `null` where the row was not there. Bars keep to the clock, so none shifts between two looks. O(steps). */
export function hourBarsOf(steps: readonly { atMs: number; count: number }[], nowMs: number, { fromMs, toMs }: BarsSpan): (number | null)[] {
  const newest = Math.floor(nowMs / BAR_MS);
  const placeOf = (atMs: number) => BARS - 1 - (newest - Math.floor(atMs / BAR_MS));
  const counts = new Array<number>(BARS).fill(0);
  for (const { atMs, count } of steps) {
    const place = placeOf(atMs);
    if (place >= 0 && place < BARS) counts[place]! += count;
  }
  const seen = steps.map(({ atMs }) => atMs);
  const first = Math.min(fromMs ?? Infinity, ...seen);
  const last = toMs ?? Math.max(-Infinity, ...seen);
  return counts.map((count, place) => (place < placeOf(first) || place > placeOf(last) ? null : Math.min(1, Math.sqrt(count / FULL_BAR))));
}
