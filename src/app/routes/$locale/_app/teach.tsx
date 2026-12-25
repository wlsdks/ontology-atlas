import { createFileRoute, useLocation } from '@tanstack/react-router';
import { teachSearch } from '@/shared/lib/navigation/screen-searches';
import { TeachPage } from '@/views/teach-ai';
import { OrganizationOnly } from '../../-site/OrganizationOnly';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'teach',
  title: { namespace: 'navRail', key: 'teach' },
  description: { namespace: 'metadata', key: 'descriptions.teach' },
};

export const Route = createFileRoute('/$locale/_app/teach')({
  staticData: { head },
  validateSearch: teachSearch,
  component: TeachRoute,
});

/** Only an organization folder has jobs to teach (`OrganizationOnly`). */
function TeachRoute() {
  const { work } = Route.useSearch();
  const state = useLocation({ select: (location) => location.state });
  return (
    <OrganizationOnly>
      <ScreenTitle head={head} />
      <TeachPage work={work} handed={state.workToTeach} entry={state.__TSR_key} />
    </OrganizationOnly>
  );
}
