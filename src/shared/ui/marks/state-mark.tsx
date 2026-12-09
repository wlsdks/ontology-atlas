import { cn } from '@/shared/lib/cn';

/**
 * A state as a shape on one ink ladder: hollow (not started), half (only here), diamond (to
 * receive or for you), check (settled). `conflict` is an outlined diamond with a bar, for a line
 * changed on two sides or a merge git stopped in; `zero` is a dashed hollow ring, a place that
 * holds nothing now; `dot` is a small filled point that claims no state, for a commit whose place
 * is not known. Shape and a text twin carry the state, never colour alone.
 */
export type StateShape = 'hollow' | 'half' | 'diamond' | 'check' | 'conflict' | 'zero' | 'dot';

/** The further a line has come, the brighter its ink; a settled line steps back. */
const SHAPE_INK: Readonly<Record<StateShape, string>> = {
  hollow: 'text-[color:var(--color-text-tertiary)]',
  half: 'text-[color:var(--color-text-secondary)]',
  diamond: 'text-[color:var(--color-text-primary)]',
  check: 'text-[color:var(--color-text-tertiary)]',
  conflict: 'text-[color:var(--color-danger-text)]',
  zero: 'text-[color:var(--color-text-quaternary)]',
  dot: 'text-[color:var(--color-text-tertiary)]',
};

/** One state mark, drawn in `currentColor`; `className` may set another ink. */
export function StateMark({ shape, size = 12, className }: { shape: StateShape; size?: number; className?: string }) {
  return (
    <svg
      aria-hidden
      data-state-mark={shape}
      width={size}
      height={size}
      viewBox="0 0 12 12"
      className={cn('flex-none', SHAPE_INK[shape], className)}
    >
      {shape === 'hollow' ? <circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" strokeWidth={1.3} /> : null}
      {shape === 'zero' ? (
        <circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" strokeWidth={1.1} strokeDasharray="1.6 1.8" />
      ) : null}
      {shape === 'half' ? (
        <>
          <circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" strokeWidth={1.3} />
          <path d="M6 1.6a4.4 4.4 0 0 1 0 8.8z" fill="currentColor" />
        </>
      ) : null}
      {shape === 'dot' ? <circle cx="6" cy="6" r="2" fill="currentColor" /> : null}
      {shape === 'diamond' ? <path d="M6 1 11 6 6 11 1 6z" fill="currentColor" /> : null}
      {shape === 'check' ? <path d="M2.2 6.3 4.8 8.8 9.8 3.4" fill="none" stroke="currentColor" strokeWidth={1.4} /> : null}
      {shape === 'conflict' ? (
        <>
          <path d="M6 1 11 6 6 11 1 6z" fill="none" stroke="currentColor" strokeWidth={1.3} />
          <path d="M6 3.6v3.2M6 8.2v.3" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" />
        </>
      ) : null}
    </svg>
  );
}
