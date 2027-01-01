import { useMemo } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type { RowRead, TicketInTime, TicketRow } from '@/shared/contract/tickets';
import { standingOf, type TicketStanding } from '@/shared/lib/tickets/ticket-standing';

import { saysItsState } from '../../../model/relations/picture/laid-pages';
import type { PlacedTicket } from '../../../model/relations/picture/layout';
import type { Measure } from '../../../model/relations/picture/paper';
import { TABS_PX } from '../../../model/relations/picture/measures';
import type { RewritesOf } from '../../../model/relations/picture/rewrites-of';
import { standingTime } from '../../Standing';
import type { TicketWords } from '../../use-ticket-words';

const MINUTE_MS = 60_000;
const MINUTES_OF_AN_HOUR = 60;
/** The mark and its space before the word of a state, and what stands beside both. */
const BESIDE_STATE_PX = { wide: 44, narrow: 43 } as const;
/** Of how long it took, its foot included. */
const TOOK_PX = 21;

/** How a state is called by what the picture was told, where the list does not have the ticket. */
function standingToldOf({ state, endedAt }: TicketInTime): TicketStanding {
  if (state === 'merged' || state === 'gone' || state === 'not-known') return state;
  if (state === 'not-taken') return 'not-begun';
  if (state === 'waits-for-you') return 'waits';
  if (endedAt !== null) return 'done';
  return state === 'working' ? 'works' : 'rests';
}

export interface TicketShown {
  name: string;
  standing: TicketStanding | null;
  since: string | null;
  took: string | null;
}

/** What is written on a ticket and what a voice says of it, by the newest answer: the picture stands, its words go on. */
export function useTicketShown(tickets: ReadonlyMap<string, TicketInTime>, rows: readonly RowRead[], rewritesOf: (number: string) => RewritesOf, words: TicketWords, measure: Measure) {
  const all = useTranslations('tickets');
  const t = useTranslations('tickets.relations');
  const format = useFormatter();
  const locale = useLocale();
  const rowOf = useMemo(() => new Map(rows.flatMap((read) => (read.kind === 'ticket' ? [[read.row.number, read.row] as const] : []))), [rows]);
  const list = useMemo(() => new Intl.ListFormat(locale, { type: 'unit' }), [locale]);

  const long = (ms: number): string => {
    const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
    const [hours, rest] = [Math.floor(minutes / MINUTES_OF_AN_HOUR), minutes % MINUTES_OF_AN_HOUR];
    const unit = (value: number, of: 'hour' | 'minute') => format.number(value, { style: 'unit', unit: of, unitDisplay: locale === 'en' ? 'narrow' : 'short' });
    return [hours > 0 ? unit(hours, 'hour') : null, rest > 0 || hours === 0 ? unit(rest, 'minute') : null].filter(Boolean).join(' ');
  };
  const standing = (ticket: TicketInTime, row: TicketRow | undefined) => (row ? standingOf(row) : standingToldOf(ticket));
  const nameOf = (number: string, title: string, state: string): string => {
    const ticket = tickets.get(number);
    const { by, of } = rewritesOf(number);
    const numbers = (changed: RewritesOf['by']) => list.format(changed.map((each) => each.number));
    return [
      `${number}, ${title}`,
      state,
      by.length > 0 ? t('picture.said.changedBy', { tickets: numbers(by) }) : null,
      of.length > 0 ? t('picture.said.changed', { tickets: numbers(of) }) : null,
      ticket && ticket.left > 0 ? all('history.left', { count: ticket.left }) : null,
      ticket && ticket.leftForPerson > 0 ? t('panel.forPerson', { n: ticket.leftForPerson }) : null,
    ].filter(Boolean).join('. ');
  };
  return {
    untaken: (number: string, title: string): string => nameOf(number, title, all('standing.not-begun')),
    shown: ({ ticket: { number, title, beganMs, endedMs, isOpen }, form, width, height, paperPx }: PlacedTicket, stubPx: number): TicketShown => {
      const ticket = tickets.get(number);
      const row = rowOf.get(number);
      const now = ticket ? standing(ticket, row) : 'merged';
      const state = all(`standing.${now}`);
      // One that was open as the picture was made keeps the room for its state, and says what it came to.
      const isSaid = isOpen && form !== 'slim';
      const time = isSaid && row ? standingTime(row, words) : null;
      const room = form === 'wide' ? width - stubPx - BESIDE_STATE_PX.wide : width - BESIDE_STATE_PX.narrow;
      const isOver = ticket !== undefined && !saysItsState(ticket) && ticket.endedAt !== null;
      return {
        name: nameOf(number, title, isOver ? t('picture.said.ended', { time: words.clock(ticket.endedAt!) }) : [state, row ? standingTime(row, words) : null].filter(Boolean).join(' ')),
        standing: isSaid ? now : null,
        since: time !== null && measure(`${state} ${time}`) <= room ? time : null,
        took: !isOpen && form !== 'slim' && paperPx < height && height - paperPx >= TOOK_PX + (ticket?.leftForPerson ? TABS_PX : 0) ? t('picture.took', { time: long(endedMs - beganMs) }) : null,
      };
    },
    long,
  };
}
