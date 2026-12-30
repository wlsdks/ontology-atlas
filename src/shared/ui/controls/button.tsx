import { forwardRef, useRef, type ButtonHTMLAttributes, type MouseEvent } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/cn';
import {
  CONTROL_DISABLED_CLASS,
  CONTROL_PRESS_TRAVEL,
  CONTROL_TRANSITION,
  PRIMARY_DISABLED_CLASS,
  waitingClass,
} from '@/shared/ui/control-class';
import { useBusyLabel } from './use-busy-label';

const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap',
    'font-[var(--font-weight-signature)]',
    'border border-transparent',
    'select-none',
    CONTROL_TRANSITION,
    'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-canvas)]',
    CONTROL_PRESS_TRAVEL,
    // Disabled keeps pointer events so hovering still answers "why won't this press".
    CONTROL_DISABLED_CLASS,
  ].join(' '),
  {
    variants: {
      variant: {
        // Resting controls get inset material; drop shadows belong to floating things,
        // so `primary` wins attention by its filled plane. The ink is `--color-text-on-accent`
        // because `--color-text-primary` on filled indigo falls under WCAG AA.
        primary:
          `bg-[color:var(--color-indigo-brand)] text-[color:var(--color-text-on-accent)] shadow-[inset_0_1px_0_var(--color-border-strong)] hover:border-[color:var(--color-indigo-pale-a28)] hover:bg-[color:var(--color-indigo-brand-hover)] active:shadow-[inset_0_1px_0_var(--color-divider),var(--shadow-control-press)] ${PRIMARY_DISABLED_CLASS}`,
        ghost:
          'bg-transparent text-[color:var(--color-text-primary)] hover:border-[color:var(--color-border-soft)] hover:bg-[color:var(--color-overlay-2)] active:bg-[color:var(--color-border-soft)] active:shadow-[var(--shadow-control-press)]',
        outline:
          'border-[color:var(--color-overlay-3)] bg-[color:var(--color-overlay-1)] text-[color:var(--color-text-primary)] shadow-[inset_0_1px_0_var(--color-overlay-2)] hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)] active:bg-[color:var(--color-overlay-2)] active:shadow-[inset_0_1px_0_var(--color-overlay-2),var(--shadow-control-press)]',
        /*
         * A press as a filled plane without an edge, where several stand on a raised surface: `outline`
         * there looks like the field beside it.
         */
        fill: 'border-0 bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)] hover:bg-[color:var(--color-border-strong)]',
        /*
         * For the confirm step of an irreversible action only, never for the button that asks.
         * Disabled wears `outline`'s plane and ink, because danger ink at `opacity-55` is
         * unreadable and a pending confirm has nothing left to warn about.
         */
        danger:
          'border-[color:var(--color-danger-a32)] bg-[color:var(--color-danger-a08)] text-[color:var(--color-danger-text)] hover:border-[color:var(--color-danger-a50)] hover:bg-[color:var(--color-danger-a12)] active:bg-[color:var(--color-danger-a12)] active:shadow-[var(--shadow-control-press)] disabled:border-[color:var(--color-overlay-3)] disabled:bg-[color:var(--color-overlay-1)] disabled:text-[color:var(--color-text-primary)]',
      },
      /*
       * Every size wears the chip radius and the type of its height, so a Button matches chips
       * and fields beside it; only content boxes wear their own radius.
       */
      size: {
        /** A press inside a heading or a row: a taller one outweighs the name beside it. */
        xs: 'h-7 px-3 rounded-chip text-body leading-caption',
        sm: 'h-8 px-3.5 rounded-chip text-body leading-caption',
        md: 'h-10 px-4.5 rounded-chip text-body-lg leading-caption',
        lg: 'h-11 px-6 rounded-chip text-body-lg leading-caption',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

/** A press on a busy button does nothing, so the button stops answering the pointer as pressable. */
const BUSY_CLASS = 'cursor-progress active:translate-none';
const BUSY_PRIMARY_CLASS =
  'hover:border-transparent hover:bg-[color:var(--color-indigo-brand)] active:shadow-[inset_0_1px_0_var(--color-border-strong)]';

/** Both labels share one cell, so the button is as wide as the wider one from the start. */
const LABEL_CLASS = 'col-start-1 row-start-1 inline-flex min-w-0 items-center justify-center gap-[inherit]';
/** The busy word at rest is drawn by CSS, so what the button reads as is only the word it shows. */
const HOLDS_WIDTH_CLASS = 'invisible col-start-1 row-start-1 h-0 overflow-hidden before:content-[attr(data-holds)]';

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /**
   * Cannot act now, and says why when pressed: sets `aria-disabled` and keeps focus. The press
   * still arrives; the caller answers it.
   */
  waiting?: boolean;
  /**
   * Doing what it was asked. Not disabled: it keeps its look, its place and the focus, and ignores
   * further presses, a form's submit included. Wins over `disabled` until the work and its label end.
   */
  busy?: boolean;
  /** What it says while `busy`, such as "Saving…"; pass it at rest too, since it holds the width. */
  busyLabel?: string;
}

/** Every variant that has a ground waits as one outlined box; `ghost` has none to keep. */
const WAITING_EDGE = 'border-[color:var(--color-overlay-3)]';

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, waiting, busy = false, busyLabel, disabled, onClick, children, ...props }, ref) => {
    const look = buttonVariants({ variant, size });
    const label = useRef<HTMLSpanElement>(null);
    const labelled = busyLabel !== undefined;
    // A button that loses its busy word mid-hold is another act by then, and is pressable at once.
    const saysBusy = useBusyLabel(busy && labelled, label, busyLabel) && labelled;
    const working = busy || saysBusy;
    const waits = waiting && !working;
    const ignorePress = (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
    };
    return (
      <button
        ref={ref}
        /*
         * Defaults to `type="button"` so it never submits a form by accident; the spread props
         * come after, so `type="submit"` still wins.
         */
        type="button"
        className={cn(
          waits ? waitingClass(look) : look,
          waits && variant !== 'ghost' && WAITING_EDGE,
          className,
          working && BUSY_CLASS,
          working && (variant ?? 'primary') === 'primary' && BUSY_PRIMARY_CLASS,
        )}
        {...props}
        aria-disabled={waiting || props['aria-disabled']}
        {...(working ? { 'aria-busy': true, 'aria-disabled': true } : null)}
        disabled={disabled && !working}
        onClick={working ? ignorePress : onClick}
      >
        {labelled ? (
          <span ref={label} className="grid min-w-0 gap-[inherit]">
            <span aria-hidden={saysBusy || undefined} className={cn(LABEL_CLASS, saysBusy && 'invisible')}>{children}</span>
            {saysBusy
              ? <span className={LABEL_CLASS}>{busyLabel}</span>
              : <span aria-hidden data-holds={busyLabel} className={HOLDS_WIDTH_CLASS} />}
          </span>
        ) : children}
      </button>
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };
