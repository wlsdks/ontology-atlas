/** A rate from fewer seconds than this swings with each chunk; none is shown before it. */
const MIN_SPAN_MS = 3000;
/** The newest stretch the rate is measured over, so a slower start stops counting. */
const WINDOW_MS = 10_000;
/** No new byte for this long is a stall: the last speed no longer says anything. */
export const STALL_MS = 5000;

export interface ByteSample { at: number; bytes: number }

/**
 * The samples after one more count arrived `at` (milliseconds), and the bytes per second they
 * measure. `null` or a count that goes back (a new download) starts over.
 */
export function measureBytes(samples: readonly ByteSample[], bytes: number | null, at: number): { samples: ByteSample[]; rate: number | null } {
  if (bytes === null) return { samples: [], rate: null };
  const last = samples.at(-1);
  const kept = last && bytes < last.bytes ? [] : [...samples];
  kept.push({ at, bytes });
  while (kept.length > 2 && at - kept[1]!.at >= WINDOW_MS) kept.shift();
  const first = kept[0]!;
  const span = at - first.at;
  return { samples: kept, rate: span >= MIN_SPAN_MS ? ((bytes - first.bytes) * 1000) / span : null };
}
