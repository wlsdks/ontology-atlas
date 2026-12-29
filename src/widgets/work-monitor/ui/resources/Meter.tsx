import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { sessionColour } from '../bar/session-colour';
import type { MonitorSession } from '../../model/monitor-view';
import type { ResourceBarRead } from './resource-bars';

/** The ground of a bar, where nothing is used. */
export const EMPTY_GROUND = 'var(--color-overlay-3)';
const UNHELD = 'var(--work-unheld-body)';

/** One thing this computer has so much of: how much is in use, a bar that fills with it, and what is left. */
export function Meter({ id, name, figure, isOver = false, dim, bar, note }: {
  id: 'cpu' | 'memory' | 'disk';
  name: string;
  /** What is in use of the whole, or what is said until it is read. */
  figure: ReactNode;
  /** Too much is in use. */
  isOver?: boolean;
  dim: boolean;
  bar: ReactNode;
  note: ReactNode;
}) {
  return (
    <section data-testid={`monitor-bar-${id}`} aria-label={name} className={cn('min-w-0 whitespace-nowrap text-body leading-body tabular-nums', dim && 'opacity-55')}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[color:var(--color-text-secondary)]">{name}</h3>
        <span className={cn('truncate', isOver ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-tertiary)]')}>{figure}</span>
      </div>
      <div className="mt-2 flex h-2 gap-px overflow-hidden rounded-full" style={{ background: EMPTY_GROUND }}>{bar}</div>
      <div className="mt-1.5 h-4.5 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{note}</div>
    </section>
  );
}

/** Each session's share in its own colour, then what no session holds; with one picked, the others stand back. */
export function HeldParts({ bar, selected }: { bar: ResourceBarRead | null; selected: MonitorSession | null }) {
  return bar?.parts.map(({ session, amount }) => (
    <span key={session?.key ?? 'outside'} data-part={session?.key ?? 'outside'} title={session ? `${session.name} ${amount.toFixed(1)}` : undefined} className={cn('h-full min-w-px flex-none transition-opacity', selected && session?.key !== selected.key && 'opacity-40')}
      style={{ width: `${(amount / bar.total) * 100}%`, background: session ? sessionColour(session.hue) : UNHELD }} />
  )) ?? null;
}

/** One share, whoever holds it. */
export function WholePart({ share, settles }: { share: number; /** It has just become less by a press. */ settles: boolean }) {
  return <span data-testid="monitor-disk-used" className={cn('h-full w-full flex-none origin-left', settles && 'transition-transform duration-[var(--motion-settle)] ease-[var(--motion-ease)] motion-reduce:transition-none')} style={{ transform: `scaleX(${share})`, background: UNHELD }} />;
}
