import { createFileRoute } from '@tanstack/react-router';
import { ticketsSearch } from '@/shared/lib/navigation/screen-searches';
import { TicketsPage } from '@/views/tickets';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'tickets',
  title: { namespace: 'tickets', key: 'title' },
  description: { namespace: 'metadata', key: 'descriptions.tickets' },
};

export const Route = createFileRoute('/$locale/_app/tickets')({
  staticData: { head },
  validateSearch: ticketsSearch,
  component: TicketsRoute,
});

function TicketsRoute() {
  return (
    <>
      <ScreenTitle head={head} />
      <TicketsPage search={Route.useSearch()} />
    </>
  );
}
