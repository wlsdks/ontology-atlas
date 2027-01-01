import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { TicketRow } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';

import { endedUnmergedAt } from '@/shared/lib/tickets/ticket-standing';
import { standingOf, type TicketStanding } from '@/shared/lib/tickets/ticket-standing';
import type { TicketWords } from './use-ticket-words';

const WHOLE = 'M2.5 1H5.5a1.5 1.5 0 0 0 3 0H17.5A1.5 1.5 0 0 1 19 2.5v9A1.5 1.5 0 0 1 17.5 13H8.5a1.5 1.5 0 0 0-3 0H2.5A1.5 1.5 0 0 1 1 11.5v-9A1.5 1.5 0 0 1 2.5 1z';
const STUB = 'M2.5 1H5.5A1.5 1.5 0 0 0 7 2.5v9A1.5 1.5 0 0 0 5.5 13H2.5A1.5 1.5 0 0 1 1 11.5v-9A1.5 1.5 0 0 1 2.5 1z';
const BODY = 'M10.5 1H17.5A1.5 1.5 0 0 1 19 2.5v9A1.5 1.5 0 0 1 17.5 13H10.5A1.5 1.5 0 0 0 9 11.5v-9A1.5 1.5 0 0 0 10.5 1z';
const ASKS = 'M11.4 5.2c0-1 .8-1.6 1.7-1.6s1.7.6 1.7 1.5c0 1.2-1.7 1.2-1.7 2.3M13.1 9.9v.1';
const DASHED = '2.2 2.4';

/** One small ticket for every state: its outline says how much of it is there, its ink whose turn it is. */
const DRAWN: Readonly<Record<TicketStanding, { ink: string; mark: ReactNode }>> = {
  'not-begun': { ink: 'text-[color:var(--color-text-tertiary)]', mark: <path d={WHOLE} strokeDasharray={DASHED} /> },
  works: { ink: 'text-[color:var(--terminal-blue)]', mark: <><path d={WHOLE} /><path d={STUB} fill="currentColor" /></> },
  waits: { ink: 'text-[color:var(--color-status-warning)]', mark: <><path d={WHOLE} fill="currentColor" /><path d={ASKS} strokeWidth="1.6" className="stroke-[color:var(--color-canvas)]" /></> },
  rests: { ink: 'text-[color:var(--color-text-secondary)]', mark: <><path d={WHOLE} /><path d="M11.6 4.8v4.4M14.8 4.8v4.4" /></> },
  // Its agent alone says so: green is what Git says.
  done: { ink: 'text-[color:var(--color-text-primary)]', mark: <><path d={WHOLE} /><path d="M10.6 7.2l1.9 1.9 3.3-4" /></> },
  merged: { ink: 'text-[color:var(--color-status-success)]', mark: <><path d={STUB} fill="currentColor" /><path d={BODY} fill="currentColor" /></> },
  gone: { ink: 'text-[color:var(--color-text-tertiary)]', mark: <><path d={STUB} /><path d={BODY} strokeDasharray={DASHED} /></> },
  'not-known': { ink: 'text-[color:var(--color-text-tertiary)]', mark: <><path d={WHOLE} /><path d={ASKS} /></> },
};

export function StandingMark({ standing, isLarge = false }: { standing: TicketStanding; isLarge?: boolean }) {
  return (
    <svg aria-hidden data-standing={standing} width={isLarge ? 22 : 18} height={isLarge ? 15 : 13} viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" className={cn('flex-none', DRAWN[standing].ink)}>
      {DRAWN[standing].mark}
    </svg>
  );
}

/** The state of a ticket by its mark and its word, the same wherever the ticket stands. */
export function Standing({ standing, isLarge = false }: { standing: TicketStanding; isLarge?: boolean }) {
  const t = useTranslations('tickets.standing');
  return (
    <span className={cn('inline-flex flex-none items-center whitespace-nowrap', isLarge ? 'gap-2 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]' : 'gap-1.5', DRAWN[standing].ink)}>
      <StandingMark standing={standing} isLarge={isLarge} />
      {t(standing)}
    </span>
  );
}

/** Since when a ticket stands as it does; `null` where nobody wrote that down. */
export function standingTime(row: TicketRow, words: TicketWords): string | null {
  switch (standingOf(row)) {
    case 'waits': return row.waitingSinceAt && words.goingOnFor(row.waitingSinceAt);
    case 'works': return row.beganAt && words.goingOnFor(row.beganAt);
    case 'done': return words.ago(endedUnmergedAt(row)!);
    case 'merged': return row.landedAt && words.clock(row.landedAt);
    case 'rests': return words.ago(row.lastWordAt);
    case 'not-known': return row.state === 'not-known' ? null : words.ago(row.lastWordAt);
    default: return null;
  }
}
