const HOUR_MS = 3_600_000;
/** How long a lane may be, and how far apart its hours then stand. */
const SPANS = [[3, 1], [6, 2], [12, 4], [24, 8]] as const;
/** The hours of a day fall evenly on each of these, so a short lane can take a wider one. */
const STEPS = [1, 2, 4, 8, 12, 24];
/** What stands after now. */
const AFTER_NOW = 80;
const BAR_AT_LEAST = 12;
/** Between a bar and a word beside it, and round a word in a bar or at the lane's edge. */
const GAP = 10;
const EDGE = 8;
/** An hour nearer than this to another, to now or to the lane's edge would lie on another word. */
const HOUR_APART = 40;
const HOUR_FROM_EDGE = 20;

export interface Lane {
  width: number;
  /** Where now stands. */
  now: number;
  hours: readonly { atMs: number; x: number }[];
  /** `null` before the lane's edge. */
  xOf: (atMs: number) => number | null;
}

/** One scale for every server: the shortest that holds the earliest start, at most a day. */
export function laneOf(startsMs: readonly number[], nowMs: number, width: number): Lane {
  const longest = nowMs - Math.min(nowMs, ...startsMs);
  const [span, least] = SPANS.find(([hours]) => longest <= hours * HOUR_MS) ?? SPANS[3];
  const now = Math.max(0, width - AFTER_NOW);
  const step = STEPS.find((each) => each >= least && (each / span) * now >= HOUR_APART) ?? 24;
  const fromMs = nowMs - span * HOUR_MS;
  const xOf = (atMs: number) => (atMs < fromMs ? null : ((atMs - fromMs) / (span * HOUR_MS)) * now);
  const hours: { atMs: number; x: number }[] = [];
  const first = new Date(fromMs);
  first.setMinutes(0, 0, 0);
  for (let atMs = first.getTime(); atMs < nowMs; atMs += HOUR_MS) {
    const x = xOf(atMs);
    if (x !== null && new Date(atMs).getHours() % step === 0 && x >= HOUR_FROM_EDGE && now - x >= HOUR_APART) hours.push({ atMs, x });
  }
  return { width, now, hours, xOf };
}

export interface Bar {
  left: number;
  width: number;
  /** It began before the lane does. */
  isCut: boolean;
}

export function barOf(lane: Lane, startedAtMs: number, endedAtMs: number | null): Bar {
  const from = lane.xOf(startedAtMs);
  const to = endedAtMs === null ? lane.now : (lane.xOf(endedAtMs) ?? 0);
  const width = Math.max(BAR_AT_LEAST, to - (from ?? 0));
  return { left: Math.max(0, to - width), width, isCut: from === null };
}

export type WordPlace = { side: 'before' | 'after' | 'start' | 'end'; left: number };

/** Where a word `wide` px long stands, the first of `sides` that has the room; `null` where none has. `start` and `end` are in the bar. */
export function wordPlace(bar: Bar, laneWidth: number, wide: number, sides: readonly WordPlace['side'][]): WordPlace | null {
  const right = bar.left + bar.width;
  const isInside = bar.width >= wide + 2 * EDGE;
  for (const side of sides) {
    if (side === 'before' && bar.left - GAP - wide >= EDGE) return { side, left: bar.left - GAP - wide };
    if (side === 'after' && right + GAP + wide <= laneWidth - EDGE / 2) return { side, left: right + GAP };
    if (side === 'start' && isInside) return { side, left: bar.left + EDGE };
    if (side === 'end' && isInside) return { side, left: right - EDGE - wide };
  }
  return null;
}
