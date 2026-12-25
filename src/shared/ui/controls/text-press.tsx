import type { ButtonHTMLAttributes } from 'react';

import { controlClass } from '@/shared/ui/control-class';

/** A press drawn as its words alone, for a row whose ink stands on the text edge: `lead` is the one to press. */
export function textPressClass({ lead = false, className = '' }: { lead?: boolean; className?: string } = {}): string {
  return controlClass({
    shape: 'link',
    size: 'lg',
    tone: lead ? 'strong' : 'secondary',
    hoverInk: 'strong',
    // The hit area is taller than the line it stands on, and the line keeps its height.
    className: `-my-0.5 shrink-0 whitespace-nowrap font-[var(--font-weight-signature)] ${className}`,
  });
}

export function TextPress({ lead, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { lead?: boolean }) {
  return <button type="button" {...props} className={textPressClass({ lead, className })} />;
}
