import { useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';

import { Box, rowClass, type RowHeights, type Tone } from '../frame/Box';

export const FOCUS = 'outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
export const EMPHASIS = 'font-[var(--font-weight-emphasis)]';
export const PORT_FACE = 'font-terminal text-terminal leading-terminal';
/** Of a row's words: the ink of what could not be read again, else its own. */
export const inkOf = (own: string, isStale: boolean) => (isStale ? 'text-[color:var(--color-text-tertiary)]' : own);
/** What a typed number or name does not mean steps back in its place. */
export const awayClass = (isAway: boolean) => cn('transition-opacity duration-[var(--motion-fast)]', isAway && 'opacity-(--opacity-stepped-back)');

const STEP: Partial<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/** One stop of the keyboard for a box, whose rows the arrows walk along. */
export function useRowStop(keys: readonly string[], openKey: string | undefined) {
  const [last, setLast] = useState<string | null>(null);
  const stop = last !== null && keys.includes(last) ? last : (openKey ?? keys[0]);
  return (key: string) => ({
    'data-port-row': '',
    tabIndex: key === stop ? 0 : -1,
    onFocus: (_: FocusEvent) => setLast(key),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const step = STEP[event.key];
      if (step === undefined) return;
      const rows = [...(event.currentTarget.closest('ul')?.querySelectorAll<HTMLElement>('[data-port-row]') ?? [])];
      event.preventDefault();
      rows[rows.indexOf(event.currentTarget) + step]?.focus();
    },
  });
}

const NAME_END = 12;

/** Of a long name both ends stay, as the end is where two worktrees differ. */
export const WorktreeName = ({ name, title = name, className }: { name: string; title?: string; className?: string }) => (
  <span title={title} className={cn('flex min-w-0', className)}><MiddleCut name={name} keepEnd={NAME_END} wholeUpTo={2 * NAME_END} /></span>
);

const ONE_ROW: RowHeights = { least: 40, most: 56 };

/** A box whose one row says why there is no other. */
export function SaidBox({ tone, testId, children }: { tone: Tone; testId?: string; children: ReactNode }) {
  return (
    <Box tone={tone} rows={1} heights={ONE_ROW} testId={testId}>
      <li className={cn(rowClass(), 'flex items-center px-5 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]')}><span>{children}</span></li>
    </Box>
  );
}
