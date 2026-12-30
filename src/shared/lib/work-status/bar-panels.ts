import { useSyncExternalStore } from 'react';

/** What rises from the bar at the foot of the window over whichever screen is open. No address names one, so it takes nobody anywhere. */
type BarPanel = 'computer' | 'usage';

let open: BarPanel | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function set(next: BarPanel | null) {
  if (next === open) return;
  open = next;
  for (const listener of listeners) listener();
}

/** They would lie over one another, so opening one closes the other. */
const switchOf = (panel: BarPanel) => {
  const isOpen = () => open === panel;
  const close = () => {
    if (isOpen()) set(null);
  };
  return { open: () => set(panel), close, toggle: () => (isOpen() ? close() : set(panel)), isOpen };
};

export type BarPanelSwitch = ReturnType<typeof switchOf>;
export const computerPanel = switchOf('computer');
export const usagePanel = switchOf('usage');

const never = () => false;
export const useIsComputerPanelOpen = (): boolean => useSyncExternalStore(subscribe, computerPanel.isOpen, never);
export const useIsUsagePanelOpen = (): boolean => useSyncExternalStore(subscribe, usagePanel.isOpen, never);
