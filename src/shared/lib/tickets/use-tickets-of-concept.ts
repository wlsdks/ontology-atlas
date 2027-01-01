import { useCallback } from 'react';

import type { AskedMap } from '@/shared/contract/tickets';

import { readTicketsAbout } from './tauri-tickets';
import { useTicketPages, type TicketPages } from './use-ticket-pages';
import { useSteadyMap } from './use-tickets';

/**
 * The tickets about `concept`, finished ones too, fifty and the next fifty of them; `null` asks nothing. They are
 * read again when `stamp`, that of the repository's list, is another.
 */
export function useTicketsOfConcept(repositoryPath: string, concept: string | null, map: AskedMap | null, stamp: string): TicketPages {
  const steadyMap = useSteadyMap(map);
  const readPage = useCallback((skip: number) => readTicketsAbout(repositoryPath, { kind: 'concept', slug: concept!, map: steadyMap! }, skip), [repositoryPath, concept, steadyMap]);
  return useTicketPages(concept, steadyMap === null ? null : readPage, stamp);
}
