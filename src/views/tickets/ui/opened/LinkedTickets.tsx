import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenedTicket, TicketRow, TookUp } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useLinkedTickets } from '@/shared/lib/tickets/use-linked-tickets';
import { TextPress } from '@/shared/ui/controls/text-press';

import { linkedRows, type LinkedRow } from '../../model/linked-rows';
import { standingOf } from '@/shared/lib/tickets/ticket-standing';
import { useFollowTicket } from '../../model/use-follow-ticket';
import { Standing } from '../Standing';
import { Authored, LINES_AT_FIRST, Part, Rest, RULE, TERTIARY } from './TicketPart';

/** Past this many on one side the rest wait for a press. */
const TICKETS_AT_FIRST = 3;

/** What a ticket was made of and what was made of it, each with where it stands. Nothing of a ticket without either. */
export function LinkedTickets({ ticket, root }: { ticket: OpenedTicket; root: string }) {
  const t = useTranslations('tickets.line');
  const links = useLinkedTickets(root, ticket);
  const { before, after } = linkedRows(ticket, links);
  const list = useRef<HTMLUListElement>(null);
  const isAnswered = links !== null;
  // The first answer puts rows in above the one Back returned to, and a later read moves nobody's page.
  useLayoutEffect(() => {
    if (!isAnswered || !list.current?.contains(document.activeElement)) return;
    document.activeElement?.closest('[data-linked]')?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [isAnswered]);
  const follow = useFollowTicket(ticket.row.number);
  // Kept, so that Back finds the row that was pressed and not the end folded over it.
  const [shows, setShows] = useArrivalMemory(`tickets:linked:${root}:${ticket.row.number}`, { before: false, after: false });
  const count = before.length + after.length;
  if (count === 0) return null;
  const more = (side: 'before' | 'after', hidden: number) =>
    hidden > 0 ? (
      <li className={cn('py-1.75', RULE)}>
        <MorePress isWhole={shows[side]} onPress={() => setShows({ ...shows, [side]: !shows[side] })}>{t(side, { count: hidden })}</MorePress>
      </li>
    ) : null;
  const row = (linked: LinkedRow) => <LinkedLine key={linked.number} linked={linked} isAnswered={isAnswered} opened={ticket.row.number} onOpen={follow} />;
  return (
    <Part id="ticket-linked" title={t('title')} count={count}>
      <ul ref={list} data-testid="ticket-linked">
        {more('before', before.length - TICKETS_AT_FIRST)}
        {(shows.before ? before : before.slice(-TICKETS_AT_FIRST)).map(row)}
        <li aria-current="true" data-linked={ticket.row.number} className={cn('py-2.5 text-body-lg leading-body-lg', RULE)}>
          <FirstLine row={ticket.row}><Named number={ticket.row.number}><span className="font-[var(--font-weight-emphasis)]">{ticket.row.title}</span></Named></FirstLine>
          <p className={cn('ml-15 text-body leading-body', TERTIARY)}>{t('this')}</p>
        </li>
        {(shows.after ? after : after.slice(0, TICKETS_AT_FIRST)).map(row)}
        {more('after', after.length - TICKETS_AT_FIRST)}
      </ul>
      {links === 'unread' || links?.goesOn ? <p data-testid="ticket-linked-goes-on" className={cn('pt-2.5 text-body leading-body', TERTIARY, RULE)}>{t('goesOn')}</p> : null}
    </Part>
  );
}

function MorePress({ isWhole, onPress, children }: { isWhole: boolean; onPress: () => void; children: ReactNode }) {
  const t = useTranslations('tickets');
  return <TextPress aria-expanded={isWhole} onClick={onPress}>{isWhole ? t('whyLess') : children}</TextPress>;
}

/** The first line of a row, with the state at its end. It has its height before the title is read. */
function FirstLine({ row, children }: { row: TicketRow | null; children: ReactNode }) {
  return (
    <div className="flex min-h-(--leading-body-lg) items-start gap-x-3.5">
      {children}
      {row ? <span className="flex h-(--leading-body-lg) flex-none items-center text-body leading-body"><Standing standing={standingOf(row)} /></span> : null}
    </div>
  );
}

function Named({ number, children }: { number: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 items-start">
      <span className={cn('w-15 flex-none text-body leading-body-lg tabular-nums', TERTIARY)}>{number}</span>
      <span className="min-w-0 flex-1 break-words">{children}</span>
    </span>
  );
}

function LinkedLine({ linked: { number, read, left, tookUp }, isAnswered, opened, onOpen }: { linked: LinkedRow; isAnswered: boolean; opened: string; onOpen: (number: string) => void }) {
  const t = useTranslations('tickets.line');
  const [isWhole, setWhole] = useState(false);
  const row = read?.kind === 'ticket' ? read.row : null;
  const lines: (string | TookUp)[] = [...left, ...tookUp];
  const text = (words: string) => ({ text: () => <Authored text={words} /> });
  const says = (line: string | TookUp) => {
    if (typeof line === 'string') return t.rich('left', text(line));
    return line.from === opened ? t.rich('took', text(line.text)) : t.rich('tookFrom', { ...text(line.text), ticket: line.from });
  };
  return (
    <li data-linked={number} className={cn('py-2.5 text-body-lg leading-body-lg', RULE)}>
      <FirstLine row={row}>
        {read === null ? <Named number={number}><span className={TERTIARY}>{t('deleted')}</span></Named> : (
          <TextPress lead onClick={() => onOpen(number)} className="min-w-0 flex-1 shrink items-start gap-0 whitespace-normal pt-0.5 text-left text-body-lg leading-body-lg font-normal">
            <Named number={number}>{row ? row.title : read || isAnswered ? <span className={TERTIARY}>{t('unread')}</span> : null}</Named>
          </TextPress>
        )}
      </FirstLine>
      {lines.length > 0 ? (
        <ul className="ml-15 text-body leading-body text-[color:var(--color-text-secondary)]">
          {(isWhole ? lines : lines.slice(0, LINES_AT_FIRST)).map((line, index) => <li key={index} className="break-words py-0.5">{says(line)}</li>)}
        </ul>
      ) : null}
      <Rest of={lines} isWhole={isWhole} onPress={() => setWhole(!isWhole)} className="ml-15 pt-0.5" />
    </li>
  );
}
