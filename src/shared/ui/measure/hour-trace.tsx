import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { HOUR_MS } from '@/shared/lib/work-status/signals/load-history';

/**
 * Two samples further apart than this did not follow one another: the read runs 5 s after the last
 * answer, so this is two periods and a slow read. Samples 20 s apart never join.
 */
const JOIN_MS = 12_000;
/** The plot's height in px; the trace keeps a pixel clear of its top and bottom edges. */
const PLOT_HEIGHT = 40;
const PLOT_INSET = 1;
/** The widths a gap needs for its label in full and for the short word (the spec's copy table). */
const GAP_LABEL_FULL_PX = 110;
const GAP_LABEL_SHORT_PX = 50;
/** Room kept between a gap's edges and its label's ground, so no line comes within 2 px of a glyph box. */
const GAP_LABEL_INSET_PX = 3;

/**
 * One series of the hour: the sample times in ms and their figures, in rings where `count` samples
 * run from index `first`, oldest first. `NaN` is a sample that read nothing.
 */
export interface HourSamples {
  readonly times: ArrayLike<number>;
  readonly values: ArrayLike<number>;
  readonly first: number;
  readonly count: number;
}

/** A span with no sample, in px from the left: where the page was hidden or left. */
export interface TraceGap {
  leftPx: number;
  rightPx: number;
}

/** One stepped path, at most one step per pixel, and the spans where nothing was read. */
export interface TraceGeometry {
  path: string;
  gaps: TraceGap[];
}

const NO_GEOMETRY: TraceGeometry = { path: '', gaps: [] };
const roundTenth = (value: number) => Math.round(value * 10) / 10;

/**
 * The geometry of the last hour across `widthPx` whole pixels, now at the right edge. Each pixel
 * column stands at the highest figure read in it; a sample that read nothing claims its column as a
 * gap, never a zero; two samples more than `JOIN_MS` apart start separate runs, and the span
 * between them is a gap. O(samples + columns).
 */
export function hourTraceGeometry(samples: HourSamples, widthPx: number, capacity: number): TraceGeometry {
  const columns = Math.floor(widthPx);
  if (columns < 1 || !(capacity > 0)) return NO_GEOMETRY;
  const count = samples.count;
  if (count === 0) return NO_GEOMETRY;
  const size = samples.times.length;
  const timeAt = (index: number) => samples.times[(samples.first + index) % size];
  const nowMs = timeAt(count - 1);
  const startMs = nowMs - HOUR_MS;
  const columnOf = (timeMs: number) => Math.min(columns - 1, Math.max(0, Math.floor(((timeMs - startMs) / HOUR_MS) * columns)));

  const heights = new Float64Array(columns).fill(Number.NaN);
  const holes = new Uint8Array(columns);
  const runStarts = new Uint8Array(columns);
  const gaps: TraceGap[] = [];
  let previousMs = Number.NEGATIVE_INFINITY;
  let previousColumn = -1;
  let previousRead = false;
  for (let index = 0; index < count; index += 1) {
    const timeMs = timeAt(index);
    const value = samples.values[(samples.first + index) % size];
    const read = Number.isFinite(value);
    const away = index > 0 && timeMs - previousMs > JOIN_MS;
    if (timeMs >= startMs) {
      const column = columnOf(timeMs);
      const inWindow = previousMs >= startMs;
      if (away) gaps.push({ leftPx: inWindow ? previousColumn + 1 : 0, rightPx: column });
      if (!read) holes[column] = 1;
      else {
        const joined = previousRead && !away;
        const from = !joined ? column : inWindow ? Math.min(previousColumn + 1, column) : 0;
        for (let fill = from; fill <= column; fill += 1) heights[fill] = Number.isNaN(heights[fill]) ? value : Math.max(heights[fill], value);
        if (!joined) runStarts[column] = 1;
      }
      previousColumn = column;
    }
    previousMs = timeMs;
    previousRead = read;
  }

  const yOf = (value: number) => roundTenth(PLOT_INSET + (PLOT_HEIGHT - 2 * PLOT_INSET) * (1 - Math.min(1, Math.max(0, value / capacity))));
  let path = '';
  let penDown = false;
  let y = 0;
  let runEndPx = 0;
  for (let column = 0; column < columns; column += 1) {
    const height = heights[column];
    if (holes[column] || Number.isNaN(height)) {
      if (penDown) path += `H${runEndPx}`;
      penDown = false;
      continue;
    }
    const columnY = yOf(height);
    if (!penDown || runStarts[column]) {
      if (penDown) path += `H${runEndPx}`;
      path += `M${column} ${columnY}`;
      penDown = true;
      y = columnY;
    } else if (columnY !== y) {
      path += `H${runEndPx}V${columnY}`;
      y = columnY;
    }
    runEndPx = column + 1;
  }
  if (penDown) path += `H${runEndPx}`;
  return { path, gaps };
}

