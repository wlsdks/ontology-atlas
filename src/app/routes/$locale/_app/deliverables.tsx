import { createFileRoute, notFound } from '@tanstack/react-router';
import { DeliverablesPage, useOrganizationFolderOpen } from '@/views/organization';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'deliverables',
  title: { namespace: 'organization', key: 'deliverables.title' },
  description: { namespace: 'metadata', key: 'descriptions.deliverables' },
};

export const Route = createFileRoute('/$locale/_app/deliverables')({ staticData: { head }, component: DeliverablesRoute });

/** Only an organization folder has deliverables: a codebase folder lands where an unknown address does. */
function DeliverablesRoute() {
  if (useOrganizationFolderOpen() === 'codebase') throw notFound();
  return (
    <>
      <ScreenTitle head={head} />
      <DeliverablesPage />
    </>
  );
}
