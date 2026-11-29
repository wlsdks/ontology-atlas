import { useMatch, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

const withoutTrailingSlash = (pathname: string) => pathname.replace(/\/+$/, '');

export interface ReplaceSearchOptions {
  /** The hash to write instead of keeping the current one. */
  hash?: string;
}

/**
 * Rewrites the query of the screen on show in place: no history entry, the hash and the scroll position
 * kept. `update` receives the current query, every key this screen does not read included, so a key
 * another screen or script owns survives. A write made once the router already names another screen is
 * dropped, so a screen still mounted during a navigation cannot write its query onto the next one.
 */
export function useReplaceSearch<Search extends object>(): (
  update: (previous: Search) => Search,
  options?: ReplaceSearchOptions,
) => void {
  const router = useRouter();
  const screenPath = useMatch({ strict: false, select: (match) => withoutTrailingSlash(match.pathname) });
  return useCallback(
    (update, options) => {
      if (withoutTrailingSlash(router.latestLocation.pathname) !== screenPath) return;
      void router.navigate({
        to: './',
        params: (current) => current,
        // The router hands over the query of the screen on show, which this hook's caller reads as `Search`.
        search: (current) => update(current as Search),
        hash: options?.hash ?? true,
        replace: true,
        resetScroll: false,
        hashScrollIntoView: false,
      });
    },
    [router, screenPath],
  );
}
