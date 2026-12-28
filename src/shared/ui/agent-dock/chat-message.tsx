import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/** The space that opens every turn after the first. */
export const CHAT_TURN_START_CLASS = 'mt-4';

/** An answer lies free under the work: its text on the edge of the body's, its code as wide as the body. */
export const CHAT_ANSWER_CLASS = 'px-3 pt-1 [&_[data-chat-code]]:-mx-3';

/** Longer than this a request is a text to read, not a title. */
const LONGEST_TITLE = 120;
export const isShortRequest = (words: string) => words.length <= LONGEST_TITLE && !words.includes('\n');

/**
 * What the person asked: the head of the work it set off. `isJoined`: the steps follow at once, so both
 * are one body. `pictures` stand before the words.
 */
export function ChatRequest({ className, isTitle, isJoined = false, pictures = null, children, ...props }: HTMLAttributes<HTMLDivElement> & {
  isTitle: boolean;
  isJoined?: boolean;
  pictures?: ReactNode;
}) {
  return (
    <div
      {...props}
      className={cn(
        'flex w-full flex-col gap-2.5 whitespace-pre-wrap break-keep border border-[color:var(--color-border-soft)] bg-[color:var(--color-frame)] px-3 py-2.5 text-body-lg leading-body-lg text-[color:var(--color-text-primary)] wrap-anywhere',
        isJoined ? 'rounded-t-card border-b-0' : 'rounded-card',
        isTitle && 'font-[var(--font-weight-emphasis)]',
        className,
      )}
    >
      {pictures}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
