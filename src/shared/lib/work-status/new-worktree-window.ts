import { useSyncExternalStore } from 'react';

/** Whether a person asked for a new worktree, from whichever screen they are on; no address names it, as it takes nobody anywhere. */
let isOpen = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function set(next: boolean) {
  if (next === isOpen) return;
  isOpen = next;
  for (const listener of listeners) listener();
}

export const newWorktreeWindow = {
  subscribe,
  isOpen: () => isOpen,
  open: () => set(true),
  close: () => set(false),
};

export const useIsNewWorktreeOpen = (): boolean => useSyncExternalStore(subscribe, () => isOpen, () => false);
