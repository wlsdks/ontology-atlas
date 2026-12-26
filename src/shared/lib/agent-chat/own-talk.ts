import { useLayoutEffect, useSyncExternalStore } from 'react';

let holders = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

/** A page that docks a conversation of its own leaves no room beside it for the app's talk, which stays away meanwhile. */
export function useKeepsOwnTalk(keeps: boolean): void {
  useLayoutEffect(() => {
    if (!keeps) return undefined;
    holders += 1;
    tell();
    return () => {
      holders -= 1;
      tell();
    };
  }, [keeps]);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useHasOwnTalk = (): boolean => useSyncExternalStore(subscribe, () => holders > 0, () => false);
