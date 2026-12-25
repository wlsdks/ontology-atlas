import { useSyncExternalStore } from 'react';

/**
 * Agents whose sign-in a chat was refused with, though their program still calls it signed in: Codex reads a file and asks
 * nobody whether it still holds. Known until a chat is answered, or the program says that nobody is signed in. In memory,
 * within this window.
 */
const refused = new Set<string>();
const listeners = new Set<() => void>();

export function noteSignIn(runtimeId: string, told: 'refused' | 'holds'): void {
  if (refused.has(runtimeId) === (told === 'refused')) return;
  if (told === 'refused') refused.add(runtimeId);
  else refused.delete(runtimeId);
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useIsSignInRefused(runtimeId: string): boolean {
  const read = () => refused.has(runtimeId);
  return useSyncExternalStore(subscribe, read, read);
}
