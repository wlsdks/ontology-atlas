import { useCallback } from 'react';

import { readOlderTickets } from './tauri-tickets';
import { useTicketPages, type TicketPages } from './use-ticket-pages';

/** The finished tickets that the list only counts, the newest first; nothing is read until they are asked for. */
export function useOlderTickets(repositoryPath: string, isAsked: boolean, stamp: string): TicketPages {
  const readPage = useCallback((skip: number) => readOlderTickets(repositoryPath, skip), [repositoryPath]);
  return useTicketPages(isAsked ? 'older' : null, readPage, stamp);
}
