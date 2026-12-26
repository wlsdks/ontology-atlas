import { createContext, useContext, useLayoutEffect } from 'react';

import type { TalkScreens } from './talk-screens';
import type { TalkDoors, TalkOffer, TalkRuntimes } from './talk-types';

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
  useLayoutEffect(() => () => screens.leave(), [screens]);
  useLayoutEffect(() => {
    // The three together: doors read apart would open the panel for a screen that has not yet said how.
    screens.show({ offer, doors, runtimes });
  });
}
