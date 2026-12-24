import { createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';

import { AppLocaleLayout } from '@/app-providers/router/AppLocaleLayout';
import { workbenchNamespacesFor } from '@/i18n/workbench-namespaces';

const StandaloneNotFound = lazy(() => import('@/app-providers/router/StandaloneNotFound'));

/**
 * The installed app's screens: the shell, the vault and the workbench's messages around each. Every
 * navigation runs this first: it fetches the layout's namespaces and the matched screen's in one go,
 * before either renders, so no screen shows a raw key and no screen waits on two fetches in a row.
 */
export const Route = createFileRoute('/$locale/_app')({
  beforeLoad: async ({ params, matches }) => {
    // Imported here, not at the top: the map of every locale's namespace files then rides with the layout's
    // own chunk, which the router fetches beside this, instead of with the first script.
    const { FEATURE_NAMESPACES, loadWorkbenchMessages } = await import('@/i18n/workbench-catalog');
    await loadWorkbenchMessages(params.locale, [...workbenchNamespacesFor(matches.map((match) => match.routeId)), ...FEATURE_NAMESPACES]);
  },
  component: AppRoute,
  // TanStack renders this in the screen's place, outside the layout and its messages, so it carries
  // its own words (`StandaloneNotFound`) instead of reading the workbench's.
  notFoundComponent: () => (
    <Suspense fallback={null}>
      <StandaloneNotFound />
    </Suspense>
  ),
});

function AppRoute() {
  const { locale } = Route.useParams();
  return <AppLocaleLayout locale={locale} />;
}
