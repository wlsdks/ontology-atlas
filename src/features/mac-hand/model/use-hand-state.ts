import { isTauri } from '@tauri-apps/api/core';
import { useSyncExternalStore } from 'react';

import { openStream } from '@/shared/lib/atlas-client/open-stream';

import type {} from '../contract';
import { foldHandState, type HandState } from './fold-hand-state';

let state: HandState | null = null;
let close: (() => void) | null = null;
const listeners = new Set<() => void>();

function become(next: HandState | null) {
  state = next;
  for (const tell of listeners) tell();
}

function open() {
  // A browser has no hand, and a build without one stays without it.
  if (!isTauri() || state?.isOffered === false) return;
  close = openStream('hand_state', {}, {
    onSnapshot: (snapshot) => {
      become(snapshot);
      if (snapshot.isOffered) return;
      close?.();
      close = null;
    },
    onItem: (item) => {
      if (state) become(foldHandState(state, item));
    },
    onFailed: () => become(null),
  });
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  if (listeners.size === 1) open();
  return () => {
    listeners.delete(tell);
    if (listeners.size > 0) return;
    close?.();
    close = null;
    // The next reader has the last list at once; what may have been answered meanwhile it does not see.
    if (state) state = { ...state, asks: [], atWork: [] };
  };
}

/** What the desk tells of the hand, one stream for the whole page; `null` before it has told anything. */
export function useHandState(): HandState | null {
  return useSyncExternalStore(subscribe, () => state, () => null);
}

/** The same as `useIsHandOffered` outside a component, as of now. */
export const isHandOffered = (): boolean => state?.isOffered === true;

/** Whether this Atlas has the hand at all: a Mac, in a build with it. */
export function useIsHandOffered(): boolean {
  return useHandState()?.isOffered === true;
}
