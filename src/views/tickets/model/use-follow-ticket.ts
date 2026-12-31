import { useRouter } from '@tanstack/react-router';

import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';

/** Opens another ticket as a step of its own, so that Back returns to `opened`. The list replaces instead. */
export function useFollowTicket(opened: string): (number: string) => void {
  const router = useRouter();
  const replaceSearch = useReplaceSearch<TicketsSearch>();
  return (number) => {
    // The address may leave out which ticket is open, and Back would then come to the one that was open last.
    void replaceSearch((previous) => ({ ...previous, ticket: opened })).then(() =>
      // The query of the screen on show, as `useReplaceSearch` hands it over.
      router.navigate({ to: './', params: (current) => current, search: (current) => ({ ...(current as TicketsSearch), ticket: number }), resetScroll: false }),
    );
  };
}
