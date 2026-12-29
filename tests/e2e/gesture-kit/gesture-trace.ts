/**
 * A gesture as data: what the hand does and when, before anything is sent to a page.
 * Pure; `gesture-stage.ts` plays a trace on a stopped clock and `live-stage.ts` on a running one.
 */

export interface Point {
  x: number;
  y: number;
}

export interface GestureEvent {
  /** Milliseconds from the start of the gesture. */
  atMs: number;
  kind: "move" | "press" | "release" | "wheel";
  x: number;
  y: number;
  /** Wheel only: pixels scrolled, positive towards the reader. */
  wheelY?: number;
  /** Is the Shift key down, as for tilting the Hex board? */
  shift?: boolean;
}

export type GestureTrace = readonly GestureEvent[];

/** How a hand on one device moves: its report rate, its speed over the path and what it does before letting go. */
export interface HandProfile {
  reportEveryMs: number;
  /** Share of the path covered at share `t` of the time, both 0 to 1. */
  travel: (t: number) => number;
  /** A mouse reports whole pixels; a trackpad reports fractions. */
  wholePixels: boolean;
  /** Time the pressed hand rests between its last move and letting go. */
  holdBeforeReleaseMs: number;
}

/** The least-jerk curve of a reaching hand: it starts and ends at rest. */
const reach = (t: number) => t ** 3 * (10 - 15 * t + 6 * t * t);

/** Longer than the 80 ms window a release speed is read from (`--map-camera-release-velocity-window-ms`). */
const HOLD_PAST_RELEASE_WINDOW_MS = 128;

/** A Mac trackpad: 120 reports a second, fractions of a pixel, two reports in each 60 Hz frame. */
export const TRACKPAD_120: HandProfile = { reportEveryMs: 8, travel: reach, wholePixels: false, holdBeforeReleaseMs: 0 };

/** An office mouse: about one report in each 60 Hz frame, in whole pixels. */
export const MOUSE_60: HandProfile = { reportEveryMs: 16, travel: reach, wholePixels: true, holdBeforeReleaseMs: 0 };

/** A throw: the hand is fastest when it lets go, so the map must carry the speed on. */
export const FLICK: HandProfile = { reportEveryMs: 8, travel: (t) => t * t, wholePixels: false, holdBeforeReleaseMs: 0 };

/** Drag, rest, let go: the hand has no speed left, so the map must stop where it is. */
export const PRESS_HOLD_RELEASE: HandProfile = { ...TRACKPAD_120, holdBeforeReleaseMs: HOLD_PAST_RELEASE_WINDOW_MS };

/** One drag through `offsets` (from the press point), `stepsPerLeg` reports on each straight leg. */
export function dragTrace(at: Point, offsets: readonly Point[], profile: HandProfile, stepsPerLeg = 24): GestureTrace {
  // A hand that reports whole pixels presses on one too, or its first move carries the rounding.
  const reported = (point: Point): Point => (profile.wholePixels ? { x: Math.round(point.x), y: Math.round(point.y) } : point);
  const from = reported(at);
  const trace: GestureEvent[] = [
    { atMs: 0, kind: "move", ...from },
    { atMs: profile.reportEveryMs, kind: "press", ...from },
  ];
  let legStart: Point = from;
  let atMs = profile.reportEveryMs;
  for (const offset of offsets) {
    const legEnd = { x: from.x + offset.x, y: from.y + offset.y };
    for (let step = 1; step <= stepsPerLeg; step += 1) {
      const share = profile.travel(step / stepsPerLeg);
      const x = legStart.x + (legEnd.x - legStart.x) * share;
      const y = legStart.y + (legEnd.y - legStart.y) * share;
      atMs += profile.reportEveryMs;
      trace.push({ atMs, kind: "move", ...reported({ x, y }) });
    }
    legStart = legEnd;
  }
  const last = trace.at(-1)!;
  return [...trace, { atMs: last.atMs + Math.max(profile.holdBeforeReleaseMs, 1), kind: "release", x: last.x, y: last.y }];
}

/** The first half of a drag: press and go through `offsets`, the button still down at the end. */
export const holdTrace = (...drag: Parameters<typeof dragTrace>): GestureTrace => dragTrace(...drag).slice(0, -1);

/** A hand already holding goes on through `offsets`, measured from where it is now. */
export const carryTrace = (...drag: Parameters<typeof dragTrace>): GestureTrace => dragTrace(...drag).slice(2, -1);

/** The button comes up where the hand is. */
export const letGoTrace = (at: Point): GestureTrace => [{ atMs: 0, kind: "release", ...at }];

/** The same gesture with the Shift key down throughout. */
export const withShift = (trace: GestureTrace): GestureTrace => trace.map((event) => ({ ...event, shift: true }));

/** Wheel ticks over one point, one per entry of `ticks`. */
export function wheelTrace(at: Point, ticks: readonly number[], reportEveryMs = TRACKPAD_120.reportEveryMs): GestureTrace {
  return [
    { atMs: 0, kind: "move", ...at },
    ...ticks.map((wheelY, index): GestureEvent => ({ atMs: (index + 1) * reportEveryMs, kind: "wheel", ...at, wheelY })),
  ];
}
