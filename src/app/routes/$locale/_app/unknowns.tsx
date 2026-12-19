import { createFileRoute } from '@tanstack/react-router';
import { unknownsSearch } from '@/shared/lib/navigation/screen-searches';
import { UnknownsPage } from '@/views/unknowns';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'unknowns',
  title: { namespace: 'unknowns', key: 'title' },
  description: { namespace: 'metadata', key: 'descriptions.unknowns' },
};

export const Route = createFileRoute('/$locale/_app/unknowns')({ staticData: { head }, validateSearch: unknownsSearch, component: UnknownsRoute });

function UnknownsRoute() {
  const search = Route.useSearch();
  return (
    <>
      <ScreenTitle head={head} />
      <UnknownsPage search={search} />
    </>
  );
}
