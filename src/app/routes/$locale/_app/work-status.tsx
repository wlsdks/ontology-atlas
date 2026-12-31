import { createFileRoute } from '@tanstack/react-router';
import { isTauri } from '@tauri-apps/api/core';
import { monitorSearch } from '@/shared/lib/navigation/screen-searches';
import { WorkStatusPage } from '@/views/work-status';
import { redirectRetiredWorkChart } from '../../-redirects/retired-work-chart';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'work-status',
  title: { namespace: 'workStatus', key: 'title' },
  description: { namespace: 'metadata', key: 'descriptions.workStatus' },
};

export const Route = createFileRoute('/$locale/_app/work-status')({
  staticData: { head },
  validateSearch: monitorSearch,
  beforeLoad: ({ params, location }) => redirectRetiredWorkChart(params.locale, location.search),
  loader: () => (isTauri() ? loadAllOfWork() : undefined),
  component: WorkStatusRoute,
});

/** The last screen stands until it is here. A part that did not come is said by the page itself. */
const loadAllOfWork = () =>
  import('@/views/work-status').then(({ loadWorkScreen }) => loadWorkScreen()).then(() => undefined, () => undefined);

function WorkStatusRoute() {
  const search = Route.useSearch();
  return (
    <>
      <ScreenTitle head={head} />
      <WorkStatusPage search={search} />
    </>
  );
}
