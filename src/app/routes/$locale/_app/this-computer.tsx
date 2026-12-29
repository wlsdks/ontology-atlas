import { createFileRoute } from '@tanstack/react-router';
import { computerSearch } from '@/shared/lib/navigation/screen-searches';
import { ThisComputerPage } from '@/views/this-computer';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'this-computer',
  title: { namespace: 'thisComputer', key: 'title' },
  description: { namespace: 'metadata', key: 'descriptions.thisComputer' },
};

export const Route = createFileRoute('/$locale/_app/this-computer')({
  staticData: { head },
  validateSearch: computerSearch,
  component: ThisComputerRoute,
});

function ThisComputerRoute() {
  const search = Route.useSearch();
  return (
    <>
      <ScreenTitle head={head} />
      <ThisComputerPage search={search} />
    </>
  );
}
