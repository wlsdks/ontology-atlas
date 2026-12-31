import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';

export type PageTab = 'list' | 'relations';

/** The tab an address says; `undefined` where it says none, and the one last shown stands. */
export function tabNamed({ tab, view, ticket, place }: TicketsSearch): PageTab | undefined {
  if (tab === 'relations' || view === 'left-again') return 'relations';
  return view !== undefined || ticket !== undefined || place !== undefined ? 'list' : undefined;
}
