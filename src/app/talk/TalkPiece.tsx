import { useLayoutEffect, useSyncExternalStore } from 'react';

import type { TalkScreens, TalkView } from '@/widgets/agent-talk-panel';

import { MoruBesideThePanel } from './moru/MoruBesideThePanel';
import { useMoru } from './moru/use-moru';
import { leavesWithScreen, TalkSeat } from './TalkSeat';

export { StandingPageDock } from './page-talk/StandingPageDock';
export { StandingPageTalk } from './page-talk/StandingPageTalk';

/** All that is drawn of the app's talk: its panel and Moru. Its code and its words come after the first screen's (`talk-piece.ts`). */
export function TalkPiece({ view, screens, isOnShow }: { view: TalkView; screens: TalkScreens; isOnShow: boolean }) {
  const { offer } = view;
  const visit = useSyncExternalStore(screens.subscribe, screens.visits, screens.visits);
  const entriesOnArrival = useSyncExternalStore(screens.subscribe, screens.entriesOnArrival, screens.entriesOnArrival);
  const moru = useMoru({ view, isOnShow, screens });
  const isSeated = isOnShow || !leavesWithScreen(offer);
  useLayoutEffect(() => (isSeated ? screens.seat() : undefined), [isSeated, screens]);
  return (
    <>
      {!isSeated ? null : (
        <div className="relative w-0 shrink-0">
          <TalkSeat key={offer.folder} {...view} host={moru.host} visit={visit} entriesOnArrival={entriesOnArrival} isOnShow={isOnShow} />
        </div>
      )}
      {moru.isHere ? (
        <MoruBesideThePanel
          moruRef={moru.moruRef}
          talk={moru.talk}
          isPanelOpen={offer.isPanelOpen}
          corner={offer.moru.corner}
          arrival={offer.moru.arrival}
          listsRequests={offer.moru.listsRequests}
          onPress={moru.press}
          onTakenOff={moru.sentOff}
          onShowConcept={offer.onSelect}
        />
      ) : null}
    </>
  );
}
