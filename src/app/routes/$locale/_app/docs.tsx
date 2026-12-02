import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';
import { MapDocumentsWorkspace } from '@/app-providers/map-documents-workspace';
import { librarySearch } from '@/shared/lib/navigation/screen-searches';
import { RouteLoadingFallback } from '@/shared/ui';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'docs',
  title: { namespace: 'metadata', key: 'pages.docs' },
  description: { namespace: 'metadata', key: 'descriptions.docs' },
};

export const Route = createFileRoute('/$locale/_app/docs')({
  staticData: { head },
  validateSearch: librarySearch,
  component: DocsRoute,
});

function DocsRoute() {
  const search = Route.useSearch();
  return (
    <>
      <ScreenTitle head={head} />
      <Suspense fallback={<RouteLoadingFallback />}><MapDocumentsWorkspace search={search} /></Suspense>
    </>
  );
}
