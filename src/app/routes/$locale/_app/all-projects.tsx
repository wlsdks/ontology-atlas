import { lazy, type ReactNode } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'all-projects',
  title: { namespace: 'projects', key: 'all.title' },
  description: { namespace: 'projects', key: 'all.lead' },
};

/** Without the switch the address leads to the map, and the screen's code is in no build. */
const AllProjectsPage = lazy(() =>
  import.meta.env.ATLAS_PUBLIC_SEVERAL_PROJECTS === 'on'
    ? import('@/views/all-projects').then((module) => ({ default: module.AllProjectsPage as () => ReactNode }))
    : Promise.resolve({ default: (): ReactNode => null }),
);

export const Route = createFileRoute('/$locale/_app/all-projects')({
  staticData: { head },
  beforeLoad: ({ params }) => {
    if (import.meta.env.ATLAS_PUBLIC_SEVERAL_PROJECTS !== 'on') throw redirect({ to: '/$locale/topology/', params, replace: true });
  },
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
