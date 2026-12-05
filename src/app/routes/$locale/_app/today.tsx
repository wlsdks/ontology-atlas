import { createFileRoute } from '@tanstack/react-router';
import { NOT_FOUND_MESSAGES } from '@/i18n/not-found-messages';
import { TodayPage } from '@/views/organization-today';
import { useOrganizationFolderOpen } from '@/views/organization';
import { NotFoundScreen } from '@/views/terminal-state';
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

/**
 * Only an organization folder has a day to read: a codebase folder gets the screen an unknown
 * address gets, in the screen's place inside the shell, as the Measures route answers one.
 */
function TodayRoute() {
  if (useOrganizationFolderOpen() === 'codebase') return <NotFoundScreen standaloneMessages={NOT_FOUND_MESSAGES} />;
  return (
    <>
      <ScreenTitle head={head} />
      <TodayPage />
    </>
  );
}
