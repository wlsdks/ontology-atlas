import type { HTMLAttributes } from 'react';

import { cn } from '@/shared/lib/cn';

/** The hairline and space that open every turn after the first. */
export const CHAT_TURN_START_CLASS = 'mt-2 border-t border-[color:var(--color-divider)] pt-3';

/** What the person typed: a bubble at the right edge of a column, so the speaker is seen, not read. */
export function ChatUserBubble({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      {...props}
      className={cn(
        'mt-1 max-w-[85%] self-end whitespace-pre-wrap break-keep rounded-card border border-[color:var(--color-indigo-a22)] bg-[color:var(--color-indigo-a12)] px-3 py-2 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]',
        className,
      )}
    />
  );
}
