import { createFileRoute } from '@tanstack/react-router';
import { OrganizationMapPage } from '@/views/organization-map';
import { OrganizationOnly } from '../../-site/OrganizationOnly';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'organization-map',
  title: { namespace: 'navRail', key: 'map' },
  description: { namespace: 'metadata', key: 'descriptions.organizationMap' },
};

export const Route = createFileRoute('/$locale/_app/organization-map')({
  staticData: { head },
  component: OrganizationMapRoute,
});

function OrganizationMapRoute() {
  return (
    <OrganizationOnly website="page">
      <ScreenTitle head={head} />
      <OrganizationMapPage />
    </OrganizationOnly>
  );
}
