import type { Moment, Peak, ShownWindow, TimeWindow } from './timeline-series';
import type { SessionStep } from '../../model/steps';

/** Where everything on the plot stands, in px from the plot pane's corner. */

export type TimelineSize = 's' | 'm' | 'w';
/** What the steps leave free at the sheet's side, `--area-gap`. */
export const STEPS_GAP = 8;
export const STEPS_WIDTH: Record<TimelineSize, number> = { s: 0, m: 320, w: 460 };

const LEFT = 20;
const RIGHT_AXIS = 60;
const TOP = 88;
/** With the load switched off only the heading stands over the lanes. */
const TOP_WITHOUT_LOAD = 56;
export const LANE = 24;
/** Under the upper pane before the lanes, between the lanes and the tool uses, and the time axis. */
const ABOVE_LANES = 12;
const ABOVE_USES = 42;
const TIME_AXIS = 40;
/** The tool uses tell less than the load over them, and take no more than this. */
const USES_AT_MOST = 132;

export interface PlotFrame {
  left: number;
  width: number;
  right: number;
  /** The load: its scale's top and its zero. */
  top: number;
  foot: number;
  lanesTop: number;
  usesTop: number;
  usesFoot: number;
}

export function frameOf(paneWidth: number, paneHeight: number, lanes: number, load: 'computer' | 'session' | 'off'): PlotFrame {
  const lanesHeight = Math.max(1, lanes) * LANE;
  const width = Math.max(120, paneWidth - LEFT - RIGHT_AXIS);
  const both = paneHeight - TOP - ABOVE_LANES - lanesHeight - ABOVE_USES - TIME_AXIS;
  const top = load === 'off' ? TOP_WITHOUT_LOAD : TOP;
  const foot = load === 'off' ? top : top + Math.max(80, Math.round(both - Math.min(USES_AT_MOST, both * (load === 'session' ? 0.4 : 0.3))));
  const lanesTop = foot + ABOVE_LANES;
  const usesTop = lanesTop + lanesHeight + ABOVE_USES;
  return { left: LEFT, width, right: LEFT + width, top, foot, lanesTop, usesTop, usesFoot: Math.max(usesTop + 24, paneHeight - TIME_AXIS) };
}

export const xOf = ({ left, width }: PlotFrame, { fromMs, toMs }: TimeWindow) => (atMs: number): number => left + (width * (atMs - fromMs)) / (toMs - fromMs);
export const yOf = ({ top, foot }: PlotFrame, scaleTop: number) => (value: number): number => foot - ((foot - top) * value) / scaleTop;
export const timeOf = ({ left, width }: PlotFrame, { fromMs, toMs }: TimeWindow, x: number): number => fromMs + ((x - left) / width) * (toMs - fromMs);

/** The times named under the plot, oldest first: every five minutes of fifteen, or every one of five; the ends and the middle of a record still growing. */
export function timeLabelsOf({ fromMs, toMs, minutes, growing }: ShownWindow): number[] {
  const parts = growing ? 2 : minutes === 5 ? 5 : 3;
  return Array.from({ length: parts + 1 }, (_, index) => fromMs + ((toMs - fromMs) * index) / parts);
}

/** About how wide `text` is at the page's own face, in px per em size: Hangul and Han take a whole em, a digit or letter some 0.6. */
export const textWidth = (text: string, emPx: number): number => [...text].reduce((sum, char) => sum + (char > '\u2fff' ? 0.9 : /[ .,·:]/.test(char) ? 0.32 : 0.62), 0) * emPx;

export interface PlacedBand {
  band: SessionStep;
  lane: number;
  /** The bar. */
  from: number;
  to: number;
  /** The words beside it: to its right when they fit there, else to its left, else on the bar itself. */
  words: { left: number; width: number; side: 'left' | 'right' | 'over' };
}

const BAR_AT_LEAST = 3;
const WORDS_GAP = 6;
/** With less than this beside it a command would be cut to nothing. */
const WORDS_AT_LEAST = 96;
/** What is seen of a bar before the words on it. */
const BAR_BEFORE_WORDS = 12;
const APART = 6;

/** Each command's bar and words, in the first lane where neither meets another's. O(bands^2). */
export function placeBands(bands: readonly { band: SessionStep; wordsWidth: number }[], frame: PlotFrame, window: TimeWindow): PlacedBand[] {
  const x = xOf(frame, window);
  const lanes: [from: number, to: number][][] = [];
  return bands.map(({ band, wordsWidth }) => {
    const from = Math.max(frame.left, x(band.step.startedAtMs));
    const to = Math.max(from + BAR_AT_LEAST, Math.min(frame.right, x(band.step.endedAtMs ?? window.toMs)));
    const right = to + WORDS_GAP + wordsWidth <= frame.right;
    const before = Math.max(0, from - WORDS_GAP - frame.left);
    const isOver = !right && before < Math.min(wordsWidth, WORDS_AT_LEAST);
    // Where they do not fit whole, the words to the left begin at the plot's edge and end at the bar.
    const width = Math.min(wordsWidth, right ? wordsWidth : isOver ? Math.max(0, to - from - 2 * BAR_BEFORE_WORDS) : before);
    const words: PlacedBand['words'] = isOver ? { left: from + BAR_BEFORE_WORDS, width, side: 'over' } : right ? { left: to + WORDS_GAP, width, side: 'right' } : { left: from - WORDS_GAP - width, width, side: 'left' };
    const taken: [number, number] = [Math.min(from, words.left), Math.max(to, words.left + width)];
    let lane = lanes.findIndex(held => held.every(([left, end]) => taken[1] + APART < left || taken[0] - APART > end));
    if (lane === -1) lane = lanes.push([]) - 1;
    lanes[lane]!.push(taken);
    return { band, lane, from, to, words };
  });
}

