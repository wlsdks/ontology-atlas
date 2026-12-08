import { createFileRoute } from '@tanstack/react-router';
import { DeliverablesPage } from '@/views/organization';
import { OrganizationOnly } from '../../-site/OrganizationOnly';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'deliverables',
  title: { namespace: 'organization', key: 'deliverables.title' },
  description: { namespace: 'metadata', key: 'descriptions.deliverables' },
};

export const Route = createFileRoute('/$locale/_app/deliverables')({ staticData: { head }, component: DeliverablesRoute });

/** Only an organization folder has deliverables (`OrganizationOnly`). */
function DeliverablesRoute() {
  return (
    <OrganizationOnly>
      <ScreenTitle head={head} />
      <DeliverablesPage />
    </OrganizationOnly>
  );
}
