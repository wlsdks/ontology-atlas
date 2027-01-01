import { useMatch, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

/** A path as two of them are compared: a screen's match may leave its last slash out. */
export const withoutTrailingSlash = (pathname: string) => pathname.replace(/\/+$/, '');

export interface ReplaceSearchOptions {
  /** The hash to write instead of keeping the current one. */
  hash?: string;
  /** Adds a history entry instead of writing in place, for a place the person went to: Back leads out of it. */
  addsHistoryEntry?: boolean;
}

/**
 * Rewrites the query of the screen on show in place: no history entry unless asked for one, the hash and
 * the scroll position kept. `update` receives the current query, every key this screen does not read included, so a key
 * another screen or script owns survives. A write made once the router already names another screen is
 * dropped, so a screen still mounted during a navigation cannot write its query onto the next one, or
 * call it off. The promise ends with the write, or at once when it is dropped.
 */
export function useReplaceSearch<Search extends object>(): (
  update: (previous: Search) => Search,
  options?: ReplaceSearchOptions,
) => Promise<void> {
  const router = useRouter();
  const screenPath = useMatch({ strict: false, select: (match) => withoutTrailingSlash(match.pathname) });
  return useCallback(
    async (update, options) => {
      if (withoutTrailingSlash(router.latestLocation.pathname) !== screenPath) return;
      await router.navigate({
        to: './',
        params: (current) => current,
        // The router hands over the query of the screen on show, which this hook's caller reads as `Search`.
        search: (current) => update(current as Search),
        hash: options?.hash ?? true,
        replace: options?.addsHistoryEntry !== true,
        resetScroll: false,
        hashScrollIntoView: false,
      });
    },
    [router, screenPath],
  );
}
