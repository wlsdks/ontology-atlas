/** What a row's shape says: it waits for the person, works, is done with its turn, was opened and given nothing yet, or stands still. */
export type RowGlyph = 'waits' | 'works' | 'done' | 'idle' | 'stopped';

const SHAPES = {
  waits: (
    <>
      <circle cx="7" cy="7" r="6.5" className="fill-[color:var(--color-status-warning)]" />
      <path d="M5.2 5.5c0-1.1.8-1.8 1.8-1.8s1.8.7 1.8 1.7c0 1.3-1.8 1.3-1.8 2.6" strokeWidth="1.4" className="stroke-[color:var(--color-text-on-accent)]" />
      <circle cx="7" cy="10.2" r=".95" className="fill-[color:var(--color-text-on-accent)]" />
    </>
  ),
  works: <circle cx="7" cy="7" r="4" className="fill-[color:var(--color-text-secondary)]" />,
  done: <path d="M2.8 7.4l2.8 2.8 5.6-6.2" strokeWidth="1.8" className="stroke-[color:var(--color-text-primary)] group-data-quiet/glyph:stroke-[color:var(--color-text-tertiary)]" />,
  idle: <path d="M3 7h8" strokeWidth="1.6" className="stroke-[color:var(--color-text-secondary)]" />,
  stopped: <rect x="3.2" y="3.2" width="7.6" height="7.6" rx="1.8" strokeWidth="1.4" className="stroke-[color:var(--color-text-tertiary)]" />,
};

/** `isQuiet`: the person has read what came of it. */
export const StateGlyph = ({ glyph, isQuiet }: { glyph: RowGlyph; isQuiet?: boolean }) => (
  <svg aria-hidden data-glyph={glyph} data-quiet={isQuiet || undefined} width="14" height="14" viewBox="0 0 14 14" fill="none" strokeLinecap="round" strokeLinejoin="round" className="group/glyph flex-none">{SHAPES[glyph]}</svg>
);
