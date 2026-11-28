import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { CONTROL_PRESS_TRAVEL, CONTROL_TRANSITION } from '@/shared/ui/control-class';
import { Tooltip } from '@/shared/ui/hints/tooltip';

/**
 * The square icon button of the chrome system. Presentational; it enforces the `--chrome-*`
 * tokens and a required name. Chrome surfaces use it
 * rather than rebuilding one inline (docs/DESIGN-SYSTEM.md, chrome grammar).
 */
interface ChromeTileBaseProps {
  icon: ReactNode;
  title: string;
  /**
   * Opts in to the group-revealed label: the tile grows into a labelled chip while
   * a `.chrome-rail` ancestor is hovered or focused (`app/globals.css`). The label is then the
   * accessible name, because a name that differs from the visible word fails WCAG 2.5.3; the
   * native `title` is dropped so no tooltip repeats it (`.claude/rules/design.md`).
   */
  label?: string;
  'aria-label'?: string;
  /** Shown by an indigo border only, never a second colour. */
  active?: boolean;
  className?: string;
}

export interface ChromeTileProps
  extends ChromeTileBaseProps,
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'className'> {}

/**
 * Kept apart from the labelled shape: `size-[…]` pins width and height, so a labelled tile
 * swaps the width half for `min-w` plus padding and tailwind-merge never chooses between them.
 * The `- 1px` in the padding is the tile's own border (width is shrink-to-fit).
 */
const TILE_CLASS =
  'inline-flex size-[var(--chrome-tile-size)] shrink-0 items-center justify-center rounded-[var(--chrome-radius)] border border-[color:var(--chrome-border)] bg-[color:var(--chrome-surface)] text-[color:var(--color-text-tertiary)] shadow-[var(--chrome-shadow)] hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-canvas)] [&>svg]:size-[var(--chrome-icon)]' +
  ` ${CONTROL_TRANSITION} ${CONTROL_PRESS_TRAVEL}`;

/**
 * What cannot be pressed must not look pressable; same values as `ChromeChip`
 * (`tests/contract/controls/disabled-affordance.contract.test.ts`).
 */
const DISABLED_CLASS =
  'disabled:cursor-not-allowed disabled:opacity-55 disabled:shadow-none disabled:hover:border-[color:var(--chrome-border)] disabled:hover:bg-[color:var(--chrome-surface)] disabled:hover:text-[color:var(--color-text-tertiary)]';

/**
 * The `chrome-tile-labelled` class hooks the expanded width, which lives
 * beside `--chrome-tile-expanded-min` in `app/globals.css` because `.chrome-rail` is a plain
 * class, not a Tailwind `group`.
 */
const LABELLED_TILE_CLASS = TILE_CLASS.replace(
  'size-[var(--chrome-tile-size)]',
  'chrome-tile-labelled h-[var(--chrome-tile-size)] min-w-[var(--chrome-tile-size)] px-[calc((var(--chrome-tile-size)-var(--chrome-icon))/2-1px)] text-body tracking-body',
);

const ACTIVE_CLASS =
  'border-[color:var(--chrome-active-border)] text-[color:var(--color-text-primary)]';

export const ChromeTile = forwardRef<HTMLButtonElement, ChromeTileProps>(
  ({ icon, title, label, active, className, 'aria-label': ariaLabelProp, ...rest }, ref) => {
    const ariaLabel = ariaLabelProp ?? title;
    const resolvedClassName = cn(
      label ? LABELLED_TILE_CLASS : TILE_CLASS,
      DISABLED_CLASS,
      active && ACTIVE_CLASS,
      className,
    );
    // A labelled tile already names itself; an empty title means the caller wraps its own tooltip.
    const withTooltip = (tile: React.ReactElement) =>
      label || !title ? tile : <Tooltip content={title} side="bottom">{tile}</Tooltip>;
    const content = label ? (
      <>
        {icon}
        <span className="chrome-tile-label">{label}</span>
      </>
    ) : (
      icon
    );

    return withTooltip(
      <button
        ref={ref}
        type="button"
        aria-label={label ? undefined : ariaLabel}
        className={resolvedClassName}
        {...rest}
      >
        {content}
      </button>,
    );
  },
);
ChromeTile.displayName = 'ChromeTile';
