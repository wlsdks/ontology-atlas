import { useSyncExternalStore } from 'react';

/** A branch that is to be made in a new worktree, and the local branch it starts from. */
export interface AskedWorktree {
  branch: string;
  startsFrom: string;
}

/** Whether a person asked for a new worktree, from whichever screen they are on; no address names it, as it takes nobody anywhere. */
let isOpen = false;
/** What another screen asks for, until the window has taken it. */
let asked: AskedWorktree | null = null;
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
  openWith: (wanted: AskedWorktree) => {
    asked = wanted;
    set(true);
  },
  /** Answers once, so what was asked for never comes back over what the person changed. */
  takeAsked: (): AskedWorktree | null => {
    const taken = asked;
    asked = null;
    return taken;
  },
  close: () => set(false),
};

export const useIsNewWorktreeOpen = (): boolean => useSyncExternalStore(subscribe, () => isOpen, () => false);
