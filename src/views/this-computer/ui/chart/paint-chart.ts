import type { SessionHue } from '@/widgets/work-monitor';

import type { Unit } from '../../model/chart-choice';
import { DRAWN_FROM, type LoadRecord, type Moment, type TimeWindow } from '../../model/record';
import type { Paint } from './Drawing';

export const CHART_HEIGHT = 150;
/** Kept free over the highest value, for the words. */
const AIR = 14;
const AREA_ALPHA = 0.2;
const LINE = 2;
const BACK_ALPHA = 0.4;
/** A quiet computer is not drawn as a mountain. */
const LEAST_TOP: Record<Unit, number> = { cpu: 2, memory: 4 };

export const chartTop = (high: number, unit: Unit): number => Math.max(LEAST_TOP[unit], high * 1.12);
export const yOf = (top: number) => (value: number): number => CHART_HEIGHT - ((CHART_HEIGHT - AIR) * Math.min(value, top)) / top;

interface ChartDrawing {
  record: LoadRecord;
  window: TimeWindow;
  width: number;
  unit: Unit;
  top: number;
  /** In the order of each moment's parts. */
  hues: readonly SessionHue[];
  /** The part that stays while the others step back. */
  chosen: number | null;
}

/** What ran outside the sessions at the foot, and each session on it. O(moments x sessions). */
export const paintChart = ({ record, window, width, unit, top, hues, chosen }: ChartDrawing): Paint => (g, ink) => {
  const x = (atMs: number) => (width * (atMs - window.fromMs)) / (window.toMs - window.fromMs);
  const y = yOf(top);
  const colours = hues.map((hue) => ink(`--work-session-${hue ?? 'more'}`));
  const outside = ink('--work-part-unheld');
  const isBack = (part: number) => chosen !== null && chosen !== part;
  /** Unbroken from the first moment the session held anything to the last; none where it never held what is worth a line. */
  const line = (run: readonly Moment[], edge: readonly number[], part: number) => {
    if (!run.some(({ parts }) => parts[part]! > DRAWN_FROM[unit])) return;
    const from = run.findIndex(({ parts }) => parts[part]! > 0);
    const to = run.findLastIndex(({ parts }) => parts[part]! > 0);
    g.globalAlpha = isBack(part) ? BACK_ALPHA : 1;
    g.strokeStyle = colours[part]!;
    g.lineWidth = LINE;
    g.beginPath();
    for (let index = from; index <= to; index += 1) g.lineTo(x(run[index]!.atMs), y(edge[index]!));
    g.stroke();
  };
  for (const run of record.runs) {
    const edges: (readonly number[])[] = [];
    // Over each moment, the upper edge of what is stacked so far.
    let under = run.map(() => 0);
    const layer = (over: readonly number[], colour: string, alpha: number) => {
      g.globalAlpha = alpha;
      g.fillStyle = colour;
      g.beginPath();
      run.forEach(({ atMs }, index) => g.lineTo(x(atMs), y(over[index]!)));
      for (let index = run.length - 1; index >= 0; index -= 1) g.lineTo(x(run[index]!.atMs), y(under[index]!));
      g.closePath();
      g.fill();
    };
    const outsideOf = ({ value, parts }: Moment) => Math.max(0, value - parts.reduce((sum, part) => sum + part, 0));
    const foot = run.map(outsideOf);
    layer(foot, outside, 1);
    under = foot;
    colours.forEach((colour, part) => {
      const over = run.map(({ parts }, index) => under[index]! + parts[part]!);
      layer(over, colour, isBack(part) ? AREA_ALPHA * BACK_ALPHA : AREA_ALPHA);
      edges.push(over);
      under = over;
    });
    // Where a session holds next to nothing its line lies on the one below, which is drawn after it and so stays seen.
    for (let part = colours.length - 1; part >= 0; part -= 1) {
      if (part !== chosen) line(run, edges[part]!, part);
    }
    if (chosen !== null) line(run, edges[chosen]!, chosen);
  }
  g.globalAlpha = 1;
};
