import type { AskedMap, PartNamed, ShowFile, TicketsOfLineInput, TicketsOverTimeInput } from '@/shared/contract/tickets';
import { call } from '@/shared/lib/atlas-client/call';

import type { Stamp } from './stamped-read';

/** The open tickets of the repository that `repositoryPath` lies in, and the last finished ones. */
export const readTickets = (repositoryPath: string, map: AskedMap | null) => call('tickets_list', { repositoryPath, map });

/** One ticket with everything written in it and the files its work changed. */
export const readTicket = (repositoryPath: string, number: string, map: AskedMap | null) => call('ticket_open', { repositoryPath, number, map });

/** The tickets one ticket is linked with, by the lines one left and another took up. */
export const readTicketLinks = (repositoryPath: string, number: string) => call('ticket_links', { repositoryPath, number });

/** Costs no read of a ticket. A ticket edited by hand in place may not move it. */
export const readTicketsStamp = (repositoryPath: string) => call('tickets_stamp', { repositoryPath });

export async function readStampOf(repositoryPath: string): Promise<Stamp> {
  const reply = await readTicketsStamp(repositoryPath);
  return reply.kind === 'ok' ? { kind: 'known', stamp: reply.value.stamp } : { kind: 'unknown' };
}

/** The tickets about a part of the code, finished ones too, from the `skip`th on; whether one is about it Rust alone says. */
export const readTicketsAbout = (repositoryPath: string, part: PartNamed, skip = 0) => call('tickets_search', { repositoryPath, text: '', skip, part });

/** The finished tickets that {@link readTickets} only counts, from the `skip`th on. */
export const readOlderTickets = (repositoryPath: string, skip: number) => call('tickets_search', { repositoryPath, text: '', skip, among: 'older' });

/** Where merged work often left its scope. */
export const readOutsideScope = (repositoryPath: string, map: AskedMap | null) => call('tickets_outside_scope', { repositoryPath, map });

/** The tickets behind one line, from the `skip`th on; those of its scope wherever they went where `to` is `null`. */
export const readTicketsOfLine = (input: TicketsOfLineInput) => call('tickets_of_line', input);

/** The newest 300 tickets in time, or those that ended up to a moment, and which of them changed the code of which. */
export const readTicketsOverTime = (input: TicketsOverTimeInput) => call('tickets_over_time', input);

/** Opens a ticket's file as text or shows it in its folder; `false` where nothing opened. */
export const showTicketFile = async (repositoryPath: string, number: string, how: ShowFile): Promise<boolean> => (await call('ticket_file_show', { repositoryPath, number, how })).kind === 'ok';
