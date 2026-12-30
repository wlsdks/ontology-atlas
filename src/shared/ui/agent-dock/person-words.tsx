import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/**
 * What the person said, in a box of its own as wide as the words and at most as far as the other boxes reach, `me` at its left: the one
 * filled thing in a conversation whose other lines are the agent's. A short request is its title, a longer one a text to read.
 */
export function PersonWords({ className, me, isTitle, pictures = null, children, ...props }: HTMLAttributes<HTMLDivElement> & { me: string; isTitle: boolean; pictures?: ReactNode }) {
  return (
    <div className="-mr-4 grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2">
      <span className={cn('whitespace-nowrap pt-1.5 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', isTitle ? 'leading-title' : 'leading-prose')}>{me}</span>
      <div
        {...props}
        className={cn(
          'flex w-fit max-w-full select-text flex-col gap-2.5 whitespace-pre-wrap break-keep text-pretty rounded-card bg-[color:var(--color-overlay-3)] px-3.5 py-1.5 text-[color:var(--color-text-primary)] wrap-anywhere',
          isTitle ? 'text-title leading-title font-[var(--font-weight-strong)]' : 'text-body-lg leading-prose font-[var(--font-weight-signature)]',
          className,
        )}
      >
        {pictures}
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
