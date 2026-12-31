import { memo } from 'react';
import { useTranslations } from 'use-intl';

import type { Part } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import type { ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import { keyOf } from '@/shared/lib/tickets/relations/place-key';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import type { TicketsOfLine } from '@/shared/lib/tickets/use-tickets-of-line';
import { RowList } from '@/shared/ui/controls/row-list';
import { LineTag } from '@/shared/ui/marks/line-tag';
import { PlaceName } from '@/shared/ui/marks/place-name';

import { FOCUS, HEAD_IN_OPENED, OPENED_HEAD, PRIMARY, SECONDARY, TERTIARY } from './marks';
import { BeforeTickets, TicketsBehind, useWaitSaid } from './TicketsBehind';

interface OpenedPartProps {
  part: Part;
  /** All lines, the numbered ones first. */
  lines: readonly ListedLine[];
  /** Whether lines were looked for: with too many tickets left out nothing can be said of one part either. */
  isJudged: boolean;
  fewestTickets: number;
  tickets: TicketsOfLine;
  names: RelationWords;
  onLine: (key: string) => void;
  onOpen: (number: string) => void;
}

/** One part: the lines from it and to it, or that there are none, and the tickets that were meant for it. */
export const OpenedPart = memo(function OpenedPart({ part, lines, isJudged, fewestTickets, tickets, names, onLine, onOpen }: OpenedPartProps) {
  const t = useTranslations('tickets.relations');
  const key = keyOf(part.place);
  const from = lines.filter((line) => keyOf(line.from) === key);
  const to = lines.filter((line) => keyOf(line.to) === key);
  const { read, unread, readMore } = tickets;
  const isAsked = part.tickets > 0;
  const isWaitSaid = useWaitSaid(isAsked && read === null && unread === null);
  const name = names.nameOf(part.place);
  const says = !isJudged || !isAsked ? null : part.tickets < fewestTickets ? 'tooFew' : part.isJudged ? 'seldom' : 'cannotTell';
  return (
    <>
      <h2 tabIndex={-1} data-opened-head className={cn(OPENED_HEAD, 'pr-10')}>
        <span className={name.isPath ? 'font-mono text-terminal font-[var(--font-weight-emphasis)]' : undefined}>{name.text}</span>
        {' '}
        <span className={cn('ml-1.5 whitespace-nowrap text-body font-normal tabular-nums', TERTIARY)}>{t('ofPart', { n: part.tickets })}</span>
      </h2>
      {from.length > 0 ? <Lines head={t('outOf')} lines={from} other="to" names={names} onLine={onLine} />
      : says ? <p className={cn('mt-2 text-body-lg leading-body-lg', SECONDARY)}>{t(says)}</p> : null}
      {to.length > 0 ? <Lines head={t('into')} lines={to} other="from" names={names} onLine={onLine} /> : null}
      {isAsked ? <BeforeTickets tickets={tickets} isWaitSaid={isWaitSaid} /> : null}
      {isAsked && read && !isWaitSaid ? <TicketsBehind rows={read.rows} count={read.changed} hasMore={read.hasMore} names={names} onOpen={onOpen} onMore={readMore} /> : null}
    </>
  );
});

function Lines({ head, lines, other, names, onLine }: { head: string; lines: readonly ListedLine[]; other: 'from' | 'to'; names: RelationWords; onLine: (key: string) => void }) {
  const t = useTranslations('tickets.relations');
  return (
    <section>
      <h3 className={cn(HEAD_IN_OPENED, 'mb-1.5 mt-5')}>{head}</h3>
      <RowList label={head}>
        {lines.map((line) => (
          <li key={line.key}>
            <button type="button" data-row aria-label={names.saidOfRow(line)} onClick={() => onLine(line.key)} className={cn('grid h-10 w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center border-t border-[color:var(--color-border-soft)] text-left transition-colors hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]', FOCUS)}>
              <span className="flex">{line.number === null ? null : <LineTag number={line.number} />}</span>
              <PlaceName name={names.shortOf(line[other])} className={cn('text-body-lg leading-body-lg', PRIMARY)} pathClassName="text-code leading-body-lg" />
              <span className={cn('whitespace-nowrap pl-3 text-body tabular-nums', TERTIARY)}>{t('line', { k: line.changed, n: line.of })}</span>
            </button>
          </li>
        ))}
      </RowList>
    </section>
  );
}
