import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';

import { isOnTheChosenAccount } from '@/features/agent-talk';

const listeners = new Set<() => void>();
let isAsked = false;
const set = (next: boolean) => {
  isAsked = next;
  listeners.forEach((listener) => listener());
};

/** The person pressed Open chat beside the choice of an account: the account they see chosen there is to answer. */
export const askForChosenAccount = () => set(true);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const read = () => isAsked;

/**
 * Begins a new chat once for that press where the one that stands is answered by another account. `opened` is the
 * conversation on the screen, `null` while none stands or it is still looked for.
 */
export function useChatOnChosenAccount({ folder, isItsPanel, opened, isBlank, newChat }: {
  folder: string | null;
  isItsPanel: boolean;
  opened: string | null;
  /** Nothing was said and nothing is looked for, so the next message begins on the chosen account. */
  isBlank: boolean;
  newChat: () => void;
}) {
  const wanted = useSyncExternalStore(subscribe, read, read) && isItsPanel;
  const begin = useEffectEvent((asked: string) => {
    // The person may have gone to another chat in the meantime.
    if (asked === opened) newChat();
  });
  useEffect(() => {
    if (!wanted || folder === null || (opened === null && !isBlank)) return;
    set(false);
    if (opened !== null) void isOnTheChosenAccount({ folder, fix: null }, opened).then((isOnIt) => { if (!isOnIt) begin(opened); });
  }, [folder, isBlank, opened, wanted]);
}
