import type { MeasureReading, OrganizationMeasure } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

const DAY_MS = 86_400_000;

/** The drawing's size and the inset that keeps marks and labels inside it. */
export interface RunChartBox {
  width: number;
  height: number;
  inset: { top: number; right: number; bottom: number; left: number };
  /** How far apart two values of one day stand, centre to centre. */
  sameDaySpread: number;
  /** Room inside the axes, so a mark at either end of a range stands clear of them. */
  breathing?: { x: number; y: number };
}

export interface RunChartDot {
  /** The reading's index in `measure.readings`. */
  index: number;
  x: number;
  y: number;
  reading: MeasureReading;
}

export interface RunChartValueLabel {
  role: 'baseline' | 'target' | 'latest';
  value: number;
  /** Where the value lies on the axis. */
  y: number;
  /** Where its label stands, moved apart from its neighbours when they would touch. */
  labelY: number;
}

export interface RunChartGeometry {
  /** The value axis, a rounded range holding every reading and the target. */
  valueRange: { low: number; high: number };
  /** The time axis, as days since the epoch. */
  dayRange: { first: string; last: string };
  plot: { left: number; right: number; top: number; bottom: number };
  dots: RunChartDot[];
  /** The line through the readings in order, in pieces split at each change of what is counted; `index` is the reading's. */
  segments: Array<Array<{ index: number; x: number; y: number }>>;
  /** Where what is counted changed, inside the time axis. */
  breaks: number[];
  /** The target's level line, ending in a tick at its judged day when it names one. */
  target: { y: number; x1: number; x2: number; tick: boolean } | null;
  /** Today on the time axis, when it falls inside it. */
  today: number | null;
  /** Where two values of one day differ: between their dots. */
  differs: Array<{ x: number; y: number }>;
  valueLabels: RunChartValueLabel[];
}

const dayOf = (stamp: string): number => Math.round(Date.parse(`${stamp}T00:00:00Z`) / DAY_MS);
const stampOf = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** 1, 2 or 5 times a power of ten, the smallest at least `raw`. */
function niceStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / power;
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return nice * power;
}

/** A range on round numbers that holds every value: four or so steps of 1, 2 or 5 times a power of ten. */
export function niceValueRange(values: readonly number[]): { low: number; high: number } {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0) return { low: 0, high: 1 };
  let low = Math.min(...finite);
  let high = Math.max(...finite);
  if (low === high) {
    const pad = Math.abs(low) * 0.1 || 1;
    low -= pad;
    high += pad;
  }
  const step = niceStep((high - low) / 4);
  return { low: Math.floor(low / step) * step, high: Math.ceil(high / step) * step };
}

/** Moves labels apart, top to bottom, so no two stand closer than `gap`, keeping them inside the plot. */
function spreadLabels(labels: RunChartValueLabel[], gap: number, top: number, bottom: number): RunChartValueLabel[] {
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  let previous = -Infinity;
  for (const label of sorted) {
    label.labelY = Math.max(label.y, previous + gap, top);
    previous = label.labelY;
  }
  // Pushed past the bottom, the run is moved back up as one.
  const overflow = previous - bottom;
  if (overflow > 0) {
    let limit = bottom;
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      sorted[i].labelY = Math.min(sorted[i].labelY, limit);
      limit = sorted[i].labelY - gap;
    }
  }
  return sorted;
}

/**
 * The run chart of `measure` on `today`, in `box`: time across, from the first day it holds (a
 * reading, the judged day, a change of definition, today) to the last; value up, over a rounded
 * range holding the readings and the target. A single reading draws its dot and no line.
 */
export function runChartGeometry(measure: OrganizationMeasure, today: string, box: RunChartBox, labelGap = 0): RunChartGeometry {
  const plot = {
    left: box.inset.left,
    right: box.width - box.inset.right,
    top: box.inset.top,
    bottom: box.height - box.inset.bottom,
  };
  const { readings, target, definitionChanges } = measure;
  const days = [
    ...readings.map((reading) => dayOf(reading.when)),
    ...(target?.judged ? [dayOf(target.judged)] : []),
    ...definitionChanges.map(dayOf),
    dayOf(today),
  ].filter(Number.isFinite);
  let first = Math.min(...days);
  let last = Math.max(...days);
  if (first === last) {
    first -= 1;
    last += 1;
  }
  const valueRange = niceValueRange([...readings.map((reading) => reading.value), ...(target ? [target.value] : [])]);
  const room = box.breathing ?? { x: 0, y: 0 };
  const x = (day: number) => plot.left + room.x + ((day - first) / (last - first)) * (plot.right - plot.left - 2 * room.x);
  const y = (value: number) => plot.bottom - room.y - ((value - valueRange.low) / (valueRange.high - valueRange.low)) * (plot.bottom - plot.top - 2 * room.y);

  const byDay = new Map<number, number[]>();
  readings.forEach((reading, index) => {
    const day = dayOf(reading.when);
    byDay.set(day, [...(byDay.get(day) ?? []), index]);
  });
  const dots: RunChartDot[] = readings.map((reading, index) => {
    const day = dayOf(reading.when);
    const sameDay = byDay.get(day) ?? [index];
    const offset = (sameDay.indexOf(index) - (sameDay.length - 1) / 2) * box.sameDaySpread;
    return { index, x: x(day) + offset, y: y(reading.value), reading };
  });
  const differs = [...byDay.values()]
    .filter((indices) => indices.length > 1 && new Set(indices.map((index) => readings[index].value)).size > 1)
    .map((indices) => {
      const members = indices.map((index) => dots[index]);
      return { x: members.reduce((sum, dot) => sum + dot.x, 0) / members.length, y: Math.min(...members.map((dot) => dot.y)) };
    });

  const changeDays = definitionChanges.map(dayOf);
  const segments: RunChartGeometry['segments'] = [];
  if (dots.length > 1) {
    let piece = [{ index: 0, x: dots[0].x, y: dots[0].y }];
    for (let i = 1; i < dots.length; i += 1) {
      const before = dayOf(readings[i - 1].when);
      const after = dayOf(readings[i].when);
      if (changeDays.some((day) => day > before && day <= after)) {
        segments.push(piece);
        piece = [];
      }
      piece.push({ index: i, x: dots[i].x, y: dots[i].y });
    }
    segments.push(piece);
  }

  const judged = target?.judged ? dayOf(target.judged) : null;
  const todayDay = dayOf(today);
  const baseline = readings.find((reading) => reading.baseline) ?? readings[0];
  const latest = readings.at(-1);
  const labels: RunChartValueLabel[] = [];
  const label = (role: RunChartValueLabel['role'], value: number) => {
    if (labels.some((existing) => existing.value === value)) return;
    labels.push({ role, value, y: y(value), labelY: y(value) });
  };
  if (target) label('target', target.value);
  if (latest) label('latest', latest.value);
  if (baseline) label('baseline', baseline.value);

  return {
    valueRange,
    dayRange: { first: stampOf(first), last: stampOf(last) },
    plot,
    dots,
    segments,
    breaks: changeDays.filter((day) => day >= first && day <= last).map(x),
    target: target ? { y: y(target.value), x1: plot.left, x2: judged === null ? plot.right : x(judged), tick: judged !== null } : null,
    today: Number.isFinite(todayDay) && todayDay >= first && todayDay <= last ? x(todayDay) : null,
    differs,
    valueLabels: spreadLabels(labels, labelGap, plot.top, plot.bottom),
  };
}

