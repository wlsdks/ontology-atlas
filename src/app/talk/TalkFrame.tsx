import { useContext, useSyncExternalStore } from 'react';

import { TalkContext, type AppTalk } from '@/widgets/acp-chat-panel';

import { leavesWithScreen, TalkSeat } from './TalkSeat';

const nothing = () => null;
const no = () => false;
const never = () => 0;

/** The talk beside the pane, outside the screen in it. A screen of a folder that is gone leaves nothing. */
export function TalkFrame() {
  const talk = useContext(TalkContext);
  return talk ? <OfferedSeat {...talk} /> : null;
}

function OfferedSeat({ folder, screens }: AppTalk) {
  const view = useSyncExternalStore(screens.subscribe, screens.read, nothing);
  const isOnShow = useSyncExternalStore(screens.subscribe, screens.isOnShow, no);
  const visit = useSyncExternalStore(screens.subscribe, screens.visits, never);
  if (!view || view.offer.folder !== folder || (!isOnShow && leavesWithScreen(view.offer))) return null;
  return (
    <div className="relative w-0 shrink-0">
      <TalkSeat key={folder} {...view} visit={visit} isOnShow={isOnShow} />
    </div>
  );
}
