import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/cn';
import { CONTROL_PRESS_TRAVEL, CONTROL_TRANSITION, waitingClass } from '@/shared/ui/control-class';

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
    'disabled:cursor-not-allowed disabled:opacity-55 disabled:shadow-none',
  ].join(' '),
  {
    variants: {
      variant: {
        // Resting controls get inset material; drop shadows belong to floating things,
        // so `primary` wins attention by its filled plane. The ink is `--color-text-on-accent`
        // because `--color-text-primary` on filled indigo falls under WCAG AA.
        primary:
          'bg-[color:var(--color-indigo-brand)] text-[color:var(--color-text-on-accent)] shadow-[inset_0_1px_0_var(--color-border-strong)] hover:border-[color:var(--color-indigo-pale-a28)] hover:bg-[color:var(--color-indigo-brand-hover)] active:shadow-[inset_0_1px_0_var(--color-divider),var(--shadow-control-press)]',
        ghost:
          'bg-transparent text-[color:var(--color-text-primary)] hover:border-[color:var(--color-border-soft)] hover:bg-[color:var(--color-overlay-2)] active:bg-[color:var(--color-border-soft)] active:shadow-[var(--shadow-control-press)]',
        outline:
          'border-[color:var(--color-overlay-3)] bg-[color:var(--color-overlay-1)] text-[color:var(--color-text-primary)] shadow-[inset_0_1px_0_var(--color-overlay-2)] hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)] active:bg-[color:var(--color-overlay-2)] active:shadow-[inset_0_1px_0_var(--color-overlay-2),var(--shadow-control-press)]',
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

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /**
   * Cannot act now, and says why when pressed: sets `aria-disabled` and keeps focus. The press
   * still arrives; the caller answers it.
   */
  waiting?: boolean;
}

/** Every variant that has a ground waits as one outlined box; `ghost` has none to keep. */
const WAITING_EDGE = 'border-[color:var(--color-overlay-3)]';

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, waiting, ...props }, ref) => {
    const look = buttonVariants({ variant, size });
    return (
      <button
        ref={ref}
        /*
         * Defaults to `type="button"` so it never submits a form by accident; the spread props
         * come after, so `type="submit"` still wins.
         */
        type="button"
        className={cn(waiting ? waitingClass(look) : look, waiting && variant !== 'ghost' && WAITING_EDGE, className)}
        {...props}
        aria-disabled={waiting || props['aria-disabled']}
      />
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };
