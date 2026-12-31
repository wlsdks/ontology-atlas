import { cn } from '@/shared/lib/cn';
import { PAGE_TITLE } from '@/shared/ui/tokens/page-frame';

import type { PlaceNamed } from './use-relation-words';

export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
export const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
export const SECONDARY = 'text-[color:var(--color-text-secondary)]';
export const PRIMARY = 'text-[color:var(--color-text-primary)]';
/** A heading in what is opened. */
export const HEAD_IN_OPENED = 'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]';

/** The name of what is opened. It takes the focus where the row that opened it went away. */
export const OPENED_HEAD = cn(PAGE_TITLE, 'break-words text-title leading-title font-[var(--font-weight-strong)] outline-none');

/** The number of a line, the same mark in the list, the picture and the parts. A voice hears it in the row's name. */
export function LineTag({ number, isFilled = false, className }: { number: number; isFilled?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      data-line-tag={number}
      className={cn(
        'inline-grid size-4 flex-none place-items-center rounded-[var(--radius-micro)] border-[1.5px] border-[color:var(--color-status-warning)] text-label font-[var(--font-weight-strong)] leading-display-tight tabular-nums transition-[background-color,color,opacity]',
        isFilled ? 'bg-[color:var(--color-status-warning)] text-[color:var(--color-text-on-accent)]' : 'text-[color:var(--color-status-warning)]',
        className,
      )}
    >
      {number}
    </span>
  );
}

/**
 * A place on one line. Of a folder that does not fit the end is kept; one that would then read as another has a short
 * name, which begins with what differs.
 */
export function PlaceName({ name: { text, isPath, short }, className, pathClassName }: { name: PlaceNamed; className?: string; pathClassName?: string }) {
  if (!isPath) return <span title={text} className={cn('min-w-0 truncate', className)}>{text}</span>;
  if (short !== undefined) return <span title={text} className={cn('min-w-0 truncate font-mono font-normal', className, pathClassName)}><span aria-hidden>{short}</span><span className="sr-only">{text}</span></span>;
  return <span title={text} className={cn('min-w-0 truncate text-left font-mono font-normal [direction:rtl]', className, pathClassName)}><bdi>{text}</bdi></span>;
}
