import { useLayoutEffect } from 'react';

import { moruShownPreference } from '@/features/moru';
import { PAGE_RIGHT_ROOM_VAR, RIGHT_DOCK_WIDTH_VAR, TITLE_BAR_END_ROOM_VAR } from '@/shared/lib/overlays/right-dock-reserve';
import { useAppTalk } from '@/widgets/agent-talk-panel';

/** His body or his door, 24 from the edge and 12 from what the bar holds. */
const HIS_ROOM = '88px';
const HIS_DOORS_ROOM = '128px';

/** His place at the end of the title bar of a page that docks its own conversation; its dock takes its own room. */
export function useRoomOnTheTitleBar(isKept: boolean) {
  useLayoutEffect(() => {
    if (!isKept) return undefined;
    const { style } = document.documentElement;
    style.setProperty(TITLE_BAR_END_ROOM_VAR, HIS_ROOM);
    return () => {
      style.removeProperty(TITLE_BAR_END_ROOM_VAR);
    };
  }, [isKept]);
}

/** What a page leaves free: the open panel's width beside it, else his place at the end of its title bar. */
export function useRoomOnThePage(isPanelOpen: boolean) {
  const { width } = useAppTalk().runtimes.chatWidth;
  const isMoruOff = !moruShownPreference.use();
  useLayoutEffect(() => {
    const panel = `${Math.round(width)}px`;
    const room = isPanelOpen
      ? { [PAGE_RIGHT_ROOM_VAR]: panel, [RIGHT_DOCK_WIDTH_VAR]: panel }
      : { [TITLE_BAR_END_ROOM_VAR]: isMoruOff ? HIS_DOORS_ROOM : HIS_ROOM };
    const { style } = document.documentElement;
    for (const [name, value] of Object.entries(room)) style.setProperty(name, value);
    return () => {
      for (const name of Object.keys(room)) style.removeProperty(name);
    };
  }, [isMoruOff, isPanelOpen, width]);
}
