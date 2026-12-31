import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { RowRead } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { holdFor } from '@/shared/lib/scheduling/delays';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import type { TicketsOfLine } from '@/shared/lib/tickets/use-tickets-of-line';
import { RowList } from '@/shared/ui/controls/row-list';
import { TextPress } from '@/shared/ui/controls/text-press';

import { numberOfRead } from '../../model/ticket-groups';
import { FOCUS, HEAD_IN_OPENED, PRIMARY, SECONDARY, TERTIARY } from './marks';

const ROWS_AT_ONCE = 50;
const SAID_AFTER_MS = 200;
const SAID_AT_LEAST_MS = 400;

/** One row of an opened line: a ticket's number, words, and a day. */
export const TICKET_GRID = 'grid grid-cols-[4rem_minmax(0,1fr)_auto] border-t border-[color:var(--color-border-soft)] py-2';

/** Whether a wait is spoken of: not of a short one, and once it is, long enough to be read. */
export function useWaitSaid(isWaiting: boolean): boolean {
  const isLong = useDelayedVisible(isWaiting, SAID_AFTER_MS);
  const [isHeld, setHeld] = useState(false);
  useEffect(() => {
    if (!isWaiting) return undefined;
    // The second delay runs on past the end of the wait, which is what it is for.
    return holdFor(() => {
      setHeld(true);
      holdFor(() => setHeld(false), SAID_AT_LEAST_MS);
    }, SAID_AFTER_MS);
  }, [isWaiting]);
  return isLong || isHeld;
}

/** What stands in place of the tickets while there are none: nothing at first, then that they are read, or why they were not. */
export function BeforeTickets({ tickets: { read, unread, readAgain }, isWaitSaid }: { tickets: TicketsOfLine; isWaitSaid: boolean }) {
  const t = useTranslations('tickets');
  if (isWaitSaid) return <p role="status" className={cn('mt-5 text-body leading-body', TERTIARY)}>{t('reading')}</p>;
  if (read === null && unread !== null) return <p role="status" data-testid="tickets-of-line-unread" className={cn('mt-5 text-body-lg leading-body-lg', SECONDARY)}>{t(`unread.${unread}`)} <TextPress className="ml-1.5" onClick={readAgain}>{t('unread.again')}</TextPress></p>;
  return null;
}

/** The tickets behind an opened line or part, the one merged last first, fifty at a time. */
export function TicketsBehind({ rows, count, hasMore, names, onOpen, onMore }: { rows: readonly RowRead[]; count: number; hasMore: boolean; names: RelationWords; onOpen: (number: string) => void; onMore: () => void }) {
  const t = useTranslations('tickets');
  const format = useFormatter();
  return (
    <section>
      <h3 className={cn(HEAD_IN_OPENED, 'mb-1.5 mt-5.5')}>{t('title')} <span className={cn('ml-0.5 text-body font-normal tabular-nums', TERTIARY)}>{format.number(count)}</span></h3>
      <RowList label={t('title')} testId="tickets-of-line">
        {rows.map((read) => {
          const number = numberOfRead(read);
          return (
            <li key={number}>
              <button type="button" data-row onClick={() => onOpen(number)} className={cn(TICKET_GRID, 'w-full items-baseline text-left transition-colors hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]', FOCUS)}>
                <span className={cn('text-body tabular-nums', SECONDARY)}>{number}</span>
                <span className={cn('truncate text-body-lg leading-body-lg', PRIMARY)}>{read.kind === 'ticket' ? read.row.title : t(read.kind === 'newer' ? 'row.newer' : 'row.notInForm')}</span>
                <span className={cn('whitespace-nowrap pl-4 text-body tabular-nums', TERTIARY)}>{read.kind === 'ticket' && read.row.landedAt ? names.day(read.row.landedAt) : null}</span>
              </button>
            </li>
          );
        })}
      </RowList>
      {hasMore ? <div className="border-t border-[color:var(--color-border-soft)] py-2.25"><TextPress onClick={onMore}>{t('whyMore', { count: Math.max(1, Math.min(ROWS_AT_ONCE, count - rows.length)) })}</TextPress></div> : null}
    </section>
  );
}
