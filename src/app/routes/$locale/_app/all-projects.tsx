import { lazy, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'all-projects',
  title: { namespace: 'projects', key: 'all.title' },
  description: { namespace: 'projects', key: 'all.lead' },
};

const AllProjectsPage = lazy(() => import('@/views/all-projects').then((module) => ({ default: module.AllProjectsPage as () => ReactNode })));

export const Route = createFileRoute('/$locale/_app/all-projects')({
  staticData: { head },
  component: AllProjectsRoute,
});

function AllProjectsRoute() {
  return (
    <>
      <ScreenTitle head={head} />
      <SilentSuspense><AllProjectsPage /></SilentSuspense>
    </>
  );
}
