import { useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';

import { tabNamed } from './page-tab';

/** Over what was chosen before, in the list or in Relations. */
export const NOTHING_CHOSEN: TicketsSearch = { ticket: undefined, view: undefined, about: undefined, tab: undefined, line: undefined, part: undefined };

/**
 * Leads from `here` to another place of this page and adds a step, so Back returns. An address that names nothing
 * shows what was open last, which `to` is about to become, so `here` is written into it first.
 */
export function useStepSearch(): (here: TicketsSearch, to: TicketsSearch) => Promise<void> {
  const router = useRouter();
  const replaceSearch = useReplaceSearch<TicketsSearch>();
  return useCallback(
    async (here, to) => {
      const { pathname } = router.latestLocation;
      if (tabNamed(router.latestLocation.search as TicketsSearch) === undefined) await replaceSearch((previous) => ({ ...previous, ...NOTHING_CHOSEN, ...here }));
      if (router.latestLocation.pathname !== pathname) return;
      await router.navigate({ to: './', params: (current) => current, search: (current) => ({ ...current, ...NOTHING_CHOSEN, ...to }), resetScroll: false });
    },
    [router, replaceSearch],
  );
}
