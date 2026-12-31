import { useNavigate, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch } from '@/shared/lib/navigation/app-address';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { HOME_QUERY_KEYS, type TicketsSearch } from '@/shared/lib/navigation/screen-searches';

import { tabNamed } from './page-tab';

/** Over what was chosen before, in the list or in Relations. */
export const NOTHING_CHOSEN: TicketsSearch = { ticket: undefined, view: undefined, about: undefined, tab: undefined, line: undefined, part: undefined };

/** Whether the page still stands, once `here` is what its address names: one that names nothing shows what was open last, which a step is about to change. */
function useHereWritten(): (here: TicketsSearch) => Promise<boolean> {
  const router = useRouter();
  const replaceSearch = useReplaceSearch<TicketsSearch>();
  return useCallback(
    async (here) => {
      const { pathname } = router.latestLocation;
      if (tabNamed(router.latestLocation.search as TicketsSearch) === undefined) await replaceSearch((previous) => ({ ...previous, ...NOTHING_CHOSEN, ...here }));
      return router.latestLocation.pathname === pathname;
    },
    [router, replaceSearch],
  );
}

/** Leads from `here` to another place of this page and adds a step, so Back returns. */
export function useStepSearch(): (here: TicketsSearch, to: TicketsSearch) => Promise<void> {
  const router = useRouter();
  const writeHere = useHereWritten();
  return useCallback(
    async (here, to) => {
      if (!(await writeHere(here))) return;
      await router.navigate({ to: './', params: (current) => current, search: (current) => ({ ...current, ...NOTHING_CHOSEN, ...to }), resetScroll: false });
    },
    [router, writeHere],
  );
}

/** Leads from an opened line to the same line on the map, and Back returns to it here. */
export function useStepToMap(): (here: TicketsSearch, line: string) => Promise<void> {
  const navigate = useNavigate({ from: '/$locale' });
  const writeHere = useHereWritten();
  return useCallback(
    async (here, line) => {
      if (await writeHere(here)) await navigate(withSearch(DESTINATION_ADDRESS.map, { [HOME_QUERY_KEYS.lens]: 'outside', [HOME_QUERY_KEYS.line]: line }));
    },
    [navigate, writeHere],
  );
}
