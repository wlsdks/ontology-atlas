import { useRouter } from '@tanstack/react-router';

import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';

import { focusOnThisStep, nameOfOpened, pressOnLinked } from './focus-by-step';

/**
 * Opens another ticket as a step of its own, so that Back returns to `opened` and to the press in it. The list
 * replaces instead. The press goes away with `opened`, so focus goes to the name of the ticket that comes.
 */
export function useFollowTicket(opened: string): (number: string) => void {
  const router = useRouter();
  const replaceSearch = useReplaceSearch<TicketsSearch>();
  return (number) => {
    // The address may leave out which ticket is open, and Back would then come to the one that was open last.
    void replaceSearch((previous) => ({ ...previous, ticket: opened })).then(async () => {
      focusOnThisStep(router.history, pressOnLinked(opened, number), 'on-return');
      // The query of the screen on show, as `useReplaceSearch` hands it over.
      await router.navigate({ to: './', params: (current) => current, search: (current) => ({ ...(current as TicketsSearch), ticket: number }), resetScroll: false });
      if ((router.latestLocation.search as TicketsSearch).ticket === number) focusOnThisStep(router.history, nameOfOpened(number), 'now-and-on-return');
    });
  };
}
