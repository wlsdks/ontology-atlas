const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** Nothing Atlas dates by the reader's clock is older than 2000. */
const ZONE_FROM_MS = Date.UTC(1999, 11, 1);

/** Minutes east of UTC from a moment on. */
export type ZoneOffset = { fromMs: number; minutes: number };

const minutesEast = (ms: number) => -new Date(ms).getTimezoneOffset();

/** A week apart, two looks straddle at most one change of any zone's clock. */
function offsetsUntil(untilMs: number): ZoneOffset[] {
  const offsets: ZoneOffset[] = [{ fromMs: ZONE_FROM_MS, minutes: minutesEast(ZONE_FROM_MS) }];
  for (let from = ZONE_FROM_MS; from < untilMs; from += WEEK_MS) {
    const after = minutesEast(from + WEEK_MS);
    if (minutesEast(from) === after) continue;
    let before = from;
    let since = from + WEEK_MS;
    while (since - before > MINUTE_MS) {
      const middle = before + Math.floor((since - before) / MINUTE_MS / 2) * MINUTE_MS;
      if (minutesEast(middle) === after) since = middle;
      else before = middle;
    }
    offsets.push({ fromMs: since, minutes: after });
  }
  return offsets;
}

let keptZone: { name: string; untilMs: number; offsets: ZoneOffset[] } | null = null;

/**
 * The offsets this computer's zone has had, each from its first minute, up to a day past `nowMs` at
 * least: what Rust, which has no zone rules of its own, needs to tell the reader's day of a moment.
 */
export function zoneOffsets(nowMs: number): ZoneOffset[] {
  const name = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (keptZone?.name !== name || keptZone.untilMs < nowMs + DAY_MS) {
    const untilMs = nowMs + 5 * WEEK_MS;
    keptZone = { name, untilMs, offsets: offsetsUntil(untilMs) };
  }
  return keptZone.offsets;
}
