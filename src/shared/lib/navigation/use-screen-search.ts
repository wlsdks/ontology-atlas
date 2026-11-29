import { useLocation, useMatch } from '@tanstack/react-router';
import { useMemo } from 'react';

const withoutTrailingSlash = (pathname: string) => pathname.replace(/\/+$/, '');

/**
 * The screen's query as of the router's latest navigation, for a screen whose next render must already
 * show its own address write: state set in the same event (a panel closed, a role marked), or focus a
 * key moved to the tab it selects.
 *
 * The router names a navigation in its location at once but hands the query to the screen as `search`
 * later, in a transition, after any state set in the same event has rendered. So while the router's
 * location still names this screen, its query is read instead, validated as the route validates it. A
 * location on another screen, the next one during a navigation, falls back to the committed `search`.
 */
export function useScreenSearch<Search extends object>(
  search: Search,
  validateSearch: (raw: Record<string, unknown>) => Search,
): Search {
  const screenPath = useMatch({ strict: false, select: (match) => withoutTrailingSlash(match.pathname) });
  const latestSearch = useLocation({
    select: (location) =>
      withoutTrailingSlash(location.pathname) === screenPath ? (location.search as Record<string, unknown>) : null,
  });
  return useMemo(
    () => (latestSearch === null ? search : { ...latestSearch, ...validateSearch(latestSearch) }),
    [latestSearch, search, validateSearch],
  );
}
