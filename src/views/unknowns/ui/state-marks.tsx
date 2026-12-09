import { cn } from '@/shared/lib/cn';

import type { UnknownFigure } from '../model/unknown-figures';

/** A line's state as a shape on one ink ladder: hollow, half, filled, checked. */
export type StateShape = 'hollow' | 'half' | 'diamond' | 'check';

/** Not read yet is hollow, needs a run is half filled, for you is a filled diamond. */
export const FIGURE_SHAPE: Readonly<Record<UnknownFigure, StateShape>> = {
  unread: 'hollow',
  needsRun: 'half',
  forYou: 'diamond',
};

/** The further a line has come, the brighter its ink; a settled line steps back. */
const SHAPE_INK: Readonly<Record<StateShape, string>> = {
  hollow: 'text-[color:var(--color-text-tertiary)]',
  half: 'text-[color:var(--color-text-secondary)]',
  diamond: 'text-[color:var(--color-text-primary)]',
  check: 'text-[color:var(--color-text-tertiary)]',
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
      {shape === 'half' ? (
        <>
          <circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" strokeWidth={1.3} />
          <path d="M6 1.6a4.4 4.4 0 0 1 0 8.8z" fill="currentColor" />
        </>
      ) : null}
      {shape === 'diamond' ? <path d="M6 1 11 6 6 11 1 6z" fill="currentColor" /> : null}
      {shape === 'check' ? <path d="M2.2 6.3 4.8 8.8 9.8 3.4" fill="none" stroke="currentColor" strokeWidth={1.4} /> : null}
    </svg>
  );
}

/** A figure's mark. */
export function FigureMark({ figure, size, className }: { figure: UnknownFigure; size?: number; className?: string }) {
  return <StateMark shape={FIGURE_SHAPE[figure]} size={size} className={className} />;
}
