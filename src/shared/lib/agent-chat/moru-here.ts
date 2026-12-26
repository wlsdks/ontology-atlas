import { useSyncExternalStore } from 'react';

let isHere = false;
const listeners = new Set<() => void>();

/**
 * Whether Moru stands on the screen or sits in its panel's header. One figure, one place: what else
 * would draw him or tell the same state steps out meanwhile.
 */
export const moruHere = {
  tell(here: boolean) {
    if (isHere === here) return;
    isHere = here;
    listeners.forEach((listener) => listener());
  },
  read: () => isHere,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const useMoruHere = (): boolean => useSyncExternalStore(moruHere.subscribe, moruHere.read, () => false);
