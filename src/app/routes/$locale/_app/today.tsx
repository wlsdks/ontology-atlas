import { createFileRoute } from '@tanstack/react-router';
import { TodayPage } from '@/views/organization-today';
import { OrganizationOnly } from '../../-site/OrganizationOnly';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'today',
  title: { namespace: 'organization', key: 'today.title' },
  description: { namespace: 'metadata', key: 'descriptions.today' },
};

export const Route = createFileRoute('/$locale/_app/today')({
  staticData: { head },
  component: TodayRoute,
});

/** Only an organization folder has a day to read (`OrganizationOnly`). */
function TodayRoute() {
  return (
    <OrganizationOnly>
      <ScreenTitle head={head} />
      <TodayPage />
    </OrganizationOnly>
  );
}
