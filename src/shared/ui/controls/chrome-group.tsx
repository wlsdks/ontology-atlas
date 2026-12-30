import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { CONTROL_DISABLED_CLASS, CONTROL_PRESS_TRAVEL, CONTROL_TRANSITION, waitingClass } from '@/shared/ui/control-class';
import { Tooltip } from '@/shared/ui/hints/tooltip';

/**
 * One job's controls on one chrome surface: a `--chrome-tile-size` bar whose children are
 * `ChromeSegment`s at `--control-h-sm`, held `--chrome-group-inset` from its border, with an
 * optional `ChromeDivider` between kinds. Segments carry state; the group never does.
 * `relative`, so a popover a segment opens can hang from the group's edge; `data-chrome-group`
 * (the caller names the job) is the band such a popover measures.
 */
const GROUP_CLASS =
  'relative inline-flex h-[var(--chrome-tile-size)] shrink-0 items-center whitespace-nowrap rounded-[var(--chrome-radius)] border border-[color:var(--chrome-border)] bg-[color:var(--chrome-surface)] px-[var(--chrome-group-inset)] shadow-[var(--chrome-shadow)]';

/** The same group on a title bar, which is its surface: no box of its own. */
export const CHROME_GROUP_ON_BAR = 'h-[var(--control-h-sm)] border-0 bg-transparent px-0 shadow-none' as const;

/** One door alone on a title bar: outlined as the bar's own buttons are, on the bar's ground. */
export const CHROME_DOOR_ON_BAR = 'bg-transparent shadow-none' as const;

export const ChromeGroup = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...rest }, ref) => (
    <div ref={ref} role="group" data-chrome-group="" className={cn(GROUP_CLASS, className)} {...rest} />
  ),
);
ChromeGroup.displayName = 'ChromeGroup';

/** The 1×16 hairline between two kinds of segment, spaced by the group's own inset. */
export function ChromeDivider({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-chrome-divider=""
      className={cn('mx-[var(--chrome-group-inset)] h-4 w-px shrink-0 bg-[color:var(--color-divider)]', className)}
    />
  );
}

/** A key a segment already answers to, drawn as a cap after its label. */
export function ChromeKbd({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      data-chip-kbd=""
      className="inline-flex h-[18px] shrink-0 items-center rounded-micro border border-[color:var(--color-border-soft)] px-[5px] font-mono text-caption text-[color:var(--color-text-quaternary)]"
    >
      {children}
    </span>
  );
}

export interface ChromeSegmentProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  icon?: ReactNode;
  /** A count or value after the label; stays visible when the label folds. */
  badge?: ReactNode;
  kbd?: ReactNode;
  /** On or open: the neutral active surface with its 1px inset ring. */
  active?: boolean;
  /** `secondary` ink names what the bar is about (the folder, the agent); the rest rest at tertiary. */
  tone?: 'tertiary' | 'secondary';
  /** A field-shaped segment (search): its own fill and hairline inside the group. */
  field?: boolean;
  /** There is something to do here (commits to pull): primary ink on a neutral ground. `active` is on or open. */
  emphasis?: boolean;
  /**
   * Cannot act now, and says why when pressed: sets `aria-disabled`, keeps focus, and wins over
   * `emphasis` and `active`. The press still arrives; the caller answers it.
   */
  waiting?: boolean;
  className?: string;
}

const SEGMENT_CLASS =
  'inline-flex h-[var(--control-h-sm)] min-w-0 shrink-0 items-center gap-1.5 rounded-[var(--chrome-radius-inner)] px-2.5 text-body tracking-body hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)] active:bg-[color:var(--chrome-active-surface)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-canvas)] [&>svg]:size-3.5 [&>svg]:shrink-0' +
  ` ${CONTROL_TRANSITION} ${CONTROL_PRESS_TRAVEL}`;

/** The value layer's disabled idiom; the press surface stands down with the hover. */
const DISABLED_CLASS = `${CONTROL_DISABLED_CLASS} disabled:active:bg-inherit`;

const ACTIVE_CLASS =
  'bg-[color:var(--chrome-active-surface)] text-[color:var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--chrome-active-border)] hover:bg-[color:var(--chrome-active-surface)]';

const FIELD_CLASS =
  'bg-[color:var(--color-overlay-1)] shadow-[inset_0_0_0_1px_var(--color-border-soft)]';

/** `overlay-3` is the top of the neutral ladder, so hover keeps it instead of falling a step. */
const EMPHASIS_CLASS =
  'bg-[color:var(--color-overlay-3)] font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] hover:bg-[color:var(--color-overlay-3)]';

export const ChromeSegment = forwardRef<HTMLButtonElement, ChromeSegmentProps>(
  ({ icon, badge, kbd, active, tone = 'tertiary', field, emphasis, waiting, children, className, title, 'aria-label': ariaLabel, ...rest }, ref) => {
    const look = cn(
      SEGMENT_CLASS,
      DISABLED_CLASS,
      tone === 'secondary' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]',
      field && FIELD_CLASS,
      emphasis && !waiting && EMPHASIS_CLASS,
      active && ACTIVE_CLASS,
    );
    const segment = (
      <button
        ref={ref}
        type="button"
        data-chrome-segment=""
        className={cn(waiting ? waitingClass(look) : look, className)}
        // A spoken name holds every word the segment shows, its shortcut included (WCAG 2.5.3).
        aria-label={ariaLabel && kbd ? `${ariaLabel} ${kbd}` : ariaLabel}
        {...rest}
        aria-disabled={waiting || rest['aria-disabled']}
      >
        {icon}
        {children ? (
          <span data-chip-label="" className="min-w-0 truncate">
            {children}
          </span>
        ) : null}
        {badge}
        {/* A flex row draws no space; it keeps the label and the shortcut two words when read. */}
        {kbd ? ' ' : null}
        {kbd ? <ChromeKbd>{kbd}</ChromeKbd> : null}
      </button>
    );
    return title ? <Tooltip content={title} side="bottom">{segment}</Tooltip> : segment;
  },
);
ChromeSegment.displayName = 'ChromeSegment';

/** The inline count a segment carries while on: 18px, the utility lane's count tokens. */
export const CHROME_SEGMENT_COUNT_CLASS =
  'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[color:var(--topology-utility-lane-count-surface)] px-[5px] font-mono text-label tabular-nums text-[color:var(--topology-utility-lane-count-text)]';
