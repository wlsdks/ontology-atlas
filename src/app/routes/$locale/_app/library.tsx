import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';
import { LibraryWorkspace } from '@/app-providers/library-workspace';
import { librarySearch } from '@/shared/lib/navigation/screen-searches';
import { RouteLoadingFallback } from '@/shared/ui';
import { redirectRetiredLibraryTab } from '../../-redirects/retired-library-tab';
import { MenuScreen } from '../../-site/OrganizationOnly';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'library',
  title: { namespace: 'library', key: 'title' },
  description: { namespace: 'metadata', key: 'descriptions.library' },
};

export const Route = createFileRoute('/$locale/_app/library')({
  staticData: { head },
  validateSearch: librarySearch,
  beforeLoad: ({ params, search, location }) => redirectRetiredLibraryTab(params.locale, search, location.hash),
  component: LibraryRoute,
});

function LibraryRoute() {
  const search = Route.useSearch();
  return (
    <MenuScreen screen="library">
      <ScreenTitle head={head} />
      <Suspense fallback={<RouteLoadingFallback />}><LibraryWorkspace search={search} /></Suspense>
    </MenuScreen>
  );
}
