import { useSyncExternalStore } from 'react';

/** Whether the panel of this computer stands over the screen, whichever that is; no address names it, so it takes nobody anywhere. */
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

export const computerPanel = {
  open: () => set(true),
  close: () => set(false),
  toggle: () => set(!isOpen),
  isOpen: () => isOpen,
};

export const useIsComputerPanelOpen = (): boolean => useSyncExternalStore(subscribe, computerPanel.isOpen, () => false);
