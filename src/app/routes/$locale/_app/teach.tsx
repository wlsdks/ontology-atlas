import { createFileRoute } from '@tanstack/react-router';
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
  component: TeachRoute,
});

/** Only an organization folder has jobs to teach (`OrganizationOnly`). */
function TeachRoute() {
  return (
    <OrganizationOnly>
      <ScreenTitle head={head} />
      <TeachPage />
    </OrganizationOnly>
  );
}
