import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';
import { harnessSearch } from '@/shared/lib/navigation/screen-searches';
import { HarnessPage } from '@/views/architecture';
import { RouteLoadingFallback } from '@/shared/ui';
import { redirectRetiredSetupView } from '../../-redirects/retired-setup-view';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'architecture',
  title: { namespace: 'harness', key: 'title' },
  description: { namespace: 'harness', key: 'explainer' },
};

export const Route = createFileRoute('/$locale/_app/architecture')({
  staticData: { head },
  validateSearch: harnessSearch,
  beforeLoad: ({ params, location }) => redirectRetiredSetupView(params.locale, location.search, location.hash),
  component: ArchitectureRoute,
});

function ArchitectureRoute() {
  const search = Route.useSearch();
  return (
    <>
      <ScreenTitle head={head} />
      <Suspense fallback={<RouteLoadingFallback />}><HarnessPage search={search} /></Suspense>
    </>
  );
}
