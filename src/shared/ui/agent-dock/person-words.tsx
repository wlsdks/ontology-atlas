import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/** What the person said, in a box no wider than the words, so that it is not taken for a field to write in: the one filled thing in a conversation whose other lines are the agent's. */
export function PersonWords({ className, pictures = null, children, ...props }: HTMLAttributes<HTMLDivElement> & { pictures?: ReactNode }) {
  return (
    <div {...props} className={cn('-mx-4 flex w-fit max-w-[calc(100%+2rem)] select-text flex-col gap-2.5 whitespace-pre-wrap break-keep text-pretty rounded-panel bg-[color:var(--color-raised)] px-4 py-2.5 text-body-lg leading-body-lg text-[color:var(--color-text-primary)] wrap-anywhere', className)}>
      {pictures}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