/** One straight stroke of the line, between two neighbouring marks. */
export interface RunChartStroke {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The line as strokes that stop short of the marks they join. `clearance(index)` is how far from
 * that reading's centre a stroke ends, so the line stands the same gap off every mark, whatever
 * rings the mark wears, and never runs through one. Two marks whose clearances meet get no stroke.
 */
export function strokesClearOfMarks(segments: RunChartGeometry['segments'], clearance: (index: number) => number): RunChartStroke[] {
  const strokes: RunChartStroke[] = [];
  for (const segment of segments) {
    for (let i = 1; i < segment.length; i += 1) {
      const from = segment[i - 1];
      const to = segment[i];
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const start = clearance(from.index);
      const end = clearance(to.index);
      if (length <= start + end) continue;
      const ux = (to.x - from.x) / length;
      const uy = (to.y - from.y) / length;
      strokes.push({ x1: from.x + ux * start, y1: from.y + uy * start, x2: to.x - ux * end, y2: to.y - uy * end });
    }
  }
  return strokes;
}

/** The horizontal extent of a label on the time axis. */
export interface AxisLabelSpan {
  left: number;
  right: number;
}

/**
 * Whether today's label, `width` wide and centred on `x`, stands clear of the first and last day
 * labels by at least `gap`; otherwise the tick goes unnamed.
 */
export function todayLabelFits(x: number, width: number, first: AxisLabelSpan, last: AxisLabelSpan, gap: number): boolean {
  return x - width / 2 >= first.right + gap && x + width / 2 <= last.left - gap;
}

/** How large the marks and words of a chart are drawn, in pixels. */
export interface ChartMarkSizes {
  dotRadius: number;
  /** The ring round the baseline's dot. */
  ringRadius: number;
  signRadius: number;
  /** Half the baseline word's width, and how far its letters reach above and below their line. */
  wordHalfWidth: number;
  wordAscent: number;
  wordDescent: number;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const meet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const around = (x: number, y: number, r: number): Box => ({ left: x - r, right: x + r, top: y - r, bottom: y + r });

/**
 * Where the baseline's word and the disagreement signs stand, so neither covers a word: the word
 * above its dot, or under it when another dot or the chart's edge (`top`) is there; a sign over its
 * day's highest dot, raised past any word in its way. `words` holds each word's line by reading.
 */
export function placeChartWords(chart: Pick<RunChartGeometry, 'dots' | 'differs'>, sizes: ChartMarkSizes, top: number): {
  words: Map<number, number>;
  signs: Array<{ x: number; y: number }>;
} {
  const wordBox = (x: number, line: number): Box => ({ left: x - sizes.wordHalfWidth, right: x + sizes.wordHalfWidth, top: line - sizes.wordAscent, bottom: line + sizes.wordDescent });
  const words = new Map<number, number>();
  const boxes: Box[] = [];
  for (const dot of chart.dots) {
    if (!dot.reading.baseline) continue;
    const above = dot.y - sizes.ringRadius - 6;
    const below = dot.y + sizes.ringRadius + sizes.wordAscent + 3;
    const others = chart.dots.filter((other) => other !== dot).map((other) => around(other.x, other.y, sizes.dotRadius));
    const fits = (line: number) => line - sizes.wordAscent > top && !others.some((other) => meet(other, wordBox(dot.x, line)));
    const line = fits(above) || (!fits(below) && above - sizes.wordAscent > top) ? above : below;
    words.set(dot.index, line);
    boxes.push(wordBox(dot.x, line));
  }
  // Lowest word first, so one pass raises a sign past every word stacked over it.
  boxes.sort((a, b) => b.top - a.top);
  const signs = chart.differs.map((sign) => {
    let y = sign.y - sizes.dotRadius - 10;
    for (const box of boxes) if (meet(box, around(sign.x, y, sizes.signRadius + 1))) y = box.top - sizes.signRadius - 1;
    return { x: sign.x, y };
  });
  return { words, signs };
}
