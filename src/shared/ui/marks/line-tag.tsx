import { cn } from '@/shared/lib/cn';

/** The number of a line, the same mark in every list, the picture and the parts; grey where the map has no line for it. A voice hears it in the row's name. */
export function LineTag({ number, isFilled = false, isUndrawn = false, className }: { number: number; isFilled?: boolean; isUndrawn?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      data-line-tag={number}
      className={cn(
        'inline-grid size-4 flex-none place-items-center rounded-[var(--radius-micro)] border-[1.5px] text-label font-[var(--font-weight-strong)] leading-display-tight tabular-nums transition-[background-color,color,opacity]',
        isUndrawn ? 'border-[color:var(--color-text-tertiary)]' : 'border-[color:var(--color-status-warning)]',
        isFilled ? cn('text-[color:var(--color-text-on-accent)]', isUndrawn ? 'bg-[color:var(--color-text-tertiary)]' : 'bg-[color:var(--color-status-warning)]')
          : isUndrawn ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-status-warning)]',
        className,
      )}
    >
      {number}
    </span>
  );
}
