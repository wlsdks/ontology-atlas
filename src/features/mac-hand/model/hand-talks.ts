import { useEffect } from 'react';

import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** By conversation: the screen that shows it, as its panel says now. */
const talks = new Map<string, () => AppAddress | null>();

/** Tells where the conversation on this panel is shown, for the app at work on the rail. */
export function usePublishHandTalk(conversation: string | null, door: AppAddress | null): void {
  const latest = useLatestRef(door);
  useEffect(() => {
    if (conversation === null) return;
    const read = () => latest.current;
    talks.set(conversation, read);
    return () => {
      if (talks.get(conversation) === read) talks.delete(conversation);
    };
  }, [conversation, latest]);
}

/** Null for a conversation no panel holds, as a terminal's. */
export const doorOfHandTalk = (conversation: string): AppAddress | null => talks.get(conversation)?.() ?? null;