/** Measures a box's width in whole pixels, again only when the box is resized. */
function useWidthPx() {
  const ref = useRef<HTMLDivElement>(null);
  const [widthPx, setWidthPx] = useState(0);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    setWidthPx(Math.floor(box.clientWidth));
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidthPx(Math.floor(entry.contentRect.width));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [ref, widthPx] as const;
}

/** The words a trace says, formatted by its caller: its capacity, and a gap's label in full and short. */
export interface HourTraceLabels {
  capacity: string;
  gap: string;
  gapShort: string;
}

export interface HourTraceProps {
  /** `null` until the first sample: the trace starts there. */
  samples: HourSamples | null;
  /** What the trace stands against, drawn as a dashed line at the plot's top; `null` draws nothing. */
  capacity: number | null;
  labels: HourTraceLabels;
}

const LABEL_CLASS = 'bg-[color:var(--color-panel)] text-label leading-label text-[color:var(--color-text-tertiary)]';

/**
 * The trend form: the last hour as one stepped path, now at the right, the capacity dashed with its
 * label above it, and a gap where nothing was read; a gap where the page was hidden carries its
 * label inside it, whole or not at all. The path is computed once for each new set of samples.
 */
export function HourTrace({ samples, capacity, labels }: HourTraceProps) {
  const [boxRef, widthPx] = useWidthPx();
  const geometry = useMemo(
    () => (samples && capacity !== null ? hourTraceGeometry(samples, widthPx, capacity) : NO_GEOMETRY),
    [samples, widthPx, capacity],
  );
  const drawn = capacity !== null && widthPx > 0;
  // The capacity label holds the top 16 px; the plot is the bottom 40, 4 px under the label's ground.
  return (
    <div ref={boxRef} data-testid="hour-trace" className="relative h-15 min-w-0">
      {capacity !== null ? <span data-text-ground className={cn('absolute top-0 left-0', LABEL_CLASS)}>{labels.capacity}</span> : null}
      {drawn ? (
        <svg aria-hidden viewBox={`0 0 ${widthPx} ${PLOT_HEIGHT}`} preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 block h-10 w-full">
          <path
            data-trace-capacity
            d={`M0 0.5H${widthPx}`}
            fill="none"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
            className="stroke-[color:var(--color-text-quaternary)]"
          />
          {geometry.path ? (
            <path
              data-trace-line
              d={geometry.path}
              fill="none"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
              className="stroke-[color:var(--workshop-level-fill)]"
            />
          ) : null}
        </svg>
      ) : null}
      {drawn ? geometry.gaps.map(gap => <GapLabel key={gap.leftPx} gap={gap} labels={labels} />) : null}
    </div>
  );
}

/** A hidden span's label on its own ground, centred in its gap: in full from 110 px, the short word from 50 px. */
function GapLabel({ gap, labels }: { gap: TraceGap; labels: HourTraceLabels }) {
  const gapPx = gap.rightPx - gap.leftPx;
  const label = gapPx >= GAP_LABEL_FULL_PX ? labels.gap : gapPx >= GAP_LABEL_SHORT_PX ? labels.gapShort : null;
  if (!label) return null;
  return (
    <span
      data-trace-gap
      data-text-ground
      className={cn('absolute top-10 w-max -translate-x-1/2 -translate-y-1/2 text-center', LABEL_CLASS)}
      style={{ left: (gap.leftPx + gap.rightPx) / 2, maxWidth: gapPx - 2 * GAP_LABEL_INSET_PX }}
    >
      {label}
    </span>
  );
}
