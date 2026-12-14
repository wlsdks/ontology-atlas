import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

/**
 * `fine`: a hollow ring, nothing to watch. `rest`: a filled tertiary dot, done or waiting with
 * nothing to watch. `live`: a filled grey dot, at work. `watch` and `act`:
 * filled amber and red, and their word takes the same meaning's text ink. Colour never stands
 * alone: the word beside the dot says the state.
 */
export type StateTone = 'fine' | 'rest' | 'live' | 'watch' | 'act';

const DOT_CLASS: Readonly<Record<StateTone, string>> = {
  fine: 'border-[1.5px] border-[color:var(--color-text-tertiary)]',
  rest: 'bg-[color:var(--color-text-tertiary)]',
  live: 'bg-[color:var(--color-text-secondary)]',
  watch: 'bg-[color:var(--workshop-watch)]',
  act: 'bg-[color:var(--workshop-act)]',
};

/** The word's ink; `fine`, `rest` and `live` leave it to the caller's role. */
const WORD_CLASS: Readonly<Record<StateTone, string>> = {
  fine: '',
  rest: '',
  live: '',
  watch: 'text-[color:var(--color-status-warning)]',
  act: 'text-[color:var(--workshop-act-text)]',
};

/** The state form: a dot and the word that names the state. */
export function StateDot({ tone, children, className }: { tone: StateTone; children: ReactNode; className?: string }) {
  return (
    <span data-state-dot={tone} className={cn('inline-flex items-center gap-2', WORD_CLASS[tone], className)}>
      <span aria-hidden className={cn('size-2 flex-none rounded-full', DOT_CLASS[tone])} />
      {children}
    </span>
  );
}
