import { createFileRoute } from '@tanstack/react-router';
import { ForYouPage, ForYouUnlessOrganization } from '@/views/for-you';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

/** An app screen: a plain browser sees the app-only page at this address (`AppAddressFaces`). */
const forYouHead: ScreenHead = {
  kind: 'card',
  path: 'for-you',
  title: { namespace: 'forYou', key: 'title' },
  description: { namespace: 'forYou', key: 'lede' },
};

export const Route = createFileRoute('/$locale/_app/for-you')({ staticData: { head: forYouHead }, component: ForYouRoute });

/** An organization folder's own For you is Today, so there the address opens Today and says why. */
function ForYouRoute() {
  return (
    <ForYouUnlessOrganization>
      <ScreenTitle head={forYouHead} />
      <ForYouPage />
    </ForYouUnlessOrganization>
  );
}
