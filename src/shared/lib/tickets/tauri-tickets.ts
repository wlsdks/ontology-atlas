import type { AskedMap, ShowFile } from '@/shared/contract/tickets';
import { call } from '@/shared/lib/atlas-client/call';

/** The open tickets of the repository that `repositoryPath` lies in, and the last finished ones. */
export const readTickets = (repositoryPath: string, map: AskedMap | null) => call('tickets_list', { repositoryPath, map });

/** One ticket with everything written in it and the files its work changed. */
export const readTicket = (repositoryPath: string, number: string, map: AskedMap | null) => call('ticket_open', { repositoryPath, number, map });

/** Costs no read of a ticket. A ticket edited by hand in place may not move it. */
export const readTicketsStamp = (repositoryPath: string) => call('tickets_stamp', { repositoryPath });

/** Opens a ticket's file as text or shows it in its folder; `false` where nothing opened. */
export const showTicketFile = async (repositoryPath: string, number: string, how: ShowFile): Promise<boolean> => (await call('ticket_file_show', { repositoryPath, number, how })).kind === 'ok';
