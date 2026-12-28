import { useEffect, useMemo } from 'react';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import { arrivingSession } from '@/shared/lib/navigation/session-arrival';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { hasRouteFocus } from '@/shared/ui/routing/route-focus-manager';

/**
 * Work's query, with the session that was open where the menu opens the work: it names none, on
 * another screen or on Work itself. Any other plain address means none, and a press in the menu bar
 * opens its own. The session is written into the address, so Back finds it there.
 */
export function useKeptSession(search: MonitorSearch, root: string): MonitorSearch {
  const [kept, keep] = useArrivalMemory<string | null>(`work-status:session:${root}`, null);
  const isMenus = hasRouteFocus(search) && search.view === undefined && search.session === undefined;
  const session = isMenus && arrivingSession.read() === null ? kept : null;
  // The first frame shows it already; the address says it from the next one.
  const shown = useMemo(() => (session === null ? search : { ...search, session }), [search, session]);
  const replaceSearch = useReplaceSearch<MonitorSearch>();
  useEffect(() => {
    if (session !== null) replaceSearch(previous => ({ ...previous, session }));
  }, [replaceSearch, session]);
  const open = shown.session ?? null;
  useEffect(() => {
    if (kept !== open) keep(open);
  }, [kept, keep, open]);
  return shown;
}
