import { memo } from 'react';

import { BARS } from '../../../model/board/hour-bars';

const WIDTH = 168;
const HEIGHT = 20;
const STEP = WIDTH / BARS;
const THICK = 3.4;
/** The newest bars of an agent at work, which are still being filled. */
const NEWEST = 2;

const strokeOf = (bar: number | null, place: number): string => {
  if (bar === null) return '';
  const x = (place * STEP + STEP / 2).toFixed(1);
  const foot = HEIGHT - THICK / 2;
  return `M${x} ${foot}V${(foot - bar * (HEIGHT - THICK)).toFixed(1)}`;
};

interface HourBarsProps {
  /** As text, so a row whose hour stands as it stood draws nothing anew. */
  bars: string;
  works: boolean;
}

/** How much was done in each two minutes of the last hour: two strokes for all bars, so twenty rows cost forty shapes. */
export const HourBars = memo(function HourBars({ bars, works }: HourBarsProps) {
  const strokes = (JSON.parse(bars) as (number | null)[]).map(strokeOf);
  const from = works ? BARS - NEWEST : BARS;
  return (
    <svg aria-hidden data-testid="board-hour" width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} fill="none" strokeWidth={THICK} strokeLinecap="round" className="flex-none">
      <path d={strokes.slice(0, from).join('')} className="stroke-[color:var(--board-bar)]" />
      {works ? <path d={strokes.slice(from).join('')} className="stroke-[color:var(--terminal-blue)]" /> : null}
    </svg>
  );
});
