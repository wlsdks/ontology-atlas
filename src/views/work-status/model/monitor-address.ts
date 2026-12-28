import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';

import type { MonitorAddress, MonitorTab } from './monitor-view';

/** Monitor as the rail opens it. */
export const PLAIN_ADDRESS: MonitorAddress = { tab: 'sessions', session: null, task: null, unit: 'cpu', span: null, at: null };

/** What the query says; Timeline's own keys count on Timeline only. */
export function addressOf(search: MonitorSearch): MonitorAddress {
  // `resources` names no screen: it opens the panel of this computer over the tasks.
  const tab = search.view === undefined || search.view === 'resources' ? 'sessions' : search.view;
  const session = search.session ?? null;
  if (tab === 'sessions') return { ...PLAIN_ADDRESS, session, task: search.task ?? null };
  if (tab !== 'timeline') return { ...PLAIN_ADDRESS, tab, session };
  return {
    tab,
    session,
    task: null,
    unit: search.unit ?? 'cpu',
    span: search.span === '5' ? 5 : search.span === '15' ? 15 : null,
    at: search.at === undefined ? null : Number(search.at),
  };
}

/** The query that says `address`, over `previous` so a key another screen owns survives. The task named there stays until a place opens: only `nameTask` writes one. */
export function searchWith(previous: MonitorSearch, address: MonitorAddress): MonitorSearch {
  const timeline = address.tab === 'timeline';
  return {
    ...previous,
    view: address.tab === 'sessions' ? undefined : address.tab,
    session: address.session ?? undefined,
    task: address.tab === 'sessions' ? previous.task : undefined,
    unit: timeline && address.unit === 'memory' ? 'memory' : undefined,
    span: timeline && address.span !== null ? (address.span === 5 ? '5' : '15') : undefined,
    at: timeline && address.at !== null ? String(Math.round(address.at)) : undefined,
  };
}

/** Another tab with the same session, or with `to`'s; a moment is named only by who opens Timeline at it, its unit and span as it was left. */
export function addressOnTab(address: MonitorAddress, tab: MonitorTab, to: Partial<Omit<MonitorAddress, 'tab' | 'task'>> = {}): MonitorAddress {
  return { ...PLAIN_ADDRESS, ...to, tab, session: to.session === undefined ? address.session : to.session };
}
