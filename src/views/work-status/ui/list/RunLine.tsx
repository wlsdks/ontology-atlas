import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/**
 * One line of a Running row, laid on the row's grid: the lane number in the gutter past the
 * clock, one time right-aligned in the time column, then the words. `top` is from the row's top.
 */
export function RunLine({ top, lane, time, children, testId, className }: {
  top: number;
  lane?: ReactNode;
  time?: ReactNode;
  children?: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <div
      data-testid={testId}
      className={cn(
        'absolute right-5 grid h-5 grid-cols-[var(--work-run-figure-gutter)_var(--work-run-time-col)_16px_minmax(0,1fr)] items-center text-body leading-body',
        className,
      )}
      style={{ top, left: 'calc(16px + var(--work-run-figure-w))' }}
    >
      <span aria-hidden className="whitespace-nowrap pl-1.5 tabular-nums text-[color:var(--color-text-tertiary)]">{lane}</span>
      <span className="min-w-0">{time}</span>
      <span />
      <div className="flex min-w-0 items-center gap-3">{children}</div>
    </div>
  );
}
