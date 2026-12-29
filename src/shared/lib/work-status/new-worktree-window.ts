import { useSyncExternalStore } from 'react';

/** A branch that is to be made in a new worktree, and the local branch it starts from. */
export interface AskedWorktree {
  /** The folder it was asked in, and the top of the repository around that. */
  folder: string;
  top: string;
  branch: string;
  startsFrom: string;
}

/** Whether a person asked for a new worktree, from whichever screen they are on; no address names it, as it takes nobody anywhere. */
let isOpen = false;
/** What another screen asks for; the window is of its repository until it has gone. */
let asked: AskedWorktree | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function set(next: boolean, wanted: AskedWorktree | null) {
  if (next === isOpen && wanted === asked) return;
  isOpen = next;
  asked = wanted;
  for (const listener of listeners) listener();
}

export const newWorktreeWindow = {
  subscribe,
  isOpen: () => isOpen,
  asked: () => asked,
  open: () => set(true, null),
  openWith: (wanted: AskedWorktree) => set(true, wanted),
  /** What was asked stays through the closing motion, so the window names no other repository on its way out. */
  close: () => set(false, asked),
};

export const useIsNewWorktreeOpen = (): boolean => useSyncExternalStore(subscribe, () => isOpen, () => false);
export const useAskedWorktree = (): AskedWorktree | null => useSyncExternalStore(subscribe, newWorktreeWindow.asked, () => null);

const isAround = (folder: string, inner: string) => inner === folder || inner.startsWith(`${folder}/`);

/**
 * The repository of what was asked. Work's own folder stands for it where that lies between the asking folder and
 * the top around it, for Git found no other repository there; any other folder may be of another one.
 */
export const repositoryAsked = ({ folder, top }: AskedWorktree, works: string | null): string => (works !== null && isAround(works, folder) && isAround(top, works) ? works : folder);
