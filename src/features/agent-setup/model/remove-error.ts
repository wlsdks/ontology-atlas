import { useSyncExternalStore } from 'react';

import { isRefusal, type ClearingError } from '@/shared/lib/agent-chat/clearing-error';

/** `signInWent`: Atlas kept a sign-in when Remove was pressed, so what is left behind is left without it. */
export type RemoveError = ClearingError & { signInWent: boolean };

/**
 * Why the last Remove of each agent did not finish. Kept outside the card, because the list of
 * agents asks again after a Remove and may draw a fresh card in place of the one that was pressed.
 */
const errors = new Map<string, RemoveError>();
const listeners = new Set<() => void>();

export function setRemoveError(runtimeId: string, error: RemoveError | null): void {
  if (error) errors.set(runtimeId, error);
  else if (!errors.delete(runtimeId)) return;
  for (const listener of [...listeners]) listener();
}

/** A refusal is about a chat or an install at that moment, so it goes with the screen; something left stays said. */
export function forgetRefusal(runtimeId: string): void {
  const error = errors.get(runtimeId);
  if (error && isRefusal(error)) setRemoveError(runtimeId, null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useRemoveError(runtimeId: string): RemoveError | null {
  return useSyncExternalStore(subscribe, () => errors.get(runtimeId) ?? null);
}