export const PLATE_HEIGHT = 28;
const OVER_POINT = 40;
const RAISES = [0, 16, 32];
const ANCHORS = [0.5, 0.85, 0.15, 1, 0];
const PLATE_APART = 8;
const ABOVE_TOP = 34;

export interface PlacedPlate {
  peak: Peak;
  x: number;
  y: number;
  left: number;
  top: number;
  width: number;
  /** Its command found room too. */
  whole: boolean;
}

/**
 * The plates of the peaks, highest first: with the command where that finds room, else without it,
 * else none. The highest always stands. A plate covers neither the line nor another plate. O(plates x moments).
 */
export function placePlates(
  peaks: readonly { peak: Peak; whole: number; bare: number }[],
  moments: readonly Moment[],
  frame: PlotFrame,
  x: (atMs: number) => number,
  y: (value: number) => number,
): PlacedPlate[] {
  const placed: PlacedPlate[] = [];
  const free = (left: number, top: number, width: number) =>
    left > frame.left &&
    left + width <= frame.right &&
    top >= frame.top - ABOVE_TOP &&
    placed.every(other => left >= other.left + other.width + PLATE_APART || other.left >= left + width + PLATE_APART || Math.abs(top - other.top) >= PLATE_HEIGHT + PLATE_APART / 2) &&
    !lineRises(moments, x, y, left - 2, left + width + 2, top + PLATE_HEIGHT + PLATE_APART / 2);
  for (const { peak, whole, bare } of peaks) {
    const at = { x: x(peak.moment.atMs), y: y(peak.moment.value) };
    const within = (left: number, width: number) => Math.max(frame.left + 4, Math.min(frame.right - width, left));
    const tries = (width: number) => ANCHORS.flatMap(anchor => RAISES.map(raise => ({ left: within(at.x - width * anchor, width), top: at.y - OVER_POINT - raise, width })));
    let found = tries(whole).find(({ left, top, width }) => free(left, top, width));
    const command = found !== undefined && whole > bare;
    found ??= tries(bare).find(({ left, top, width }) => free(left, top, width));
    if (!found && peak.high) found = { left: within(at.x - bare / 2, bare), top: Math.max(frame.top - ABOVE_TOP, at.y - OVER_POINT), width: bare };
    if (found) placed.push({ peak, ...at, ...found, whole: command });
  }
  return placed;
}

/** Whether the line, between its samples too, comes above `floor` somewhere from `left` to `right`. */
function lineRises(moments: readonly Moment[], x: (atMs: number) => number, y: (value: number) => number, left: number, right: number, floor: number): boolean {
  return moments.some((moment, index) => {
    const here = { x: x(moment.atMs), y: y(moment.value) };
    if (here.x >= left && here.x <= right && here.y < floor) return true;
    const next = moments[index + 1];
    if (!next) return false;
    const there = { x: x(next.atMs), y: y(next.value) };
    return [left, right].some(edge => here.x < edge && there.x > edge && here.y + ((there.y - here.y) * (edge - here.x)) / (there.x - here.x) < floor);
  });
}

const TILE_REACH = 10;
const TILE_ROOM = 20;
const TILE_EDGES = [12, 14] as const;
const TILE_OFF_CROSSHAIR = 14;

export interface PlacedTile {
  /** The place of its session among those given. */
  index: number;
  x: number;
  y: number;
}

/** One numbered tile in each session's area, at its thickest place, when a tile fits there. O(runs x moments x sessions). */
export function placeTiles(runs: readonly (readonly Moment[])[], sessions: number, x: (atMs: number) => number, y: (value: number) => number, crosshair: number | null): PlacedTile[] {
  const best = new Map<number, PlacedTile & { room: number }>();
  for (const run of runs) {
    const points = run.map(moment => {
      const edges = [0];
      for (const part of moment.parts) edges.push(edges.at(-1)! + part);
      return { x: x(moment.atMs), edges: edges.map(y) };
    });
    const [first, last] = [points[0]!.x + TILE_EDGES[0], points.at(-1)!.x - TILE_EDGES[1]];
    points.forEach((point, at) => {
      if (point.x < first || point.x > last || (crosshair !== null && Math.abs(point.x - crosshair) < TILE_OFF_CROSSHAIR)) return;
      let from = at;
      let to = at;
      while (from > 0 && point.x - points[from - 1]!.x <= TILE_REACH) from -= 1;
      while (to < points.length - 1 && points[to + 1]!.x - point.x <= TILE_REACH) to += 1;
      const near = points.slice(from, to + 1);
      for (let index = 0; index < sessions; index += 1) {
        const top = Math.max(...near.map(({ edges }) => edges[index + 1]!));
        const foot = Math.min(...near.map(({ edges }) => edges[index]!));
        const room = foot - top;
        if (room >= TILE_ROOM && room > (best.get(index)?.room ?? 0)) best.set(index, { index, x: point.x, y: (top + foot) / 2, room });
      }
    });
  }
  return [...best.values()].map(({ index, x: left, y: top }) => ({ index, x: left, y: top }));
}
