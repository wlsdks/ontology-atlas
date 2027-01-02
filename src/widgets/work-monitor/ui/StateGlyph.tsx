import { cn } from '@/shared/lib/cn';

/** What a row's shape says: it waits for the person, works, has said nothing for a while, is done with its turn, was opened and given nothing yet, stands still, or left work nobody merged yet. */
export type RowGlyph = 'waits' | 'works' | 'silent' | 'done' | 'idle' | 'stopped' | 'left';

const SHAPES = {
  waits: (
    <>
      <circle cx="7" cy="7" r="6.5" className="fill-[color:var(--color-status-warning)]" />
      <path d="M5.2 5.5c0-1.1.8-1.8 1.8-1.8s1.8.7 1.8 1.7c0 1.3-1.8 1.3-1.8 2.6" strokeWidth="1.4" className="stroke-[color:var(--color-text-on-accent)]" />
      <circle cx="7" cy="10.2" r=".95" className="fill-[color:var(--color-text-on-accent)]" />
    </>
  ),
  works: (
    <>
      <circle cx="7" cy="7" r="5.6" strokeWidth="1.8" className="stroke-[color:var(--color-overlay-3)]" />
      <path d="M7 1.4a5.6 5.6 0 0 1 5.6 5.6" strokeWidth="1.8" className="stroke-[color:var(--terminal-blue)]" />
    </>
  ),
  silent: <circle cx="7" cy="7" r="5.6" strokeWidth="1.8" strokeDasharray="2.2 2.2" className="stroke-[color:var(--color-text-tertiary)]" />,
  done: (
    <>
      <circle cx="7" cy="7" r="7" className="fill-[color:var(--color-status-success)] opacity-25 group-data-quiet/glyph:hidden" />
      <path d="M4 7.3l2.1 2.1L10.2 5" strokeWidth="1.6" className="stroke-[color:var(--color-status-success)] group-data-quiet/glyph:stroke-[color:var(--color-text-tertiary)]" />
    </>
  ),
  idle: <path d="M3 7h8" strokeWidth="1.6" className="stroke-[color:var(--color-text-secondary)]" />,
  left: (
    <>
      <circle cx="7" cy="7" r="5.6" strokeWidth="1.6" className="stroke-[color:var(--color-text-secondary)]" />
      <circle cx="7" cy="7" r="2.4" className="fill-[color:var(--color-text-secondary)]" />
    </>
  ),
  stopped: <rect x="3.2" y="3.2" width="7.6" height="7.6" rx="1.8" strokeWidth="1.4" className="stroke-[color:var(--color-text-tertiary)]" />,
};

/** `isQuiet`: the person has read what came of it. `isPast`: it holds no more, and only fades. */
export const StateGlyph = ({ glyph, isQuiet, isPast = false }: { glyph: RowGlyph; isQuiet?: boolean; isPast?: boolean }) => (
  <svg aria-hidden data-glyph={isPast ? undefined : glyph} data-quiet={isQuiet || undefined} width="14" height="14" viewBox="0 0 14 14" fill="none" strokeLinecap="round" strokeLinejoin="round" className={cn('group/glyph flex-none', glyph === 'works' && 'motion-work-spin')}>{SHAPES[glyph]}</svg>
);
