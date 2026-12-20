import { createFileRoute } from '@tanstack/react-router';
import { ForYouAddress } from '@/views/for-you';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

/** An app screen: a plain browser sees the app-only page at this address (`AppAddressFaces`). */
const forYouHead: ScreenHead = {
  kind: 'card',
  path: 'for-you',
  title: { namespace: 'workStatus', key: 'title' },
  description: { namespace: 'metadata', key: 'descriptions.workStatus' },
};

export const Route = createFileRoute('/$locale/_app/for-you')({ staticData: { head: forYouHead }, component: ForYouRoute });

/** For you is Agents' Needs input group: the address opens it (`ForYouAddress`). */
function ForYouRoute() {
  return (
    <>
      <ScreenTitle head={forYouHead} />
      <ForYouAddress />
    </>
  );
}
