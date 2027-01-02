import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { BOX_PADDING, STRIP } from '../../model/heights';

/** `sunk` is only read; `raised` holds what can be pressed, opened or cleared. */
export type Tone = 'sunk' | 'raised';

const GROUND: Record<Tone, string> = { sunk: 'bg-(--frame-canvas)', raised: 'bg-(--computer-work)' };
/** By itself, so that it can follow rows that glide. */
const GROUND_UNDER: Record<Tone, string> = { sunk: 'before:bg-(--frame-canvas)', raised: 'before:bg-(--computer-work)' };
/** Who takes the room a list has left: rows up to their most, then the strips, then the ground of the last box. */
const FIRST = { rows: 10_000, strips: 100, foot: 1 };

export const LABEL = 'text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
export const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';

/** What names a box, on the ground over it and nearer to it than to the box before. Heads of columns stand in `children`, each in its area of `columns`. */
export function Strip({ label, count, note, columns = 'computer-columns', children }: { label: string; count?: ReactNode; note?: ReactNode; columns?: 'computer-columns' | 'check-columns'; children?: ReactNode }) {
  return (
    <div data-glide-strip={label} className="relative" style={{ flex: `${FIRST.strips} 0 ${STRIP.least}px`, maxHeight: STRIP.most }}>
      {/* Over the heads, which span the strip: a note may hold a button. */}
      <div className="absolute bottom-1.25 left-1.5 z-1 flex h-5 items-center gap-1.75 whitespace-nowrap">
        <h2 className={LABEL}>{label}</h2>
        {count === undefined ? null : <span className={QUIET}>{count}</span>}
        {note === undefined ? null : <span className={cn(QUIET, 'ml-5')}>{note}</span>}
      </div>
      {children === undefined ? null : <div className={cn(columns, 'absolute inset-x-0 bottom-1.25 h-5', QUIET)}>{children}</div>}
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

/** The rows of one kind. The ground of the last box of a list goes on to the foot, its rows staying at its top. */
export function Box({ tone, rows, heights, weight = 4, testId, label, children }: BoxProps) {
  return (
    <>
      <ul aria-label={label} data-testid={testId} data-tone={tone} data-glide-box={testId}
        className={cn('relative flex flex-col before:absolute before:inset-0 before:rounded-panel', GROUND_UNDER[tone])}
        style={{ paddingBlock: BOX_PADDING, flex: `${rows * weight * FIRST.rows} 0 ${rows * heights.least + 2 * BOX_PADDING}px`, maxHeight: rows * heights.most + 2 * BOX_PADDING }}>
        {children}
      </ul>
      <span aria-hidden data-testid="computer-foot" className={cn('-mt-5 rounded-b-panel [&:has(~ul)]:hidden', GROUND[tone])} style={{ flex: `${FIRST.foot} 0 20px` }} />
    </>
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
