import { useEffect, useMemo, useState } from 'react';

import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { hasRouteFocus } from '@/shared/ui/routing/route-focus-manager';
import { useTabKeptOnMenuPress } from '@/shared/ui/routing/use-tab-kept-on-menu-press';

import type { MonitorTab } from './monitor-view';

/**
 * Monitor's query, on the tab the person left it on when the menu opens it, and on the one on show
 * when the menu is pressed on Monitor itself: the menu names no tab, while a plain address from
 * another door (Needs you's waiting sessions) means Sessions. The tab is written into the address,
 * so Back finds it there; a plain address reached on the page stays Sessions.
 */
export function useKeptTab(search: MonitorSearch, vaultRoot: string | null): MonitorSearch {
  const memory = `${vaultRoot ?? ''}:work-status-tab`;
  const [left] = useState(() => readArrivalMemory<MonitorTab>(memory) ?? 'sessions');
  const named = search.view ?? (search.session === undefined ? undefined : 'sessions');
  const { tab, pressed } = useTabKeptOnMenuPress<MonitorTab>(search, named, hasRouteFocus(search) ? left : 'sessions');
  const view = pressed && tab !== 'sessions' ? tab : undefined;
  // The first frame is already the kept tab; the address says it from the next one.
  const shown = useMemo(() => (view === undefined ? search : { ...search, view }), [search, view]);
  const replaceSearch = useReplaceSearch<MonitorSearch>();
  useEffect(() => {
    if (view !== undefined) replaceSearch(previous => ({ ...previous, view }));
  }, [replaceSearch, view]);
  useEffect(() => writeArrivalMemory(memory, tab), [memory, tab]);
  return shown;
}
