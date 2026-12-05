import type { KeyboardEvent, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { nextRowIndex } from '../model/today-layout';

/**
 * One row of a section: a button or a link, every row of a section one height, so two lines of its
 * longest text fit and a third is cut. The ring is inset, so neighbouring rows never overlap it.
 */
export const ROW = cn(
  'grid w-full min-w-0 items-center gap-x-3 rounded-chip px-2 text-left transition-colors',
  'hover:bg-[color:var(--color-overlay-1)]',
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
);

/** Text that may take two lines of its row and no more. */
export const TWO_LINES = 'min-w-0 line-clamp-2 break-words';

/** Rows walked by the arrow keys, Home and End; the focus moves and nothing else does. */
export function RowList({ label, children, className, testId }: { label: string; children: ReactNode; className?: string; testId?: string }) {
  const walk = (event: KeyboardEvent<HTMLUListElement>) => {
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row]')];
    const at = rows.findIndex((row) => row === document.activeElement);
    if (at < 0) return;
    const next = nextRowIndex(at, event.key, rows.length);
    if (next === null) return;
    event.preventDefault();
    rows[next]?.focus();
  };
  return (
    <ul aria-label={label} data-testid={testId} onKeyDown={walk} className={cn('flex min-w-0 flex-col', className)}>
      {children}
    </ul>
  );
}

/** One row's place in its list, with the rule under it. */
export function RowItem({ children }: { children: ReactNode }) {
  return <li className="min-w-0 border-b border-[color:var(--color-divider)] py-px last:border-b-0">{children}</li>;
}

/** A section's heading line: its name, a count where a count helps, and one quiet aside at the right. */
export function SectionHeading({ id, title, count, aside }: { id: string; title: string; count?: number; aside?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-4 pb-2">
      <h2 id={id} className="flex min-w-0 items-baseline gap-2 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {title}
        {count !== undefined ? <span className="font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span> : null}
      </h2>
      {aside ? <div className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{aside}</div> : null}
    </div>
  );
}

/** The small round number of a risk, in its own column. */
export function RiskNumber({ value }: { value: number }) {
  return (
    <span aria-hidden className="inline-flex size-4 flex-none items-center justify-center rounded-full border border-[color:var(--color-border-strong)] text-caption tabular-nums text-[color:var(--color-text-tertiary)]">
      {value}
    </span>
  );
}
