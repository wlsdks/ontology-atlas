import { useCallback } from 'react';

import { moruShownPreference } from '@/features/moru';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { screenPathOf } from '@/shared/lib/navigation/app-address';
import { keepsRoute } from '@/shared/lib/navigation/nav-destination';
import { modalStands } from '@/shared/lib/overlays/escape-layers';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { usePageTalk } from '@/views/home';
import { isDockLent, useAppTalk, useIsTalkPieceHere } from '@/widgets/agent-talk-panel';

import { ON_THE_BAR, talkPlaceOf } from './screen-places';
import { TileOnTheBar } from './TileOnTheBar';
import { useRoomOnThePage } from './use-room-on-the-page';

const NEEDS_YOU = screenPathOf(DESTINATION_ADDRESS.forYou);

/** Offers the page on show to the app's talk. */
export function StandingPageTalk({ pathname }: { pathname: string }) {
  const { screens } = useAppTalk();
  const shown = useLatestRef(pathname);
  const isScreenOnShow = useCallback(() => talkPlaceOf(shown.current) === 'page' || isDockLent(), [shown]);
  const { isPanelOpen } = usePageTalk({ corner: ON_THE_BAR, listsRequests: keepsRoute(NEEDS_YOU, pathname), page: pathname, isScreenOnShow });
  const isMoruOff = !moruShownPreference.use();
  const isPieceHere = useIsTalkPieceHere();
  useRoomOnThePage(isPanelOpen);

  useTypingShortcuts([{
    combo: { key: 'j', meta: true },
    inFields: true,
    onFire: () => {
      if (!modalStands()) screens.press('turns');
    },
  }]);

  return isMoruOff && isPieceHere && !isPanelOpen ? <TileOnTheBar onPress={() => screens.press('flies')} /> : null;
}
