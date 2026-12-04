import { createFileRoute } from '@tanstack/react-router';
import { OrganizationPage } from '@/views/organization';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'organization',
  title: { namespace: 'organization', key: 'title' },
  description: { namespace: 'metadata', key: 'descriptions.organization' },
};

export const Route = createFileRoute('/$locale/_app/organization')({ staticData: { head }, component: OrganizationRoute });

function OrganizationRoute() {
  return (
    <>
      <ScreenTitle head={head} />
      <OrganizationPage />
    </>
  );
}
