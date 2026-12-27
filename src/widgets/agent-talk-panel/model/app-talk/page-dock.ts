import { useCallback, useLayoutEffect, useSyncExternalStore } from 'react';

import type { AgentDockHost } from '@/shared/ui/agent-dock/talk-head';

import type { TalkSessionTold } from '../../ui/chat-panel/chat-panel-props';
import type { PanelPress } from './talk-types';

interface PageDoor {
  isOpen: boolean;
  /** Opens or hides the page's own conversation as the page does it. */
  toggle: () => void;
}

/** A page's own docked conversation, for Moru who stands for it as he does for the app's talk elsewhere. */
export interface PageDock {
  isOpen: boolean;
  /** The conversation's name among those the app keeps; null until it has been docked. */
  conversation: string | null;
  /** Whom the dock folds into; null while nobody stands for it. */
  host: AgentDockHost | null;
}

interface ToldTalk {
  folder: string;
  told: TalkSessionTold | null;
}

/** One page is on show at a time, so there is one dock. Its conversations outlive it, and what they told with them. */
function createPageDocks() {
  const listeners = new Set<() => void>();
  let door: PageDoor | null = null;
  let docked: string | null = null;
  let host: AgentDockHost | null = null;
  let dock: PageDock | null = null;
  let told: ReadonlyMap<string, ToldTalk> = new Map();
  let openOnArrival = false;
  let pressed: PanelPress = 'cuts';
  const tell = () => {
    if (!door) dock = null;
    else if (!dock || dock.isOpen !== door.isOpen || dock.conversation !== docked || dock.host !== host) dock = { isOpen: door.isOpen, conversation: docked, host };
    else return;
    listeners.forEach((listener) => listener());
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: () => dock,
    show(next: PageDoor) {
      if (!door) openOnArrival = next.isOpen;
      door = next;
      tell();
    },
    leave() {
      door = null;
      tell();
    },
    dock(conversation: string) {
      docked = conversation;
      tell();
      return () => {
        docked = null;
        tell();
      };
    },
    standFor(next: AgentDockHost) {
      host = next;
      tell();
      return () => {
        host = null;
        tell();
      };
    },
    hear(conversation: string, folder: string, session: TalkSessionTold | null) {
      told = new Map(told).set(conversation, { folder, told: session });
      listeners.forEach((listener) => listener());
    },
    toldBy: (conversation: string | null): ToldTalk | undefined => (conversation === null ? undefined : told.get(conversation)),
    press(press: PanelPress) {
      pressed = press;
      door?.toggle();
    },
    wasOpenOnArrival: () => openOnArrival,
    takePress() {
      const press = pressed;
      pressed = 'cuts';
      return press;
    },
  };
}

export const pageDocks = createPageDocks();

const nothing = () => null;

export const usePageDock = (): PageDock | null => useSyncExternalStore(pageDocks.subscribe, pageDocks.read, nothing);

/** Names the page's own conversation to whoever stands for its dock while the page is on show. */
export function useShownPageDoor({ isOpen, toggle }: PageDoor): void {
  useLayoutEffect(() => pageDocks.leave, []);
  useLayoutEffect(() => {
    pageDocks.show({ isOpen, toggle });
  });
}

/** For the conversation a page docks: returns what its panel tells of its session. */
export function useDockedConversation(conversation: string, folder: string): (told: TalkSessionTold | null) => void {
  useLayoutEffect(() => pageDocks.dock(conversation), [conversation]);
  return useCallback((told) => pageDocks.hear(conversation, folder, told), [conversation, folder]);
}
