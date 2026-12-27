import { useSyncExternalStore } from 'react';

let standing = 0;
const listeners = new Set<() => void>();

/**
 * Whether Moru stands on the screen or sits in its panel's header. One figure, one place: what else
 * would draw him or tell the same state steps out meanwhile.
 */
export const moruHere = {
  /** He stands until the returned function is called; as one screen goes the next may have him already. */
  stand(): () => void {
    standing += 1;
    listeners.forEach((listener) => listener());
    return () => {
      standing -= 1;
      listeners.forEach((listener) => listener());
    };
  },
  read: () => standing > 0,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const useMoruHere = (): boolean => useSyncExternalStore(moruHere.subscribe, moruHere.read, () => false);
