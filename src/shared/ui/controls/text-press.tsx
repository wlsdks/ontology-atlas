import type { ButtonHTMLAttributes, Ref } from 'react';

import { controlClass } from '@/shared/ui/control-class';

/** The focus of what has no padding of its own: outside its words, where a ring inside would run through the letters. */
export const TEXT_EDGE_FOCUS =
  'focus-visible:ring-0 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--color-indigo-focus-ring)]';

/** A press drawn as its words alone, for a row whose ink stands on the text edge: `lead` is the one to press. */
export function textPressClass({ lead = false, className = '' }: { lead?: boolean; className?: string } = {}): string {
  return controlClass({
    shape: 'link',
    size: 'lg',
    tone: lead ? 'strong' : 'secondary',
    hoverInk: 'strong',
    // The hit area is taller than the line it stands on, and the line keeps its height.
    className: `-my-0.5 shrink-0 whitespace-nowrap font-[var(--font-weight-signature)] ${TEXT_EDGE_FOCUS} ${className}`,
  });
}

export interface TextPressProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  lead?: boolean;
  /** Doing what it was asked, as `Button`'s: it keeps the focus, which WebKit takes from a disabled button, and ignores presses. */
  busy?: boolean;
}

export function TextPress({ lead, busy = false, className = '', disabled, onClick, ...props }: TextPressProps) {
  return (
    <button
      type="button"
      {...props}
      {...(busy ? { 'aria-busy': true, 'aria-disabled': true } : null)}
      disabled={disabled && !busy}
      onClick={busy ? undefined : onClick}
      className={textPressClass({ lead, className: busy ? `${className} cursor-progress` : className })}
    />
  );
}
