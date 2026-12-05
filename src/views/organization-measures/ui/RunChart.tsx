import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import type { OrganizationMeasure } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { BASIS_ICON } from './basis-icon';
import { runChartGeometry, strokesClearOfMarks, todayLabelFits, type RunChartBox, type RunChartGeometry } from '../model/run-chart';

/** The full chart takes the height its pane leaves it, within these bounds. */
const CHART_MIN_HEIGHT = 240;
const CHART_MAX_HEIGHT = 360;
/** The inset that holds the value labels (left), day labels (below) and marks above the line. */
const FULL_INSET = { top: 28, right: 24, bottom: 30, left: 52 };
/** A reading's dot, the ring that marks the baseline, and the area a press finds. The pressed one is its own ring, stronger. */
const DOT_RADIUS = 9;
const BASIS_GLYPH = 11;
const BASELINE_RING = 13;
const PRESS_RADIUS = 15;
/** The line stops this far short of a mark's outermost ring, the same at every mark. */
const LINE_GAP = 4;
/** Two values of one day stand this far apart, and value labels at least this far. */
const SAME_DAY_SPREAD = 22;
const LABEL_GAP = 14;
/** Today's label stands at least this far from the first and last day labels, or is not shown. */
const TODAY_LABEL_GAP = 12;
/** Day labels sit this far above the chart's bottom edge. */
const DAY_LABEL_LIFT = 6;
/** Room inside the axes: the first and last dots stand clear of the value axis and the edge. */
const BREATHING = { x: 24, y: 12 };

/** The small copy beside a list row. */
const SPARK_BOX: RunChartBox = { width: 72, height: 24, inset: { top: 3, right: 3, bottom: 3, left: 3 }, sameDaySpread: 3 };

const INK = {
  axis: 'var(--color-divider)',
  line: 'var(--color-text-secondary)',
  target: 'var(--color-text-tertiary)',
  faint: 'var(--color-text-quaternary)',
  ground: 'var(--color-canvas)',
  glyph: 'var(--color-text-secondary)',
  selected: 'var(--color-text-primary)',
  differs: 'var(--color-organization-tension)',
} as const;

const linePath = (segment: ReadonlyArray<{ x: number; y: number }>) =>
  segment.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');

/** The sign the folder draws where accounts differ: `≠` in a ring. */
function DiffersSign({ x, y }: { x: number; y: number }) {
  return (
    <g data-testid="measure-chart-differs" transform={`translate(${x} ${y})`} stroke={INK.differs} fill="none" strokeWidth={1} strokeLinecap="round">
      <circle r={6} fill={INK.ground} />
      <path d="M-2.5 -1.5h5M-2.5 1.5h5M-1.5 3.5l3 -7" />
    </g>
  );
}

/** A measure's readings drawn small: the line, the target and nothing to read. */
export function SparkChart({ measure, today }: { measure: OrganizationMeasure; today: string }) {
  const chart = runChartGeometry(measure, today, SPARK_BOX);
  return (
    <svg aria-hidden data-testid="measure-spark" width={SPARK_BOX.width} height={SPARK_BOX.height} className="flex-none overflow-visible">
      {chart.target ? (
        <line x1={chart.target.x1} x2={chart.target.x2} y1={chart.target.y} y2={chart.target.y} stroke={INK.faint} strokeWidth={1} strokeDasharray="2 2" />
      ) : null}
      {chart.segments.map((segment, index) => (
        <path key={index} d={linePath(segment)} fill="none" stroke={INK.target} strokeWidth={1.25} strokeLinejoin="round" strokeLinecap="round" />
      ))}
      {chart.dots.map((dot) => (
        <circle key={dot.index} cx={dot.x} cy={dot.y} r={dot.index === measure.readings.length - 1 ? 2 : 1.25} fill={INK.line} />
      ))}
    </svg>
  );
}

/** The size the chart's box has, kept as the box resizes. */
function useBoxSize() {
  const ref = useRef<HTMLElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    const { width, height } = box.getBoundingClientRect();
    setSize({ width, height });
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry?.contentRect.width ?? 0, height: entry?.contentRect.height ?? 0 }));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

export interface RunChartWords {
  /** A `YYYY-MM-DD` day, short, for the time axis. */
  day: (stamp: string) => string;
  number: (value: number) => string;
  baseline: string;
  today: string;
}

