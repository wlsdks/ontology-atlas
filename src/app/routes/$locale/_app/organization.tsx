import { createFileRoute } from '@tanstack/react-router';
import { organizationSearch } from '@/shared/lib/navigation/screen-searches';
import { OrganizationPage } from '@/views/organization';
import { OrganizationOnly } from '../../-site/OrganizationOnly';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'organization',
  title: { namespace: 'organization', key: 'title' },
  description: { namespace: 'metadata', key: 'descriptions.organization' },
};

export const Route = createFileRoute('/$locale/_app/organization')({
  staticData: { head },
  validateSearch: organizationSearch,
  component: OrganizationRoute,
});

function OrganizationRoute() {
  const search = Route.useSearch();
  return (
    <OrganizationOnly website="page">
      <ScreenTitle head={head} />
      <OrganizationPage search={search} />
    </OrganizationOnly>
  );
}
