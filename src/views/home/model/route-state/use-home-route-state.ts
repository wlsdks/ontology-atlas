import { useLocation, useMatch } from '@tanstack/react-router';
import { useCallback, useMemo } from 'react';
import {
  applyHomeRouteState,
  parseHomeRouteState,
  type HomeRouteState,
  type HomeSearch,
} from './url-state';
import { parseSearch } from '@/shared/lib/navigation/atlas-search';
import { currentAddress, guardedHistoryWrite } from '@/shared/lib/navigation/history-write-guard';

export interface HomeRouteStateUpdateOptions {
  replace?: boolean;
}

const withoutTrailingSlash = (pathname: string) => pathname.replace(/\/+$/, '');

/**
 * The map's state as the address holds it. An update writes the next address through the history
 * door, and the router names that address in its location at once.
 *
 * The router hands the written query to the screen as `search` later, in a transition, after any
 * state set in the same event has rendered; so while the router's location still names this screen,
 * its query is read instead. Without it a panel closed beside its address write renders once with
 * the old query, and an effect reading that query opens it again. A location on another screen, the
 * next one during a navigation, falls back to the committed `search`.
 */
export function useHomeRouteState(search: HomeSearch): [
  HomeRouteState,
  (
    updater:
      | Partial<HomeRouteState>
      | ((current: HomeRouteState) => HomeRouteState),
    options?: HomeRouteStateUpdateOptions,
  ) => void,
] {
  const screenPath = useMatch({ strict: false, select: (match) => withoutTrailingSlash(match.pathname) });
  const latestSearch = useLocation({
    select: (location) => (withoutTrailingSlash(location.pathname) === screenPath ? location.searchStr : null),
  });
  const routeState = useMemo(
    () => parseHomeRouteState(latestSearch === null ? search : parseSearch(latestSearch)),
    [search, latestSearch],
  );

  const updateRouteState = useCallback(
    (
      updater:
        | Partial<HomeRouteState>
        | ((current: HomeRouteState) => HomeRouteState),
      options?: HomeRouteStateUpdateOptions,
    ) => {
      // Read fresh: two updates in one event must build on each other, not on the last render.
      const written = currentAddress();
      const query = new URLSearchParams(written.search);
      const current = parseHomeRouteState(parseSearch(written.search));
      const next =
        typeof updater === 'function'
          ? updater(current)
          : { ...current, ...updater };
      const params = applyHomeRouteState(query, next).toString();
      const nextUrl = params ? `${written.pathname}?${params}` : written.pathname;
      // An identical URL pushes nothing, or Back changes nothing on screen and reads as broken.
      if (nextUrl === `${written.pathname}${written.search}`) return;
      // Through the shared budget, or a runaway loop hits WebKit's 100-per-10s limit and throws
      // (`shared/lib/navigation/history-write-guard.ts`).
      guardedHistoryWrite(options?.replace ? 'replace' : 'push', nextUrl);
    },
    [],
  );

  return [routeState, updateRouteState];
}
