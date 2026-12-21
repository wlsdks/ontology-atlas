import { forwardRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { X } from 'lucide-react';

import { cn } from '@/shared/lib/cn';

import { controlClass } from '../control-class';
import { ICON_SIZE } from '../tokens/icon-size';

/** The longest value a pill shows whole, in code points; the rest is in its title and name. */
export const FILTER_PILL_VALUE_MAX = 16;

/** `value` cut to `FILTER_PILL_VALUE_MAX` code points with an ellipsis, so Hangul cuts on a character. */
export function cutFilterValue(value: string): string {
  const points = [...value];
  return points.length <= FILTER_PILL_VALUE_MAX ? value : `${points.slice(0, FILTER_PILL_VALUE_MAX).join('')}…`;
}

export interface FilterPillProps {
  /** The filter's name: "Domain". */
  label: string;
  /** The applied value, whole; the pill cuts it. Absent, the pill is idle. */
  value?: string;
  /** Said after the cut value and never cut itself ("· Used by"). */
  suffix?: string;
  /** What an idle pill says after its label, never cut ("select on map"). */
  hint?: string;
  /** The open button's accessible name: "Review: Needs a decision". */
  name: string;
  /** The remove target's accessible name; shown only with a value. */
  removeLabel?: string;
  open: boolean;
  tabIndex: number;
  onOpen: () => void;
  onRemove?: () => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  onFocus?: () => void;
  filterKey?: string;
}

/**
 * A filter as one pill: its name, then its value and a remove target once applied
 * (`docs/specs/2026-12-21-search-narrowing.md`). The `controlClass` pill at `md`, with no chevron;
 * the open button says collapsed or expanded. The ref is the open button, the row's roving stop.
 */
export const FilterPill = forwardRef<HTMLButtonElement, FilterPillProps>(function FilterPill(
  { label, value, suffix, hint, name, removeLabel, open, tabIndex, onOpen, onRemove, onKeyDown, onFocus, filterKey },
  ref,
) {
  const active = value !== undefined;
  const cut = active ? cutFilterValue(value) : '';
  return (
    <span
      data-filter-pill={filterKey}
      data-filter-pill-state={active ? 'active' : open ? 'open' : 'idle'}
      className={controlClass({
        shape: 'pill',
        size: 'md',
        active,
        hoverSurface: 'lift',
        hoverBorder: 'strong',
        className: cn(
          'shrink-0 gap-1 whitespace-nowrap',
          'has-[[data-filter-pill-open]:focus-visible]:ring-2 has-[[data-filter-pill-open]:focus-visible]:ring-inset has-[[data-filter-pill-open]:focus-visible]:ring-[color:var(--color-indigo-focus-ring)]',
          active && 'pr-1',
          !active && 'text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]',
          open && !active && 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-primary)]',
        ),
      })}
    >
      <button
        ref={ref}
        type="button"
        data-filter-pill-open=""
        aria-expanded={open}
        aria-label={name}
        title={active && cut !== value ? name : undefined}
        tabIndex={tabIndex}
        onClick={onOpen}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        className="inline-flex min-w-0 items-center gap-1 focus-visible:text-[color:var(--color-text-primary)] focus-visible:outline-hidden"
      >
        <span className={active || hint ? 'text-[color:var(--color-text-tertiary)]' : undefined}>
          {active || hint ? `${label}:` : label}
        </span>
        {active ? (
          <span className="font-normal text-[color:var(--color-text-primary)]">
            {cut}
            {suffix ? ` ${suffix}` : null}
          </span>
        ) : hint ? (
          <span className="font-normal">{hint}</span>
        ) : null}
      </button>
      {active && onRemove ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={removeLabel}
          title={removeLabel}
          data-filter-pill-remove=""
          onClick={onRemove}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[color:var(--color-text-tertiary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
        >
          <X size={ICON_SIZE.sm} strokeWidth={1.4} aria-hidden />
        </button>
      ) : null}
    </span>
  );
});
