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
  for (const run of record.runs) {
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
      const isBack = chosen !== null && chosen !== part;
      layer(over, colour, isBack ? AREA_ALPHA * BACK_ALPHA : AREA_ALPHA);
      g.globalAlpha = isBack ? BACK_ALPHA : 1;
      g.strokeStyle = colour;
      g.lineWidth = LINE;
      g.beginPath();
      let isDrawing = false;
      run.forEach(({ atMs, parts }, index) => {
        const holds = parts[part]! > DRAWN_FROM[unit];
        if (holds) g[isDrawing ? 'lineTo' : 'moveTo'](x(atMs), y(over[index]!));
        isDrawing = holds;
      });
      g.stroke();
      under = over;
    });
  }
  g.globalAlpha = 1;
};
