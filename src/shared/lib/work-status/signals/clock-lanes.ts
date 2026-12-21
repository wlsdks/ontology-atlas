/**
 * Running's shared clock: the last fifteen minutes, linear, now at the right edge. Every lane and
 * the CPU history use the same `clockX`, so a mark at time t sits at the same x in every lane.
 * Pure numbers only: the page draws them as SVG and DOM marks, redrawn once a read.
 */

/** The span the clock shows, in seconds. */
export const RUN_CLOCK_SPAN_S = 900;
/** Steps of one hand closer than this, in seconds, are one spell of work. */
export const RUN_SPELL_GAP_S = 20;
/** The silhouette takes one column every this many pixels. */
export const SILHOUETTE_COLUMN_PX = 4;
/** Each busy column is the mean of itself and up to this many columns either side. */
export const SILHOUETTE_SMOOTHING = 2;
/** The narrowest mark drawn, in pixels, so a step of a second still shows. */
export const MIN_MARK_PX = 2;

const SPAN_MS = RUN_CLOCK_SPAN_S * 1000;
const GAP_MS = RUN_SPELL_GAP_S * 1000;

/**
 * Where `atMs` falls on a clock `width` wide at `nowMs`: linear over the span; a time before the
 * span enters at the left edge, a time after now sits at the right edge.
 */
export function clockX(atMs: number, nowMs: number, width: number): number {
  const age = nowMs - atMs;
  if (age >= SPAN_MS) return 0;
  if (age <= 0) return width;
  return width - (age / SPAN_MS) * width;
}

/** The start of the window the clock shows. */
export const clockStartMs = (nowMs: number): number => nowMs - SPAN_MS;

/** One step as a lane reads it: its start, and its end or `null` while it runs. */
export interface LaneStep {
  startedAtMs: number;
  endedAtMs: number | null;
  failed?: boolean;
}

export type LaneMarkKind = 'step' | 'cpu' | 'file';

/** One fact on a lane, from `x0` to `x1`, at least `MIN_MARK_PX` wide. */
export interface LaneMark {
  kind: LaneMarkKind;
  /** The fact's own time: a step's start, a CPU sample, a file change. */
  atMs: number;
  x0: number;
  x1: number;
  /** A step whose result was marked failed. */
  failed: boolean;
  /** 0 for a mark that ended now, 1 for one that ended at the clock's left edge. */
  age: number;
}

/** A spell of work still going on: from the first step of the spell to now. */
export interface LiveRun {
  atMs: number;
  x0: number;
  x1: number;
}

/** The lane's life line: from when the hand began, or the left edge, to its end or now. */
export interface LaneLife {
  x0: number;
  x1: number;
  /** It began before the span, so it enters through the fade. */
  entersFromLeft: boolean;
}

export interface LaneMarks {
  life: LaneLife | null;
  /** Finished steps, CPU samples and file changes, oldest first. */
  marks: LaneMark[];
  /** The step running now, drawn as its live run; `null` when no step runs. */
  live: LiveRun | null;
}

export interface LaneInput {
  steps: readonly LaneStep[];
  /** When the hand began; `null` when unknown, so the life line starts at its first step. */
  startedAtMs: number | null;
  /** When the hand stopped: its wait, its last sign when quiet, or its end; `null` while it goes on. */
  stoppedAtMs?: number | null;
  /** Samples at which the hand's step programs used CPU. */
  cpuAtMs?: readonly number[];
  /** Times a file changed in a folder this hand alone holds. */
  fileAtMs?: readonly number[];
}

function markSpan(fromMs: number, toMs: number, nowMs: number, width: number): { x0: number; x1: number } | null {
  const start = Math.max(fromMs, clockStartMs(nowMs));
  const end = Math.min(toMs, nowMs);
  if (end < start) return null;
  let x0 = clockX(start, nowMs, width);
  let x1 = clockX(end, nowMs, width);
  if (x1 - x0 < MIN_MARK_PX) {
    const middle = (x0 + x1) / 2;
    x0 = Math.max(0, Math.min(width - MIN_MARK_PX, middle - MIN_MARK_PX / 2));
    x1 = x0 + MIN_MARK_PX;
  }
  return { x0, x1 };
}

const ageOf = (endMs: number, nowMs: number) => Math.min(1, Math.max(0, (nowMs - endMs) / SPAN_MS));

/**
 * The spell running now: the step that runs, joined to the steps before it that ended less than a
 * spell gap before the next began. `null` when no step runs or the hand stopped.
 */
export function liveSpellStartMs(steps: readonly LaneStep[], nowMs: number): number | null {
  const ordered = steps.filter(step => step.startedAtMs <= nowMs).toSorted((a, b) => a.startedAtMs - b.startedAtMs);
  const last = ordered.at(-1);
  if (!last || last.endedAtMs !== null) return null;
  let start = last.startedAtMs;
  for (let index = ordered.length - 2; index >= 0; index -= 1) {
    const step = ordered[index];
    const end = step.endedAtMs ?? nowMs;
    if (end < start - GAP_MS) break;
    start = Math.min(start, step.startedAtMs);
  }
  return start;
}

/**
 * Every mark of one lane on a clock `width` wide: finished steps as ticks, the running step as its
 * live run, CPU samples and file changes as ticks of their own, and the life line. Nothing older
 * than the span is drawn; a step that began earlier enters at the left edge. O(steps + signs).
 */
