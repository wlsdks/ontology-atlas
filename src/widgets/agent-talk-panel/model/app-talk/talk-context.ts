import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from 'react';

import type { TalkScreens } from './talk-screens';
import type { TalkDoors, TalkOffer, TalkRuntimes, TalkTold } from './talk-types';
import { useTalkRequestsGivenBack } from './use-talk-requests-given-back';

export interface AppTalk {
  /** The open folder, whose talk this is. */
  folder: string | null;
  doors: TalkDoors;
  runtimes: TalkRuntimes;
  screens: TalkScreens;
}

export const TalkContext = createContext<AppTalk | null>(null);

/** The app's one talk, which outlives a change of screen. */
export function useAppTalk(): AppTalk {
  const talk = useContext(TalkContext);
  if (!talk) throw new Error('useAppTalk needs the shell around it');
  return talk;
}

/** Stands the talk beside this screen while it is on show. */
export function useTalkScreen(offer: TalkOffer): void {
  const { screens, doors, runtimes } = useAppTalk();
  // A request can be pressed before the talk's panel is there to look after it.
  useTalkRequestsGivenBack({
    vaultRoot: offer.folder, runtimeId: runtimes.agentRuntime?.id ?? null, asked: offer.asked, ownKey: offer.own?.key ?? null,
    request: runtimes.agentOpeningRequest, setRequest: runtimes.setAgentOpeningRequest,
    // The seat stays for the next screen, whose conversation is not the question's.
    isHandedOver: () => offer.asked === null && screens.isSeated(),
  });
  useLayoutEffect(() => () => screens.leave(), [screens]);
  useLayoutEffect(() => {
    // The three together: doors read apart would open the panel for a screen that has not yet said how.
    screens.show({ offer, doors, runtimes });
  });
}

/** Whether the talk's panel and Moru can be drawn; until then a screen keeps a door of its own to it. */
export function useIsTalkPieceHere(): boolean {
  const { screens } = useAppTalk();
  return useSyncExternalStore(screens.subscribe, screens.isPieceHere, screens.isPieceHere);
}

/** What the talk tells of itself, for the marks a screen draws of it. */
export function useTalkTold(): TalkTold {
  const { screens } = useAppTalk();
  return useSyncExternalStore(screens.subscribe, screens.told, screens.told);
}
