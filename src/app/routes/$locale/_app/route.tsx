import { createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';

import { AppLocaleLayout } from '@/app-providers/router/AppLocaleLayout';
import { loadWorkbenchCatalog } from '@/i18n/workbench-catalog';

const StandaloneNotFound = lazy(() => import('@/app-providers/router/StandaloneNotFound'));

/**
 * The installed app's screens: the shell, the vault and the workbench's catalog around each. The
 * catalog is loaded here, before the layout renders, so no screen shows a raw key.
 */
export const Route = createFileRoute('/$locale/_app')({
  beforeLoad: async ({ params }) => ({ workbenchMessages: await loadWorkbenchCatalog(params.locale) }),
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
  const { workbenchMessages } = Route.useRouteContext();
  return <AppLocaleLayout locale={locale} messages={workbenchMessages} />;
}
