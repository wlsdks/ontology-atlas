import { memo, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { WidenedFor } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import type { ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import type { TicketsOfLine } from '@/shared/lib/tickets/use-tickets-of-line';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { TextPress } from '@/shared/ui/controls/text-press';

import { HEAD_IN_OPENED, OPENED_HEAD, PRIMARY, TERTIARY } from './marks';
import { BeforeTickets, TICKET_GRID, TicketsBehind, useWaitSaid } from './TicketsBehind';

const REASONS_AT_FIRST = 3;

/** One line in words: how many tickets went that way, why some widened their scope for it, and all of them. */
export const OpenedLine = memo(function OpenedLine({ line, tickets, names, onOpen, onMap }: { line: ListedLine; tickets: TicketsOfLine; names: RelationWords; onOpen: (number: string) => void; onMap?: (key: string) => void }) {
  const t = useTranslations('tickets.relations');
  const showOnMap = useTranslations('tickets.place')('map');
  const { read, unread, readMore } = tickets;
  const isWaitSaid = useWaitSaid(read === null && unread === null);
  return (
    <>
      <h2 tabIndex={-1} data-opened-head className={cn(OPENED_HEAD, 'pr-10')}>{names.saidRich(line)}</h2>
      {onMap ? <div className="mt-3 flex h-9 items-center"><TextPress data-testid="tickets-line-on-map" onClick={() => onMap(line.key)}>{showOnMap}</TextPress></div> : null}
      <BeforeTickets tickets={tickets} isWaitSaid={isWaitSaid} />
      {read && !isWaitSaid ? (
        <>
          <h3 className={cn(HEAD_IN_OPENED, 'mb-1.5 mt-5')}>{read.widened > 0 ? t('widened', { n: read.widened }) : t('widenedNone')}</h3>
          <Reasons reasons={read.reasons} names={names} onOpen={onOpen} />
          <TicketsBehind rows={read.rows} count={read.changed} hasMore={read.hasMore} names={names} onOpen={onOpen} onMore={readMore} />
        </>
      ) : null}
    </>
  );
});

function Reasons({ reasons, names, onOpen }: { reasons: readonly WidenedFor[]; names: RelationWords; onOpen: (number: string) => void }) {
  const t = useTranslations('tickets');
  const [isWhole, setWhole] = useState(false);
  if (reasons.length === 0) return null;
  return (
    <>
      <ul data-testid="tickets-of-line-reasons">
        {(isWhole ? reasons : reasons.slice(0, REASONS_AT_FIRST)).map(({ ticket, widenedAt, why }) => (
          <li key={`${ticket} ${widenedAt} ${why}`} className={cn(TICKET_GRID, 'items-baseline')}>
            <span><TextPress className="font-normal tabular-nums" onClick={() => onOpen(ticket)}>{ticket}</TextPress></span>
            <span className={cn('min-w-0 break-words text-body-lg leading-body-lg', PRIMARY)}><AuthoredText text={t('quote', { words: why })} codeClassName="font-mono text-body" /></span>
            <span className={cn('whitespace-nowrap pl-4 text-body tabular-nums', TERTIARY)}>{names.day(widenedAt)}</span>
          </li>
        ))}
      </ul>
      {reasons.length > REASONS_AT_FIRST ? (
        <div className="border-t border-[color:var(--color-border-soft)] py-2.25"><TextPress aria-expanded={isWhole} onClick={() => setWhole(!isWhole)}>{isWhole ? t('whyLess') : t('whyMore', { count: reasons.length - REASONS_AT_FIRST })}</TextPress></div>
      ) : null}
    </>
  );
}
