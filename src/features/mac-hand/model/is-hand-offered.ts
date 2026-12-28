import { isTauri } from '@tauri-apps/api/core';
import { useSyncExternalStore } from 'react';

import { call } from '@/shared/lib/atlas-client/call';
import { sleep } from '@/shared/lib/scheduling/sleep';

import type {} from '../contract';

let isOffered: boolean | null = null;
let isAsking = false;
const listeners = new Set<() => void>();

async function asks() {
  // A browser has no hand.
  if (!isTauri() || isAsking || isOffered !== null) return;
  isAsking = true;
  while (isOffered === null) {
    const reply = await call('hand_is_offered', {});
    if (reply.kind === 'ok') isOffered = reply.value;
    else if (reply.failure.retry.kind === 'after') await sleep(reply.failure.retry.afterMs);
    else break;
  }
  isAsking = false;
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  void asks();
  return () => void listeners.delete(tell);
}

/** The same as `useIsHandOffered` outside a component, as of now. */
export const isHandOffered = (): boolean => isOffered === true;

/**
 * Whether this Atlas has the hand at all: a Mac, in a build with it. `null` until Rust has said so. The rail asks
 * it on every screen, so it opens no `hand_state`, which reads what the person picked.
 */
export function useHandOffer(): boolean | null {
  return useSyncExternalStore(subscribe, () => isOffered, () => null);
}

export function useIsHandOffered(): boolean {
  return useHandOffer() === true;
}
