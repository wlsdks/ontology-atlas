import { PANEL_MOVE_MS } from '@/shared/config/agent/agent-panel';

import type { MoruSize, Point } from './body';

const SPEED = 3.4;
const SETTLE_MS = 100;
const PUSH_MS = 50;
const SHORTEST_OPEN_MS = 260;
const SHORTEST_HIDE_MS = 200;
const PANEL_LEAD_MS = 80;
const LONGEST_WHOLE_PATH = 1600;
const LAST_OF_A_LONG_PATH = 1000;
const LEAVING_MS = 34;
const LIFT_SHARE = 0.03;
const LEAST_LIFT = 8;
const MOST_LIFT = 32;
const TURNS_LEFT_BEYOND = 48;
const LEAVES_FACING_BEYOND = 200;
const LARGE_SHARE = 0.45;
const STROKE_MS = 50;
const PATH_SAMPLES = 240;

/** A way shorter than this is one straight step, with no swimming in it. */
const STEP_BELOW = 96;
const STEP_MS = 180;
/** Down to his seat he waits until the panel is under way; up from it he leaves first. */
const STEP_AFTER_PANEL_MS = 60;

export type FlightClip = 'glide' | 'galumph-left' | 'face' | 'blink';

export interface FlightCell {
  clip: FlightClip;
  cell: number;
  size: MoruSize;
  /** Mirrored about the feet, because the strokes are drawn swimming right. */
  flipped: boolean;
}

export interface FlightRequest {
  /** Where he is drawn now: his place, his seat, or a point of the flight he turns round from. */
  from: Point;
  to: Point;
  size: MoruSize;
  end: 'seat' | 'place';
  /** He starts in the panel's head, so he first turns to face the person. */
  leavesSeat?: boolean;
}

export interface Flight {
  durationMs: number;
  pathLength: number;
  /** Whether the middle of the path is left out. */
  leavesOutTheMiddle: boolean;
  pointAt(ms: number): Point;
  cellAt(ms: number): FlightCell;
}

/** Building measures the path once, O(PATH_SAMPLES); a point is a binary search in it and a cell is constant time. */
export function planFlight({ from, to, size, end, leavesSeat = false }: FlightRequest): Flight {
  if (Math.hypot(to.x - from.x, to.y - from.y) < STEP_BELOW) return planStep(from, to, size, end);
  const path = measurePath(from, to);
  const toSeat = end === 'seat';
  const skipped = path.length > LONGEST_WHOLE_PATH ? path.length - LAST_OF_A_LONG_PATH : 0;
  const leavingMs = skipped > 0 ? LEAVING_MS : 0;
  const travel = path.length - skipped;
  const pushMs = toSeat ? 0 : PUSH_MS;
  const coasting = (pushMs + SETTLE_MS) / 2;
  const travelMs = Math.max(toSeat ? SHORTEST_OPEN_MS : SHORTEST_HIDE_MS, travel / SPEED + coasting);
  const speed = travel / (travelMs - coasting);
  const flipped = to.x - from.x < -TURNS_LEFT_BEYOND;

  const travelled = (ms: number): number => {
    if (ms <= 0) return 0;
    if (ms < pushMs) return (speed * ms * ms) / pushMs / 2;
    if (ms < travelMs - SETTLE_MS) return speed * (ms - pushMs / 2);
    return travel - (speed * Math.max(0, travelMs - ms) ** 2) / SETTLE_MS / 2;
  };

  return {
    durationMs: travelMs + leavingMs,
    pathLength: path.length,
    leavesOutTheMiddle: skipped > 0,
    pointAt: (ms) => (ms < leavingMs ? path.pointAt(speed * Math.max(0, ms)) : path.pointAt(skipped + travelled(ms - leavingMs))),
    cellAt: (ms) => {
      const swimSize: MoruSize = size === 128 ? 128 : 64;
      if (ms < leavingMs) return { clip: 'glide', cell: ms < 17 ? 2 : 4, size: swimSize, flipped };
      const since = ms - leavingMs;
      const left = travelMs - since;
      const share = travel === 0 ? 1 : travelled(since) / travel;
      const large = size === 128 && (toSeat ? share < LARGE_SHARE : share > 1 - LARGE_SHARE);
      const stroke = 5 + (Math.floor(since / STROKE_MS) % 3);
      const swim = (cell: number): FlightCell => ({ clip: 'glide', cell, size: large ? 128 : 64, flipped });
      const front: FlightCell = { clip: 'galumph-left', cell: 3, size: 64, flipped: false };
      const face: FlightCell = { clip: 'face', cell: 0, size: 32, flipped: false };
      const seated: FlightCell = size === 32 ? face : { clip: 'blink', cell: 0, size: 64, flipped: false };
      if (toSeat) {
        if (left <= 33) return seated;
        if (left <= 67) return front;
        if (skipped > 0) return swim(stroke);
        return swim(since < 17 ? 2 : since < 50 ? 4 : stroke);
      }
      if (leavesSeat && since < 34 && path.straight > LEAVES_FACING_BEYOND) return front;
      if (size === 32 && left <= 33) return face;
      return swim(left <= 50 ? 19 : left <= 84 ? 18 : stroke);
    },
  };
}

