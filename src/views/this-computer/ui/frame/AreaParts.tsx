import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { LABEL, QUIET } from './Box';
import { Feed, type FeedEvent } from './Feed';

/** What the area shows and what can be done with it. It never scrolls. */
export function AreaHead({ sign, title, second, actions }: { sign?: ReactNode; title: ReactNode; second?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex-none px-7.5 pt-6">
      <div className="flex h-9 items-center gap-3">
        {sign}
        <h2 data-testid="computer-area-title" className="min-w-0 flex-1 truncate text-question leading-question font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</h2>
        {actions === undefined ? null : <div className="flex flex-none items-center gap-2">{actions}</div>}
      </div>
      {second === undefined ? null : <div className={cn('mt-2.5 min-w-0', QUIET)}>{second}</div>}
    </header>
  );
}

/** The cards under the head; they scroll. */
export function AreaBody({ children }: { children: ReactNode }) {
  return <div className="scrollbar-subtle flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3 pt-4">{children}</div>;
}

interface CardProps {
  label?: string;
  /** At the right end of the label's line. */
  aside?: ReactNode;
  /** Takes the room the cards leave. */
  fills?: boolean;
  testId?: string;
  children: ReactNode;
}

export function Card({ label, aside, fills = false, testId, children }: CardProps) {
  return (
    <section aria-label={label} data-testid={testId} className={cn('flex flex-none flex-col', fills && 'flex-auto')}>
      {label === undefined ? null : (
        <div className="flex h-7.5 flex-none items-center justify-between gap-4 pl-2 pr-4.5">
          <h3 className={LABEL}>{label}</h3>
          {aside === undefined ? null : <span className={QUIET}>{aside}</span>}
        </div>
      )}
      <div className="flex-auto rounded-card bg-(--computer-card) px-4.5 py-1.5">{children}</div>
    </section>
  );
}

/** An event of a `Feed` at its tallest, one that says nothing under its name, and what a card has around them. */
const EVENT_MOST = 76;
const EVENT_PLAIN = 36;
const CARD_PADDING = 12;
const CARD_LABEL = 30;

/** A `Card` with a `Feed` of `events`: it takes the room left until each event is at its tallest, and ends there. */
export function FeedCard({ events, label, hasHead = false, testId }: { events: readonly FeedEvent[]; label: string; hasHead?: boolean; testId: string }) {
  const most = events.reduce((sum, { detail }) => sum + (detail === undefined ? EVENT_PLAIN : EVENT_MOST), CARD_PADDING + (hasHead ? CARD_LABEL : 0));
  return (
    <div className="flex flex-[1_0_auto] flex-col" style={{ maxHeight: most }}>
      <Card label={hasHead ? label : undefined} testId={testId} fills><Feed label={label} events={events} /></Card>
    </div>
  );
}

/** A name and what it is, one a line; the names are as wide as the longest. */
export function FactList({ facts }: { facts: readonly { name: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[minmax(88px,auto)_minmax(0,1fr)] gap-x-6">
      {facts.map(({ name, value }) => (
        <div key={name} className="contents">
          <dt className={cn(QUIET, 'flex min-h-8.5 items-center')}>{name}</dt>
          <dd className="flex min-h-8.5 min-w-0 items-center text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
