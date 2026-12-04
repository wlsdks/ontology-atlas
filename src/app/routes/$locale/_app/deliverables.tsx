import { createFileRoute } from '@tanstack/react-router';
import { NOT_FOUND_MESSAGES } from '@/i18n/not-found-messages';
import { DeliverablesPage, useOrganizationFolderOpen } from '@/views/organization';
import { NotFoundScreen } from '@/views/terminal-state';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'deliverables',
  title: { namespace: 'organization', key: 'deliverables.title' },
  description: { namespace: 'metadata', key: 'descriptions.deliverables' },
};

export const Route = createFileRoute('/$locale/_app/deliverables')({ staticData: { head }, component: DeliverablesRoute });

/**
 * Only an organization folder has deliverables: a codebase folder gets the screen an unknown address
 * gets, in the screen's place inside the shell, as `$.tsx` answers one. Drawn here rather than thrown:
 * the folder is known only while drawing, and a miss thrown then left the shell without its page.
 */
function DeliverablesRoute() {
  if (useOrganizationFolderOpen() === 'codebase') return <NotFoundScreen standaloneMessages={NOT_FOUND_MESSAGES} />;
  return (
    <>
      <ScreenTitle head={head} />
      <DeliverablesPage />
    </>
  );
}
