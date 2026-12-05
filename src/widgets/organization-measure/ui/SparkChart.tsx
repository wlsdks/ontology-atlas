import type { OrganizationMeasure } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { runChartGeometry, strokesClearOfMarks, type RunChartBox } from '../model/run-chart';

/** The small copy beside a row: Measures' list and a goal's measures in Organization. */
const SPARK_BOX: RunChartBox = { width: 72, height: 24, inset: { top: 3, right: 3, bottom: 3, left: 3 }, sameDaySpread: 3 };
/** A dot's radius, the latest one's, and the gap the line keeps from every dot. */
const DOT_RADIUS = 1.25;
const LATEST_RADIUS = 2;
const LINE_GAP = 1.5;

const INK = {
  line: 'var(--color-text-tertiary)',
  dot: 'var(--color-text-secondary)',
  target: 'var(--color-text-quaternary)',
} as const;

/**
 * A measure's readings drawn small: the line, stopping short of every dot as the full chart's
 * does, and the target as a dashed level; nothing to read.
 */
export function SparkChart({ measure, today }: { measure: OrganizationMeasure; today: string }) {
  const chart = runChartGeometry(measure, today, SPARK_BOX);
  const latest = measure.readings.length - 1;
  const radius = (index: number) => (index === latest ? LATEST_RADIUS : DOT_RADIUS);
  return (
    <svg aria-hidden data-testid="measure-spark" width={SPARK_BOX.width} height={SPARK_BOX.height} className="flex-none overflow-visible">
      {chart.target ? (
        <line x1={chart.target.x1} x2={chart.target.x2} y1={chart.target.y} y2={chart.target.y} stroke={INK.target} strokeWidth={1} strokeDasharray="2 2" />
      ) : null}
      {strokesClearOfMarks(chart.segments, (index) => radius(index) + LINE_GAP).map((stroke, index) => (
        <line key={index} x1={stroke.x1} y1={stroke.y1} x2={stroke.x2} y2={stroke.y2} stroke={INK.line} strokeWidth={1.25} strokeLinecap="round" />
      ))}
      {chart.dots.map((dot) => (
        <circle key={dot.index} cx={dot.x} cy={dot.y} r={radius(dot.index)} fill={INK.dot} />
      ))}
    </svg>
  );
}