/**
 * The run chart: time across, value up; each reading a dot in its basis mark, the baseline ringed;
 * the target a level line ending in a tick at its judged day; a change of definition a break.
 * The line draws once from the baseline to the latest value each time a measure is shown, keyed by
 * `drawKey`; nothing moves at rest. A press on a dot opens that reading. It grows into the
 * height its column leaves it, between its two bounds.
 */
export function RunChart({ measure, today, drawKey, selected, onPress, words, label }: {
  measure: OrganizationMeasure;
  today: string;
  drawKey: string;
  selected: number | null;
  onPress: (index: number) => void;
  words: RunChartWords;
  label: string;
}) {
  const { ref, width, height: boxHeight } = useBoxSize();
  const height = Math.max(CHART_MIN_HEIGHT, boxHeight);
  const chart = width > 0
    ? runChartGeometry(measure, today, { width, height, inset: FULL_INSET, sameDaySpread: SAME_DAY_SPREAD, breathing: BREATHING }, LABEL_GAP)
    : null;
  return (
    <figure
      ref={ref}
      aria-label={label}
      data-testid="measure-chart"
      className="relative m-0 w-full min-w-0 flex-1"
      style={{ minHeight: CHART_MIN_HEIGHT, maxHeight: CHART_MAX_HEIGHT }}
    >
      {chart ? (
        <>
          <ChartGround chart={chart} measure={measure} width={width} height={height} words={words} />
          <svg
            key={drawKey}
            aria-hidden
            data-testid="measure-chart-line"
            data-segments={chart.segments.length}
            width={width}
            height={height}
            className="motion-progress-reveal absolute inset-0 overflow-visible"
          >
            {strokesClearOfMarks(chart.segments, (index) => (measure.readings[index]?.baseline ? BASELINE_RING : DOT_RADIUS) + LINE_GAP).map((stroke, index) => (
              <line key={index} x1={stroke.x1} y1={stroke.y1} x2={stroke.x2} y2={stroke.y2} stroke={INK.line} strokeWidth={1.75} strokeLinecap="round" />
            ))}
          </svg>
          <ChartDots chart={chart} width={width} height={height} selected={selected} onPress={onPress} baselineWord={words.baseline} />
        </>
      ) : null}
    </figure>
  );
}

/** The rendered width of an SVG text, where the browser lays text out. */
const textWidth = (text: SVGTextElement | null) => text?.getComputedTextLength?.() ?? 0;

/** What stands behind the line: the axes, the target, the changes of definition, today and the labels. */
function ChartGround({ chart, measure, width, height, words }: {
  chart: RunChartGeometry;
  measure: OrganizationMeasure;
  width: number;
  height: number;
  words: RunChartWords;
}) {
  const { plot } = chart;
  const bound = measure.target?.bound === 'at_least' ? '≥' : '≤';
  const firstRef = useRef<SVGTextElement | null>(null);
  const lastRef = useRef<SVGTextElement | null>(null);
  const todayRef = useRef<SVGTextElement | null>(null);
  const [todayNamed, setTodayNamed] = useState(false);
  const firstDay = words.day(chart.dayRange.first);
  const lastDay = words.day(chart.dayRange.last);
  useLayoutEffect(() => {
    setTodayNamed(chart.today !== null && todayLabelFits(
      chart.today,
      textWidth(todayRef.current),
      { left: plot.left, right: plot.left + textWidth(firstRef.current) },
      { left: plot.right - textWidth(lastRef.current), right: plot.right },
      TODAY_LABEL_GAP,
    ));
  }, [chart.today, plot.left, plot.right, firstDay, lastDay, words.today]);
  const dayLabelY = height - DAY_LABEL_LIFT;
  return (
    <svg aria-hidden width={width} height={height} className="absolute inset-0 overflow-visible">
      <line x1={plot.left} x2={plot.right} y1={plot.bottom} y2={plot.bottom} stroke={INK.axis} strokeWidth={1} />
      <line x1={plot.left} x2={plot.left} y1={plot.top} y2={plot.bottom} stroke={INK.axis} strokeWidth={1} />
      {chart.breaks.map((x, index) => (
        <line key={index} data-testid="measure-chart-break" x1={x} x2={x} y1={plot.top} y2={plot.bottom} stroke={INK.faint} strokeWidth={1} strokeDasharray="3 3" />
      ))}
      {chart.target ? (
        <g data-testid="measure-chart-target" data-tick={chart.target.tick || undefined}>
          <line x1={chart.target.x1} x2={chart.target.x2} y1={chart.target.y} y2={chart.target.y} stroke={INK.target} strokeWidth={1.25} strokeDasharray="6 4" />
          {chart.target.tick ? (
            <line data-testid="measure-chart-judged" x1={chart.target.x2} x2={chart.target.x2} y1={chart.target.y - 6} y2={chart.target.y + 6} stroke={INK.target} strokeWidth={1.5} strokeLinecap="round" />
          ) : null}
        </g>
      ) : null}
      {chart.today !== null ? (
        <line data-testid="measure-chart-today" x1={chart.today} x2={chart.today} y1={plot.bottom} y2={plot.bottom + 6} stroke={INK.faint} strokeWidth={1.5} strokeLinecap="round" />
      ) : null}
      {chart.valueLabels.map((value) => (
        <g key={value.role}>
          <line x1={plot.left - 4} x2={plot.left} y1={value.y} y2={value.y} stroke={INK.axis} strokeWidth={1} />
          <text
            x={plot.left - 8}
            y={value.labelY}
            dy="0.35em"
            textAnchor="end"
            data-role={value.role}
            className={value.role === 'latest' ? 'fill-[color:var(--color-text-secondary)] text-label tabular-nums' : 'fill-[color:var(--color-text-tertiary)] text-label tabular-nums'}
          >
            {value.role === 'target' ? `${bound} ${words.number(value.value)}` : words.number(value.value)}
          </text>
        </g>
      ))}
      <text ref={firstRef} x={plot.left} y={dayLabelY} className="fill-[color:var(--color-text-tertiary)] text-label tabular-nums">
        {firstDay}
      </text>
      <text ref={lastRef} x={plot.right} y={dayLabelY} textAnchor="end" className="fill-[color:var(--color-text-tertiary)] text-label tabular-nums">
        {lastDay}
      </text>
      {chart.today !== null ? (
        <text
          ref={todayRef}
          x={chart.today}
          y={dayLabelY}
          textAnchor="middle"
          data-testid="measure-chart-today-label"
          data-named={todayNamed || undefined}
          visibility={todayNamed ? 'visible' : 'hidden'}
          className="fill-[color:var(--color-text-tertiary)] text-label"
        >
          {words.today}
        </text>
      ) : null}
    </svg>
  );
}

