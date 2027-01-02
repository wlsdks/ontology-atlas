import { cn } from '@/shared/lib/cn';

import { BAR_PITCH_PX, BARS } from '../../../model/while-closed/time-axis';

const LEAST_PX = 6;
const MOST_PX = 24;
/** The last ones of an agent that still works. */
const NEWEST = 3;

/** When something was drawn in an agent's terminal, one bar for each stretch of the time, as tall as the share of it. */
export function ActivityBars({ bars, isWorking }: { bars: readonly number[]; isWorking: boolean }) {
  return (
    <span aria-hidden data-testid="while-closed-bars" className="flex h-6 flex-none items-end gap-1.5" style={{ width: bars.length * BAR_PITCH_PX }}>
      {bars.map((share, slot) => (
        <span
          key={slot}
          className={cn('w-1 flex-none rounded-full', isWorking && bars.length === BARS && slot >= BARS - NEWEST ? 'bg-[color:var(--terminal-blue)]' : 'bg-[color:var(--color-text-tertiary)] opacity-60')}
          style={{ height: share === 0 ? 0 : Math.round(LEAST_PX + share * (MOST_PX - LEAST_PX)) }}
        />
      ))}
    </span>
  );
}
