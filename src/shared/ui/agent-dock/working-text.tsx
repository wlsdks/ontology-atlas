import type { HTMLAttributes } from 'react';

import { cn } from '@/shared/lib/cn';

/**
 * Words on one line, with a light passing over them while `working`. The light is a bright copy of
 * the words seen through a soft window; both move as layers, so no frame repaints the text.
 */
export function WorkingText({ working, words, className, ...props }: Omit<HTMLAttributes<HTMLSpanElement>, 'children'> & {
  working: boolean;
  words: string;
}) {
  return (
    <span {...props} className={cn(className, working && 'working-ink')}>
      {words}
      {working ? <span aria-hidden className="working-ink-light" data-words={words} /> : null}
    </span>
  );
}