/** The readings' dots, each in its basis mark; pressing one opens it. Keyboard and screen readers reach them through the list of values. */
function ChartDots({ chart, width, height, selected, onPress, baselineWord }: {
  chart: RunChartGeometry;
  width: number;
  height: number;
  selected: number | null;
  onPress: (index: number) => void;
  baselineWord: string;
}) {
  const marks: ReactNode[] = [];
  for (const dot of chart.dots) {
    const Glyph = BASIS_ICON[dot.reading.basis] ?? BASIS_ICON.written;
    const labelAbove = dot.y - BASELINE_RING - LABEL_GAP > chart.plot.top - FULL_INSET.top;
    marks.push(
      <g
        key={dot.index}
        data-testid="measure-chart-dot"
        data-index={dot.index}
        data-basis={dot.reading.basis}
        data-baseline={dot.reading.baseline || undefined}
        transform={`translate(${dot.x.toFixed(2)} ${dot.y.toFixed(2)})`}
        onClick={() => onPress(dot.index)}
        className="cursor-pointer"
      >
        <circle r={PRESS_RADIUS} fill="transparent" />
        {dot.reading.baseline ? <circle r={BASELINE_RING} fill="none" stroke={INK.target} strokeWidth={1} /> : null}
        <circle r={DOT_RADIUS} fill={INK.ground} stroke={INK.target} strokeWidth={1} />
        {selected === dot.index ? <circle data-testid="measure-chart-selected" r={DOT_RADIUS} fill="none" stroke={INK.selected} strokeWidth={1.75} /> : null}
        <Glyph x={-BASIS_GLYPH / 2} y={-BASIS_GLYPH / 2} width={BASIS_GLYPH} height={BASIS_GLYPH} strokeWidth={1.75} color={selected === dot.index ? INK.selected : INK.glyph} />
        {dot.reading.baseline ? (
          <text y={labelAbove ? -(BASELINE_RING + 6) : BASELINE_RING + 14} textAnchor="middle" className="pointer-events-none fill-[color:var(--color-text-tertiary)] text-label">
            {baselineWord}
          </text>
        ) : null}
      </g>,
    );
  }
  return (
    <svg aria-hidden width={width} height={height} className="absolute inset-0 overflow-visible">
      {marks}
      {chart.differs.map((sign, index) => (
        <DiffersSign key={index} x={sign.x} y={sign.y - DOT_RADIUS - 10} />
      ))}
    </svg>
  );
}