function planStep(from: Point, to: Point, size: MoruSize, end: 'seat' | 'place'): Flight {
  const waitMs = end === 'seat' ? STEP_AFTER_PANEL_MS : 0;
  const standing: FlightCell = size === 32
    ? { clip: 'face', cell: 0, size: 32, flipped: false }
    : { clip: 'blink', cell: 0, size: end === 'seat' ? 64 : size, flipped: false };
  return {
    durationMs: waitMs + STEP_MS,
    pathLength: Math.hypot(to.x - from.x, to.y - from.y),
    leavesOutTheMiddle: false,
    pointAt: (ms) => {
      const share = motionEase(Math.max(0, Math.min(1, (ms - waitMs) / STEP_MS)));
      return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
    },
    cellAt: () => standing,
  };
}

/** `--motion-ease`, `cubic-bezier(0.25, 0.1, 0.25, 1)`: its time axis is solved by halving. */
function motionEase(time: number): number {
  const along = (first: number, second: number, at: number) => 3 * (1 - at) ** 2 * at * first + 3 * (1 - at) * at ** 2 * second + at ** 3;
  let low = 0;
  let high = 1;
  for (let halving = 0; halving < 20; halving += 1) {
    const middle = (low + high) / 2;
    if (along(0.25, 0.25, middle) < time) low = middle;
    else high = middle;
  }
  return time === 0 || time === 1 ? time : along(0.1, 1, high);
}

/** The panel and the map come in with him and arrive a little before; they leave at the press. */
export function panelMoveMs(flight: Flight | null, end: 'seat' | 'place'): number {
  if (end === 'place' || !flight) return PANEL_MOVE_MS;
  return Math.max(PANEL_MOVE_MS, flight.durationMs - PANEL_LEAD_MS);
}

export interface FlightStretch extends FlightCell {
  startMs: number;
  endMs: number;
}

/** Which cell is on screen from when to when: one look per millisecond, so linear in the flight's time. */
export function flightStretches(flight: Flight): FlightStretch[] {
  const stretches: FlightStretch[] = [];
  for (let ms = 0; ms < flight.durationMs; ms += 1) {
    const cell = flight.cellAt(ms);
    const last = stretches.at(-1);
    if (last && last.clip === cell.clip && last.cell === cell.cell && last.size === cell.size) last.endMs = ms + 1;
    else stretches.push({ ...cell, startMs: ms, endMs: ms + 1 });
  }
  const last = stretches.at(-1);
  if (last) last.endMs = flight.durationMs;
  return stretches;
}

const POSITIONS_PER_SECOND = 120;

/** Where he is every 1/120 s, both ends included and on whole pixels. Linear in the flight's time. */
export function flightPositions(flight: Flight): { offset: number; point: Point }[] {
  const steps = Math.max(1, Math.ceil((flight.durationMs * POSITIONS_PER_SECOND) / 1000));
  return Array.from({ length: steps + 1 }, (_, index) => {
    const offset = index / steps;
    const point = flight.pointAt(offset * flight.durationMs);
    const isEnd = index === 0 || index === steps;
    return { offset, point: isEnd ? { x: Math.round(point.x), y: Math.round(point.y) } : point };
  });
}

/** A straight line lifted in the middle, with its length known at every sample. */
function measurePath(from: Point, to: Point) {
  const acrossX = to.x - from.x;
  const acrossY = to.y - from.y;
  const straight = Math.hypot(acrossX, acrossY);
  const lift = Math.min(MOST_LIFT, Math.max(LEAST_LIFT, straight * LIFT_SHARE));
  const pointAtShare = (share: number): Point => ({
    x: from.x + acrossX * share,
    y: from.y + acrossY * share - lift * 4 * share * (1 - share),
  });
  const lengths = new Float64Array(PATH_SAMPLES + 1);
  let previous = from;
  for (let sample = 1; sample <= PATH_SAMPLES; sample += 1) {
    const point = pointAtShare(sample / PATH_SAMPLES);
    lengths[sample] = lengths[sample - 1]! + Math.hypot(point.x - previous.x, point.y - previous.y);
    previous = point;
  }
  const length = lengths[PATH_SAMPLES]!;
  return {
    straight,
    length,
    pointAt(distance: number): Point {
      const wanted = Math.max(0, Math.min(length, distance));
      let low = 1;
      let high = PATH_SAMPLES;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (lengths[middle]! < wanted) low = middle + 1;
        else high = middle;
      }
      const before = lengths[low - 1]!;
      const stretch = lengths[low]! - before || 1;
      return pointAtShare((low - 1 + (wanted - before) / stretch) / PATH_SAMPLES);
    },
  };
}
