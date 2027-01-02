import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';

import type { MonitorAddress, MonitorTab } from './monitor-view';

/** Work as the rail opens it. */
export const PLAIN_ADDRESS: MonitorAddress = { tab: 'sessions', session: null, task: null };

export function addressOf(search: MonitorSearch): MonitorAddress {
  const session = search.session ?? null;
  // `resources` names no screen: it opens the panel of this computer over the tasks.
  if (search.view !== 'worktrees' && search.view !== 'while-closed') return { tab: 'sessions', session, task: search.task ?? null };
  return { tab: search.view, session, task: null };
}

/** The query that says `address`, over `previous` so a key another screen owns survives. The task named there stays until a place opens: only `nameTask` writes one. */
export function searchWith(previous: MonitorSearch, { tab, session }: MonitorAddress): MonitorSearch {
  return {
    ...previous,
    view: tab === 'sessions' ? undefined : tab,
    session: session ?? undefined,
    task: tab === 'sessions' ? previous.task : undefined,
  };
}

/** Another tab with the same session, or with `to`'s. */
export function addressOnTab(address: MonitorAddress, tab: MonitorTab, to: { session?: string | null } = {}): MonitorAddress {
  return { tab, session: to.session === undefined ? address.session : to.session, task: null };
}
