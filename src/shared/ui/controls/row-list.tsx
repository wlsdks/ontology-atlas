import type { KeyboardEvent, MouseEvent, ReactNode, Ref } from 'react';

import { cn } from '@/shared/lib/cn';
import { focusWithoutTooltip } from '@/shared/lib/focus-intent/focus-without-tooltip';
import { nextRowIndex } from '@/shared/lib/list-rows/next-row-index';

/**
 * One row of a section: a button or a link, every row of a section one height, so two lines of its
 * longest text fit and a third is cut. The ring is inset, so neighbouring rows never overlap it.
 */
export const ROW = cn(
  'grid w-full min-w-0 items-center gap-x-3 rounded-chip px-2 text-left transition-colors',
  'hover:bg-[color:var(--color-overlay-1)]',
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
);

/** On what holds several lists that are read as one: the keys walk from the end of one into the next. */
export const ONE_WALK = { 'data-one-walk': '' } as const;

/** WebKit gives a pressed button no focus, and the keys would then walk nothing. */
const focusPressed = ({ target }: MouseEvent) => {
  const row = target instanceof Element ? target.closest<HTMLElement>('[data-row]') : null;
  if (row && !row.contains(document.activeElement)) focusWithoutTooltip(row, { preventScroll: true });
};

/** Rows walked by the arrow keys, Home and End, from the one that was pressed too. The focus moves; what else a walk does, `onWalk` says. */
export function RowList({ label, children, className, testId, onWalk, ref }: {
  label: string;
  children: ReactNode;
  className?: string;
  testId?: string;
  /** The row the keys came to, for a list whose walk opens what it comes to. */
  onWalk?: (row: HTMLElement) => void;
  ref?: Ref<HTMLUListElement>;
}) {
  const walk = (event: KeyboardEvent<HTMLUListElement>) => {
    const rows = [...(event.currentTarget.closest('[data-one-walk]') ?? event.currentTarget).querySelectorAll<HTMLElement>('[data-row]')];
    const at = rows.findIndex((row) => row === document.activeElement);
    if (at < 0) return;
    const next = nextRowIndex(at, event.key, rows.length);
    if (next === null) return;
    event.preventDefault();
    const row = rows[next]!;
    row.focus();
    if (next !== at) onWalk?.(row);
  };
  return (
    <ul ref={ref} aria-label={label} data-testid={testId} onClickCapture={focusPressed} onKeyDown={walk} className={cn('flex min-w-0 flex-col', className)}>
      {children}
    </ul>
  );
}

/** One row's place in its list, with the rule under it. */
export function RowItem({ children }: { children: ReactNode }) {
  return <li className="min-w-0 border-b border-[color:var(--color-divider)] py-px last:border-b-0">{children}</li>;
}
