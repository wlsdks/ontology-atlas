import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';
import { AgentsSetup } from '@/app-providers/agents-workspace';
import { harnessSearch } from '@/shared/lib/navigation/screen-searches';
import { HarnessPage } from '@/views/architecture';
import { RouteLoadingFallback } from '@/shared/ui';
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
  component: ArchitectureRoute,
});

/** Harness, whose Setup view is the Agents page on a codebase folder (`AgentsSetup`). */
function ArchitectureRoute() {
  const search = Route.useSearch();
  return (
    <>
      <ScreenTitle head={head} />
      <Suspense fallback={<RouteLoadingFallback />}><HarnessPage search={search} setup={<AgentsSetup search={search} />} /></Suspense>
    </>
  );
}
