import { useLayoutEffect, useSyncExternalStore } from 'react';

let holders = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** A page whose own dock has nobody to talk to lends its place to the app's talk, which holds the ways to connect one. */
export function useLendsItsDock(lends: boolean): void {
  useLayoutEffect(() => {
    if (!lends) return undefined;
    holders += 1;
    tell();
    return () => {
      holders -= 1;
      tell();
    };
  }, [lends]);
}

export const isDockLent = (): boolean => holders > 0;

export const useIsDockLent = (): boolean => useSyncExternalStore(subscribe, isDockLent, () => false);
