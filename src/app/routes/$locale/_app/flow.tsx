import { createFileRoute } from '@tanstack/react-router';
import { NOT_FOUND_MESSAGES } from '@/i18n/not-found-messages';
import { FlowPage } from '@/views/organization-flow';
import { useOrganizationFolderOpen } from '@/views/organization';
import { NotFoundScreen } from '@/views/terminal-state';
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

/**
 * Only an organization folder has a flow: a codebase folder gets the screen an unknown address
 * gets, in the screen's place inside the shell, as the Measures route answers one.
 */
function FlowRoute() {
  if (useOrganizationFolderOpen() === 'codebase') return <NotFoundScreen standaloneMessages={NOT_FOUND_MESSAGES} />;
  return (
    <>
      <ScreenTitle head={head} />
      <FlowPage />
    </>
  );
}
