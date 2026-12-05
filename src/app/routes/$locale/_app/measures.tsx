import { createFileRoute } from '@tanstack/react-router';
import { NOT_FOUND_MESSAGES } from '@/i18n/not-found-messages';
import { measuresSearch } from '@/shared/lib/navigation/screen-searches';
import { MeasuresPage } from '@/views/organization-measures';
import { useOrganizationFolderOpen } from '@/views/organization';
import { NotFoundScreen } from '@/views/terminal-state';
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

/**
 * Only an organization folder has measures: a codebase folder gets the screen an unknown address
 * gets, in the screen's place inside the shell, as the Deliverables route answers one.
 */
function MeasuresRoute() {
  const search = Route.useSearch();
  if (useOrganizationFolderOpen() === 'codebase') return <NotFoundScreen standaloneMessages={NOT_FOUND_MESSAGES} />;
  return (
    <>
      <ScreenTitle head={head} />
      <MeasuresPage search={search} />
    </>
  );
}
