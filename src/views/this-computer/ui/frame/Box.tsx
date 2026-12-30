import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/** `sunk` is only read; `raised` holds what can be pressed, opened or cleared. */
export type Tone = 'sunk' | 'raised';

const GROUND: Record<Tone, string> = { sunk: 'bg-(--frame-canvas)', raised: 'bg-(--computer-work)' };
const PADDING_Y = 4;

export const LABEL = 'text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
export const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';

/** What names a box, on the ground over it. Heads of columns stand in `children`, each in its area of `computer-columns`. */
export function Strip({ label, count, note, children }: { label: string; count?: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="relative h-8 flex-none">
      <div className="absolute inset-y-0 left-1.5 flex items-center gap-1.75 whitespace-nowrap">
        <h2 className={LABEL}>{label}</h2>
        {count === undefined ? null : <span className={QUIET}>{count}</span>}
        {note === undefined ? null : <span className={cn(QUIET, 'ml-5')}>{note}</span>}
      </div>
      {children === undefined ? null : <div className={cn('computer-columns h-full', QUIET)}>{children}</div>}
    </div>
  );
}

/** How tall a row may be: the least at which a list scrolls, and the most it takes of the room left. */
export interface RowHeights {
  least: number;
  most: number;
}

interface BoxProps {
  tone: Tone;
  /** Of its rows together: a box takes room by how many it has, and never more than they can fill. */
  rows: number;
  heights: RowHeights;
  weight?: number;
  testId?: string;
  label?: string;
  children: ReactNode;
}

/** The rows of one kind. Room that the list has left goes to the rows, so that the last box ends at the foot. */
export function Box({ tone, rows, heights, weight = 4, testId, label, children }: BoxProps) {
  return (
    <ul aria-label={label} data-testid={testId} data-tone={tone}
      className={cn('flex flex-col rounded-panel py-1', GROUND[tone])}
      style={{ flex: `${rows * weight} 0 ${rows * heights.least + 2 * PADDING_Y}px`, maxHeight: rows * heights.most + 2 * PADDING_Y }}>
      {children}
    </ul>
  );
}

/** A box of one drawing and not of rows, as tall as it is told. */
export function Plate({ tone, height, testId, children }: { tone: Tone; height: number; testId?: string; children: ReactNode }) {
  return <div data-testid={testId} data-tone={tone} className={cn('relative flex-none rounded-panel', GROUND[tone])} style={{ height }}>{children}</div>;
}

/** What a row wears in a `Box`. An open one is a card inside its box. */
export function rowClass({ isOpen = false, canPress = false }: { isOpen?: boolean; canPress?: boolean } = {}): string {
  return cn(
    'relative min-h-0 flex-1 before:pointer-events-none before:absolute before:inset-x-1.25 before:inset-y-px before:rounded-card before:transition-colors before:duration-[var(--motion-fast)] [&>*]:relative',
    isOpen ? 'before:bg-(--computer-card)' : canPress && 'hover:before:bg-[color:var(--color-overlay-2)]',
  );
}
