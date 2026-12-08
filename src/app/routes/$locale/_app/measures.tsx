import { createFileRoute } from '@tanstack/react-router';
import { measuresSearch } from '@/shared/lib/navigation/screen-searches';
import { MeasuresPage } from '@/views/organization-measures';
import { OrganizationOnly } from '../../-site/OrganizationOnly';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'measures',
  title: { namespace: 'organization', key: 'measures.title' },
  description: { namespace: 'metadata', key: 'descriptions.measures' },
};

export const Route = createFileRoute('/$locale/_app/measures')({
  staticData: { head },
  validateSearch: measuresSearch,
  component: MeasuresRoute,
});

/** Only an organization folder has measures (`OrganizationOnly`). */
function MeasuresRoute() {
  const search = Route.useSearch();
  return (
    <OrganizationOnly>
      <ScreenTitle head={head} />
      <MeasuresPage search={search} />
    </OrganizationOnly>
  );
}