export function laneMarksOf(lane: LaneInput, nowMs: number, width: number): LaneMarks {
  const stop = Math.min(lane.stoppedAtMs ?? nowMs, nowMs);
  const marks: LaneMark[] = [];
  for (const step of lane.steps) {
    if (step.startedAtMs > stop) continue;
    if (step.endedAtMs === null && lane.stoppedAtMs == null) continue;
    const end = Math.min(step.endedAtMs ?? stop, stop);
    const span = markSpan(step.startedAtMs, Math.max(end, step.startedAtMs), nowMs, width);
    if (span) marks.push({ kind: 'step', atMs: step.startedAtMs, ...span, failed: step.failed ?? false, age: ageOf(end, nowMs) });
  }
  const point = (kind: LaneMarkKind, atMs: number) => {
    if (atMs > stop) return;
    const span = markSpan(atMs, atMs, nowMs, width);
    if (span) marks.push({ kind, atMs, ...span, failed: false, age: ageOf(atMs, nowMs) });
  };
  for (const atMs of lane.cpuAtMs ?? []) point('cpu', atMs);
  for (const atMs of lane.fileAtMs ?? []) point('file', atMs);
  marks.sort((a, b) => a.atMs - b.atMs);

  const liveStart = lane.stoppedAtMs == null ? liveSpellStartMs(lane.steps, nowMs) : null;
  const liveSpan = liveStart === null ? null : markSpan(liveStart, nowMs, nowMs, width);
  const live = liveStart !== null && liveSpan ? { atMs: liveStart, ...liveSpan } : null;

  const firstStep = lane.steps.reduce<number | null>((first, step) => (first === null || step.startedAtMs < first ? step.startedAtMs : first), null);
  const began = lane.startedAtMs ?? firstStep;
  const windowStart = clockStartMs(nowMs);
  const life = began === null || began > stop || stop < windowStart
    ? null
    : { x0: clockX(Math.max(began, windowStart), nowMs, width), x1: clockX(stop, nowMs, width), entersFromLeft: began < windowStart };
  return { life, marks, live };
}

/** One hand of an agent, the lead or a subagent, as the silhouette counts it. */
export interface SilhouetteHand {
  steps: readonly LaneStep[];
  /** When it began; `null` when unknown, so it counts as alive from the left edge. */
  aliveFromMs: number | null;
  /** When it ended or stopped (a waiting or quiet lead is cut there); `null` while it goes on. */
  aliveToMs: number | null;
}

/** One column of the silhouette: its x and its height in pixels above the baseline. */
export interface SilhouetteColumn {
  x: number;
  height: number;
}

/**
 * Per hand, its steps merged into spells: a step that begins at most a spell gap after the
 * previous one ended joins it. A running step lasts to `untilMs`. Ordered by start.
 */
export function spellsOf(steps: readonly LaneStep[], untilMs: number): Array<[number, number]> {
  const spells: Array<[number, number]> = [];
  for (const step of steps.toSorted((a, b) => a.startedAtMs - b.startedAtMs)) {
    if (step.startedAtMs > untilMs) break;
    const end = Math.min(step.endedAtMs ?? untilMs, untilMs);
    const last = spells.at(-1);
    if (last && step.startedAtMs <= last[1] + GAP_MS) last[1] = Math.max(last[1], end);
    else spells.push([step.startedAtMs, Math.max(end, step.startedAtMs)]);
  }
  return spells;
}

/**
 * How many of an agent's hands were at work over the clock, as columns every
 * `SILHOUETTE_COLUMN_PX` from 0 to `width`. A spell counts busy to its end plus a spell gap, or to
 * now while it runs; each busy column is the mean of itself and up to `SILHOUETTE_SMOOTHING`
 * neighbours either side, and an idle column stays idle, so an end stays an end. The height is
 * `maxHeight * sqrt(n / nmax)`, nmax being the most hands alive at once in the window (at least
 * 1): the square root lets one hand of six still show. Empty when no hand was busy.
 * O(columns * spells).
 */
export function silhouetteOf(hands: readonly SilhouetteHand[], nowMs: number, width: number, maxHeight: number): SilhouetteColumn[] {
  const spells = hands.map(hand => spellsOf(hand.steps, Math.min(hand.aliveToMs ?? nowMs, nowMs)));
  const columns: Array<{ x: number; busy: number }> = [];
  let mostAlive = 1;
  for (let x = 0; x <= width + 1e-9; x += SILHOUETTE_COLUMN_PX) {
    const t = nowMs - ((width - x) / width) * SPAN_MS;
    let busy = 0;
    let alive = 0;
    hands.forEach((hand, index) => {
      if ((hand.aliveFromMs ?? -Infinity) <= t && (hand.aliveToMs ?? Infinity) >= t) alive += 1;
      const until = Math.min(hand.aliveToMs ?? nowMs, nowMs);
      if (spells[index].some(([from, to]) => t >= from && t <= (to >= until ? to : to + GAP_MS))) busy += 1;
    });
    mostAlive = Math.max(mostAlive, alive);
    columns.push({ x, busy });
  }
  if (!columns.some(column => column.busy > 0)) return [];
  return columns.map((column, index) => {
    if (column.busy === 0) return { x: column.x, height: 0 };
    let sum = 0;
    let count = 0;
    for (let offset = -SILHOUETTE_SMOOTHING; offset <= SILHOUETTE_SMOOTHING; offset += 1) {
      const neighbour = columns[index + offset];
      if (!neighbour) continue;
      sum += neighbour.busy;
      count += 1;
    }
    return { x: column.x, height: maxHeight * Math.sqrt(Math.min(1, sum / count / mostAlive)) };
  });
}

/** The silhouette as one closed SVG path on `baseY`, from the left edge to `width`; empty for none. */
export function silhouettePath(columns: readonly SilhouetteColumn[], width: number, baseY: number): string {
  if (columns.length === 0) return '';
  const round = (value: number) => Math.round(value * 100) / 100;
  const points = columns.map(column => `L${round(column.x)},${round(baseY - column.height)}`).join(' ');
  return `M0,${round(baseY)} ${points} L${round(width)},${round(baseY)} Z`;
}
