import { useEffect, useMemo, useState } from 'react';

import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { hasRouteFocus } from '@/shared/ui/routing/route-focus-manager';

import type { MonitorTab } from './monitor-view';

/**
 * Monitor's query, on the tab the person left it on when the menu opens it: the menu names no tab,
 * while a plain address from another door (Needs you's waiting sessions) means Sessions. The tab is
 * written into the address, so Back finds it there; a plain address reached on the page stays Sessions.
 */
export function useKeptTab(search: MonitorSearch, vaultRoot: string | null): MonitorSearch {
  const memory = `${vaultRoot ?? ''}:work-status-tab`;
  const [arrival] = useState(() => {
    const plain = search.view === undefined && search.session === undefined && hasRouteFocus(search);
    const left = plain ? readArrivalMemory<MonitorTab>(memory) : undefined;
    return { search, view: left === 'sessions' ? undefined : left };
  });
  // The first frame is already the kept tab; the address says it from the next one.
  const shown = useMemo(
    () => (arrival.view !== undefined && search === arrival.search ? { ...search, view: arrival.view } : search),
    [arrival, search],
  );
  const replaceSearch = useReplaceSearch<MonitorSearch>();
  useEffect(() => {
    if (arrival.view !== undefined) replaceSearch(previous => ({ ...previous, view: arrival.view }));
  }, [arrival, replaceSearch]);
  const tab = shown.view ?? 'sessions';
  useEffect(() => writeArrivalMemory(memory, tab), [memory, tab]);
  return shown;
}
