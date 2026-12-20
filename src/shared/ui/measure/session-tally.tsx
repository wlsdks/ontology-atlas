import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/** The most sessions a tally draws; past it the cells stop being countable at a glance. */
export const TALLY_MOST = 24;

/** Whether `count` of `total` sessions can be drawn as a tally: whole sessions, 1 to `TALLY_MOST` of them. */
export function sessionTallyFits(count: number | null, total: number | null): boolean {
  if (count === null || total === null || !Number.isInteger(count) || !Number.isInteger(total)) return false;
  return total >= 1 && total <= TALLY_MOST && count >= 0 && count <= total;
}

const CELL = 'block size-[var(--measure-tally-cell)] flex-none';

function Group({ label, count, over, children }: { label: ReactNode; count: number; over: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className={cn('text-label leading-label whitespace-nowrap', over ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]')}>
        {label}{' '}
        <b className={cn('font-[var(--font-weight-emphasis)] tabular-nums', over ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-primary)]')}>{count}</b>
      </span>
      <span aria-hidden className="flex gap-1">
        {children}
      </span>
    </div>
  );
}

/**
 * The session tally: one square per session, the sessions a finding counts first and in amber, the
 * rest after them hollow, each group under its label and number, and a caption saying what a cell is.
 * The cells are not the sessions themselves in any order; the labels carry the figures. Draws nothing
 * when the sessions do not fit (`sessionTallyFits`), so the caller says it in a sentence instead.
 */
export function SessionTally({
  count,
  total,
  overLabel,
  restLabel,
  caption,
  className,
}: {
  count: number;
  total: number;
  overLabel: ReactNode;
  restLabel: ReactNode;
  caption?: ReactNode;
  className?: string;
}) {
  if (!sessionTallyFits(count, total)) return null;
  const rest = total - count;
  return (
    <div data-session-tally={`${count}/${total}`} className={cn('flex min-w-0 flex-col', className)}>
      <div className="flex flex-wrap items-end gap-3">
        {count > 0 ? (
          <Group label={overLabel} count={count} over>
            {Array.from({ length: count }, (_, at) => (
              <i key={at} data-tally-cell="over" className={cn(CELL, 'bg-[color:var(--color-status-warning)]')} />
            ))}
          </Group>
        ) : null}
        {rest > 0 ? (
          <Group label={restLabel} count={rest} over={false}>
            {Array.from({ length: rest }, (_, at) => (
              <i key={at} data-tally-cell="rest" className={cn(CELL, 'bg-[color:var(--color-overlay-2)] shadow-[inset_0_0_0_1px_var(--color-border-strong)]')} />
            ))}
          </Group>
        ) : null}
      </div>
      {caption ? <p className="mt-2 break-keep text-label leading-label text-[color:var(--color-text-secondary)]">{caption}</p> : null}
    </div>
  );
}
