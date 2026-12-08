import { createFileRoute } from '@tanstack/react-router';
import { FlowPage } from '@/views/organization-flow';
import { OrganizationOnly } from '../../-site/OrganizationOnly';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'flow',
  title: { namespace: 'navRail', key: 'flow' },
  description: { namespace: 'metadata', key: 'descriptions.flow' },
};

export const Route = createFileRoute('/$locale/_app/flow')({
  staticData: { head },
  component: FlowRoute,
});

/** Only an organization folder has a flow (`OrganizationOnly`). */
function FlowRoute() {
  return (
    <OrganizationOnly>
      <ScreenTitle head={head} />
      <FlowPage />
    </OrganizationOnly>
  );
}
