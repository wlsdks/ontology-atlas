import { useEffect, useSyncExternalStore } from 'react';

import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** By conversation: the screen that shows it, as its panel says now. */
const talks = new Map<string, () => AppAddress | null>();
const listeners = new Set<() => void>();
const announce = () => listeners.forEach((listener) => listener());

/** Tells where the conversation on this panel is shown, for the app at work on the rail. */
export function usePublishHandTalk(conversation: string | null, door: AppAddress | null): void {
  const latest = useLatestRef(door);
  useEffect(() => {
    if (conversation === null) return;
    const read = () => latest.current;
    talks.set(conversation, read);
    announce();
    return () => {
      if (talks.get(conversation) !== read) return;
      talks.delete(conversation);
      announce();
    };
  }, [conversation, latest]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether a panel holds a conversation that can have the hand. */
export const useIsHandTalkHere = (): boolean => useSyncExternalStore(subscribe, () => talks.size > 0, () => false);

/** Null for a conversation no panel holds, as a terminal's. */
export const doorOfHandTalk = (conversation: string): AppAddress | null => talks.get(conversation)?.() ?? null;
