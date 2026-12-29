import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { CONTROL_PRESS_TRAVEL, CONTROL_TRANSITION } from '@/shared/ui/control-class';
import { Tooltip } from '@/shared/ui/hints/tooltip';

/**
 * The labelled chip tier of the chrome system, sharing `ChromeTile`'s surface.
 * Presentational. `compact` makes the label `sr-only` and narrows to the tile size; the `badge`
 * stays visible in both modes.
 */
export interface ChromeChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  icon?: ReactNode;
  badge?: ReactNode;
  kbd?: ReactNode;
  active?: boolean;
  compact?: boolean;
  className?: string;
}

const CHIP_CLASS =
  'inline-flex h-[var(--chrome-tile-size)] items-center justify-center gap-2 rounded-[var(--chrome-radius)] border border-[color:var(--chrome-border)] bg-[color:var(--chrome-surface)] px-3.5 text-body tracking-body text-[color:var(--color-text-tertiary)] shadow-[var(--chrome-shadow)] hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)] active:bg-[color:var(--chrome-active-surface)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-canvas)] [&>svg]:size-3.5 [&>svg]:shrink-0' +
  ` ${CONTROL_TRANSITION} ${CONTROL_PRESS_TRAVEL}`;

/**
 * A mode the map is in (a path, one realm), drawn on its title bar with its own exit: a segment's box
 * with the neutral ground that says it is on. `min-w-0` lets the label truncate in a crowded row.
 */
export const CHROME_STATUS_CHIP_CLASS =
  'topology-chrome-in flex h-[var(--control-h-sm)] min-w-0 max-w-full items-center gap-1.5 rounded-[var(--chrome-radius-inner)] bg-[color:var(--color-overlay-2)] px-2.5 text-body tracking-body text-[color:var(--color-text-secondary)]';

/** What cannot be pressed must not look pressable; the disabled idiom `Button` uses. */
const DISABLED_CLASS =
  'disabled:cursor-not-allowed disabled:opacity-55 disabled:shadow-none';

const ACTIVE_CLASS =
  'border-[color:var(--chrome-active-border)] bg-[color:var(--chrome-active-surface)] text-[color:var(--color-text-primary)]';

const COMPACT_CLASS = 'w-[var(--chrome-tile-size)] px-0';

export const ChromeChip = forwardRef<HTMLButtonElement, ChromeChipProps>(
  ({ icon, badge, kbd, active, compact, children, className, title, ...rest }, ref) => {
    const chip = (
    <button
      ref={ref}
      type="button"
      className={cn(
        CHIP_CLASS,
        DISABLED_CLASS,
        active && ACTIVE_CLASS,
        compact && COMPACT_CLASS,
        className,
      )}
      {...rest}
    >
      {icon}
      {children ? (
        // A hook for collapsing by width (`max-xl:[&_[data-chip-label]]:hidden`); hide the
        // visible label only on chips that carry an `aria-label`.
        <span data-chip-label className={cn('truncate', compact && 'sr-only')}>
          {children}
        </span>
      ) : null}
      {badge}
      {kbd ? (
        <span
          aria-hidden="true"
          data-chip-kbd
          className={cn(
            'ml-auto shrink-0 rounded-micro border border-[color:var(--color-border-soft)] px-1 py-0.5 font-mono text-caption uppercase tracking-[var(--tracking-caps-08)] text-[color:var(--color-text-quaternary)]',
            compact && 'hidden',
          )}
        >
          {kbd}
        </span>
      ) : null}
    </button>
    );
    // The styled tooltip shows at once and on keyboard focus, where a native `title` waits and is unstyled.
    return title ? <Tooltip content={title} side="bottom">{chip}</Tooltip> : chip;
  },
);
ChromeChip.displayName = 'ChromeChip';
