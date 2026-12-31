import { useTranslations } from 'use-intl';

import type { MergedTicket, PartPlace } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import { RowList } from '@/shared/ui/controls/row-list';
import { PlaceName } from '@/shared/ui/marks/place-name';

import { ticketWent } from '../../model/relations/ticket-went';
import { FOCUS, PRIMARY, SECONDARY, TERTIARY } from './marks';

/** The number, then the two columns of the picture with the space between them. */
const GRID = 'grid grid-cols-[3.5rem_minmax(0,1fr)_4rem_minmax(0,1fr)] @wide/page:grid-cols-[3.5rem_minmax(0,1fr)_6rem_minmax(0,1fr)]';
const QUATERNARY = 'text-[color:var(--color-text-quaternary)]';

/** Too few tickets to tell what happens often: each with where it was meant for and what else it changed. */
export function FewTickets({ tickets, names, onOpen }: { tickets: readonly MergedTicket[]; names: RelationWords; onOpen: (number: string) => void }) {
  const t = useTranslations('tickets.relations');
  return (
    <>
      <div className={cn(GRID, 'pb-2 text-body leading-body', TERTIARY)}>
        <span className="col-start-2">{t('from')}</span>
        <span className="col-start-4">{t('to')}</span>
      </div>
      <RowList label={t('titleFew')} testId="tickets-relations-few">
        {tickets.map((ticket) => <li key={ticket.number}><FewRow ticket={ticket} names={names} onOpen={onOpen} /></li>)}
      </RowList>
    </>
  );
}

function FewRow({ ticket, names, onOpen }: { ticket: MergedTicket; names: RelationWords; onOpen: (number: string) => void }) {
  const t = useTranslations('tickets.relations');
  const { number, title, landedAt } = ticket;
  const { scope, went } = ticketWent(ticket, usePageFolds('wide') ? 1 : 2);
  return (
    <button type="button" data-row data-few-row={number} onClick={() => onOpen(number)} className={cn(GRID, 'w-full border-t border-[color:var(--color-border-soft)] pb-2.5 pt-2.25 text-left transition-colors hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]', FOCUS)}>
      <span className={cn('text-body leading-body-lg tabular-nums', TERTIARY)}>{number}</span>
      <span className="col-span-3 flex min-w-0 items-baseline gap-3 leading-body-lg">
        <span className={cn('min-w-0 flex-1 truncate text-body-lg leading-body-lg', PRIMARY)}>{title}</span>
        <span className={cn('flex-none whitespace-nowrap text-body tabular-nums', TERTIARY)}>{names.day(landedAt)}</span>
      </span>
      <span className={cn('col-start-2 flex h-5 min-w-0 items-center gap-3 text-body leading-body', SECONDARY)}>
        {scope.kind === 'places' ? <><span className="sr-only">{t('from')}</span><Places {...scope} names={names} /></> : scope.kind === 'no-scope' ? <span className={cn('truncate', QUATERNARY)}>{t('noScope')}</span> : null}
      </span>
      <span className="relative h-5">{went.kind === 'outside' ? <Arrow /> : null}</span>
      <span className={cn('flex h-5 min-w-0 items-center gap-3 text-body leading-body', SECONDARY)}>
        {'places' in went ? <><span className="sr-only">{t('to')}</span><Places {...went} names={names} /></> : went.kind === 'not-told' ? null : <span className={cn('truncate', QUATERNARY)}>{t(went.kind)}</span>}
      </span>
    </button>
  );
}

function Places({ places, more, names }: { places: readonly PartPlace[]; more: number; names: RelationWords }) {
  return (
    <>
      {places.map((place, at) => <PlaceName key={at} name={names.shortOf(place)} pathClassName="text-code leading-body" />)}
      {more > 0 ? <span className={cn('flex-none tabular-nums', TERTIARY)}>+{more}</span> : null}
    </>
  );
}

const Arrow = () => (
  <span aria-hidden data-arrow>
    <span className="absolute left-3 right-5.25 top-[9px] h-0.5 bg-[color:var(--color-status-warning)]" />
    <svg width={9} height={9} className="absolute right-3 top-[5.5px] fill-[color:var(--color-status-warning)]"><path d="M9 4.5L0 0v9Z" /></svg>
  </span>
);
