import { cn } from '@/shared/lib/cn';

import type { SessionHue } from '../model/monitor-view';

const COLOUR_OF_HUE: Record<NonNullable<SessionHue>, string> = {
  1: 'var(--work-session-1)',
  2: 'var(--work-session-2)',
  3: 'var(--work-session-3)',
  4: 'var(--work-session-4)',
  5: 'var(--work-session-5)',
};

/** A session's number on its colour, the same on every tab. `inverted` stands inside an area already in that colour. */
export function SessionTile({ number, hue, size = 18, inverted = false }: { number: number; hue: SessionHue; size?: 16 | 18 | 20 | 24; inverted?: boolean }) {
  const colour = hue === null ? 'var(--work-session-more)' : COLOUR_OF_HUE[hue];
  return (
    <span
      data-session-number={number}
      className={cn('inline-grid shrink-0 place-items-center rounded-chip text-label font-[var(--font-weight-strong)] tabular-nums', size === 24 ? 'size-6 text-body' : size === 20 ? 'size-5' : size === 16 ? 'size-4' : 'size-4.5')}
      style={inverted ? { color: colour, background: 'var(--color-canvas)' } : { color: 'var(--color-panel)', background: colour }}
    >
      {number}
    </span>
  );
}
