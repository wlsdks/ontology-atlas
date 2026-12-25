import type { ButtonHTMLAttributes } from 'react';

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

export function TextPress({ lead, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { lead?: boolean }) {
  return <button type="button" {...props} className={textPressClass({ lead, className })} />;
}
