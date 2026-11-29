import { useRouter } from '@tanstack/react-router';
import { useCallback, useMemo } from 'react';
import {
  applyHomeRouteState,
  parseHomeRouteState,
  type HomeRouteState,
  type HomeSearch,
} from './url-state';
import { homeSearch } from '@/shared/lib/navigation/screen-searches';
import { useScreenSearch } from '@/shared/lib/navigation/use-screen-search';

export interface HomeRouteStateUpdateOptions {
  replace?: boolean;
}

/**
 * The map's state as the address holds it; an update is a router navigation from the current query.
 * Read through `useScreenSearch`: without it a panel closed beside its address write renders once
 * with the old query, and an effect reading that query opens it again.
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
  const router = useRouter();
  const screenSearch = useScreenSearch(search, homeSearch);
  const routeState = useMemo(() => parseHomeRouteState(screenSearch), [screenSearch]);

  const updateRouteState = useCallback(
    (
      updater:
        | Partial<HomeRouteState>
        | ((current: HomeRouteState) => HomeRouteState),
      options?: HomeRouteStateUpdateOptions,
    ) => {
      // The router builds on a navigation made earlier in the same event, so two updates compose,
      // and it adds no history entry for an address equal to the current one.
      void router.navigate({
        to: './',
        params: (current) => current,
        // The map's two routes share one validator, so the query on show is a `HomeSearch`.
        search: (current) => {
          const previous = current as HomeSearch;
          const state = parseHomeRouteState(previous);
          return applyHomeRouteState(previous, typeof updater === 'function' ? updater(state) : { ...state, ...updater });
        },
        replace: options?.replace,
        resetScroll: false,
      });
    },
    [router],
  );

  return [routeState, updateRouteState];
}
