import { useLayoutEffect } from 'react';

import { moruShownPreference, moruSizePreference, ROOM_ON_THE_TITLE_BAR } from '@/features/moru';
import { PAGE_RIGHT_ROOM_VAR, RIGHT_DOCK_WIDTH_VAR, TITLE_BAR_END_ROOM_VAR } from '@/shared/lib/overlays/right-dock-reserve';
import { useAppTalk } from '@/widgets/agent-talk-panel';

const HIS_DOORS_ROOM = `${ROOM_ON_THE_TITLE_BAR.hisDoor}px`;

const useHisRoom = () => `${moruSizePreference.use() === 'large' ? ROOM_ON_THE_TITLE_BAR.hisLargest : ROOM_ON_THE_TITLE_BAR.him}px`;

/** His place at the end of the title bar of a page that docks its own conversation; its dock takes its own room. */
export function useRoomOnTheTitleBar(isKept: boolean) {
  const hisRoom = useHisRoom();
  useLayoutEffect(() => {
    if (!isKept) return undefined;
    const { style } = document.documentElement;
    style.setProperty(TITLE_BAR_END_ROOM_VAR, hisRoom);
    return () => {
      style.removeProperty(TITLE_BAR_END_ROOM_VAR);
    };
  }, [hisRoom, isKept]);
}

/** What a page leaves free: the open panel's width beside it, else his place at the end of its title bar. */
export function useRoomOnThePage(isPanelOpen: boolean) {
  const { width } = useAppTalk().runtimes.chatWidth;
  const hisRoom = useHisRoom();
  const isMoruOff = !moruShownPreference.use();
  useLayoutEffect(() => {
    const panel = `${Math.round(width)}px`;
    const room = isPanelOpen
      ? { [PAGE_RIGHT_ROOM_VAR]: panel, [RIGHT_DOCK_WIDTH_VAR]: panel }
      : { [TITLE_BAR_END_ROOM_VAR]: isMoruOff ? HIS_DOORS_ROOM : hisRoom };
    const { style } = document.documentElement;
    for (const [name, value] of Object.entries(room)) style.setProperty(name, value);
    return () => {
      for (const name of Object.keys(room)) style.removeProperty(name);
    };
  }, [hisRoom, isMoruOff, isPanelOpen, width]);
}
