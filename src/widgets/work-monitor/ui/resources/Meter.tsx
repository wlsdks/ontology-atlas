import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import type { MonitorSession } from '../../model/monitor-view';
import { sessionColour } from '../bar/session-colour';
import type { Facts } from './computer-use';
import { gigabytes } from './units';

const UNHELD = 'var(--work-unheld-body)';

/** One thing this computer has so much of, on one line: how much is in use, a bar that fills with it, and what is left. */
export function Meter({ id, name, figure, isOver = false, dim, bar, left }: {
  id: 'cpu' | 'memory' | 'disk';
  name: string;
  /** What is in use of the whole, or what is said until it is read. */
  figure: ReactNode;
  /** Too much is in use. */
  isOver?: boolean;
  dim: boolean;
  bar: ReactNode;
  left: ReactNode;
}) {
  return (
    <section data-testid={`monitor-bar-${id}`} aria-label={name} className={cn('flex h-7 items-center whitespace-nowrap text-body leading-body tabular-nums', dim && 'opacity-55')}>
      <h3 className="w-13 flex-none font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</h3>
      <span className={cn('w-26 flex-none truncate', isOver ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-tertiary)]')}>{figure}</span>
      <div className="flex h-4 min-w-0 flex-1 gap-px overflow-hidden rounded-micro bg-[color:var(--color-overlay-1)]">{bar}</div>
      <span className="w-18 flex-none text-right text-[color:var(--color-text-tertiary)]">{left}</span>
    </section>
  );
}

/** Each session's share in its own colour, then what no session holds; with one picked, the others stand back. */
export function HeldParts({ facts, measure, selected }: { facts: Facts; measure: 'cores' | 'gb'; selected: MonitorSession | null }) {
  const { mac, sessions } = facts;
  const total = measure === 'cores' ? mac.coreCount : gigabytes(mac.memoryTotalBytes);
  const used = measure === 'cores' ? mac.cpuCores : gigabytes(mac.memoryUsedBytes);
  if (used === null) return null;
  const held: { session: MonitorSession | null; amount: number }[] = sessions.map(({ session, uses }) => ({ session, amount: uses?.[measure] ?? 0 }));
  held.push({ session: null, amount: used - held.reduce((sum, { amount }) => sum + amount, 0) });
  return held.filter(({ amount }) => amount > 0).map(({ session, amount }) => (
    <span key={session?.key ?? 'outside'} data-part={session?.key ?? 'outside'} title={session ? `${session.name} ${amount.toFixed(1)}` : undefined} className={cn('h-full min-w-px flex-none transition-opacity', selected && session?.key !== selected.key && 'opacity-40')}
      style={{ width: `${(amount / total) * 100}%`, background: session ? sessionColour(session.hue) : UNHELD }} />
  ));
}

/** One share, whoever holds it, its end light where a press would clear it. */
export function WholePart({ share, clearable, settles }: { share: number; clearable: number; /** It has just become less by a press. */ settles: boolean }) {
  const slide = settles && 'transition-[width] duration-[var(--motion-settle)] ease-[var(--motion-ease)] motion-reduce:transition-none';
  return (
    <>
      <span data-testid="monitor-disk-used" className={cn('h-full flex-none', slide)} style={{ width: `${(share - clearable) * 100}%`, background: UNHELD }} />
      {clearable > 0 ? <span className={cn('h-full min-w-0.5 flex-none bg-[color:var(--color-text-primary)]', slide)} style={{ width: `${clearable * 100}%` }} /> : null}
    </>
  );
}
