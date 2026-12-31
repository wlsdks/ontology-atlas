import { useSyncExternalStore } from 'react';

const subscribe = (listener: () => void) => {
  const moments = [[window, 'focus'], [window, 'blur'], [document, 'visibilitychange']] as const;
  moments.forEach(([target, moment]) => target.addEventListener(moment, listener));
  return () => moments.forEach(([target, moment]) => target.removeEventListener(moment, listener));
};
const isInFront = () => document.visibilityState === 'visible' && document.hasFocus();

export const useWindowInFront = (): boolean => useSyncExternalStore(subscribe, isInFront, () => false);
