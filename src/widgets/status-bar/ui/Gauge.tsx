import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/** What is in use of one thing: its name, a short line that fills, and the figure. */
export function Gauge({ name, percent, needsPerson, children }: { name: ReactNode; percent: /** `null`: not known yet, and its place is kept. */ number | null; /** Amber stands only for what the person may want to act on. */ needsPerson: boolean; children?: ReactNode }) {
  return (
    <span className={cn('flex items-center gap-1.5', needsPerson && 'text-[color:var(--color-status-warning)]')}>
      <span>{name}</span>
      <span aria-hidden className="h-1 w-8 overflow-hidden rounded-full bg-[color:var(--color-overlay-3)]">
        <span className="block h-full origin-left rounded-full bg-current transition-transform duration-[var(--motion-base)] motion-reduce:transition-none" style={{ transform: `scaleX(${Math.min(100, percent ?? 0) / 100})` }} />
      </span>
      <span className={cn('min-w-[4.5ch] tabular-nums', !needsPerson && 'text-[color:var(--color-text-secondary)]')}>{percent === null ? '–' : `${percent}%`}</span>
      {children}
    </span>
  );
}
