import { useMemo } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { RowRead, TicketInTime, TicketRow } from '@/shared/contract/tickets';
import { standingOf, type TicketStanding } from '@/shared/lib/tickets/ticket-standing';

import { saysItsState } from '../../../model/relations/picture/laid-pages';
import type { PlacedTicket } from '../../../model/relations/picture/layout';
import type { Measure } from '../../../model/relations/picture/paper';
import type { RewritesOf } from '../../../model/relations/picture/rewrites-of';
import { standingTime } from '../../Standing';
import type { TicketWords } from '../../use-ticket-words';
import { ranFor, shortDuration, useLongDuration } from './durations';
import { LABEL_OF_BODY } from './use-picture-type';

/** The mark and its space before the word of a state, and what stands beside both. */
const BESIDE_STATE_PX = { wide: 44, narrow: 43 } as const;
/** What stays free around how long it took: on a stub at the left, and beside the number on one across, where an arrow can drop onto its right end. */
const AROUND_TOOK_PX = { wide: 4, narrow: 39 } as const;

/** Whether words fit beside each other on a stub at the left. */
export const isOneLineOfStub = (words: string, stubPx: number, measure: Measure): boolean => measure(words) * LABEL_OF_BODY + AROUND_TOOK_PX.wide <= stubPx;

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
  /** How long it took, in one unit. */
  took: string | null;
}

/** What is written on a ticket and what a voice says of it, by the newest answer: the picture stands, its words go on. */
export function useTicketShown(tickets: ReadonlyMap<string, TicketInTime>, rows: readonly RowRead[], rewritesOf: (number: string) => RewritesOf, words: TicketWords, measure: Measure) {
  const all = useTranslations('tickets');
  const t = useTranslations('tickets.relations');
  const locale = useLocale();
  const rowOf = useMemo(() => new Map(rows.flatMap((read) => (read.kind === 'ticket' ? [[read.row.number, read.row] as const] : []))), [rows]);
  const list = useMemo(() => new Intl.ListFormat(locale, { type: 'unit' }), [locale]);

  const longDuration = useLongDuration();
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
    shown: ({ ticket: { number, title, isOpen }, form, width }: PlacedTicket, stubPx: number): TicketShown => {
      const ticket = tickets.get(number);
      const row = rowOf.get(number);
      const now = ticket ? standing(ticket, row) : 'merged';
      const state = all(`standing.${now}`);
      // One that was open as the picture was made keeps the room for its state, and says what it came to.
      const isSaid = isOpen && form !== 'slim';
      const time = isSaid && row ? standingTime(row, words) : null;
      const room = form === 'wide' ? width - stubPx - BESIDE_STATE_PX.wide : width - BESIDE_STATE_PX.narrow;
      const isOver = ticket !== undefined && !saysItsState(ticket) && ticket.endedAt !== null;
      const ms = ranFor(ticket);
      const took = ms === null ? null : shortDuration(ms, locale);
      return {
        name: nameOf(number, title, isOver ? [t('picture.said.ended', { time: words.clock(ticket.endedAt!) }), ms === null ? null : longDuration(ms)].filter(Boolean).join('. ') : [state, row ? standingTime(row, words) : null].filter(Boolean).join(' ')),
        standing: isSaid ? now : null,
        since: time !== null && measure(`${state} ${time}`) <= room ? time : null,
        took: took !== null && form !== 'slim' && (form === 'wide' ? 0 : measure(number) * LABEL_OF_BODY) + measure(took) * LABEL_OF_BODY + AROUND_TOOK_PX[form] <= (form === 'wide' ? stubPx : width) ? took : null,
      };
    },
  };
}
