import { useCallback, useSyncExternalStore } from 'react';

import { readArrivalMemory, writeArrivalMemory } from '../navigation/route-arrival-memory-store';

/**
 * The last write a person made by hand in a folder, kept for its Undo until another replaces it, it
 * is undone, or the app closes. Every screen showing it hears of a change, so an Undo pressed in a
 * toast that outlived its screen also ends the line on the screen opened since. Name the folder in
 * the key: a write that ends after another folder opened belongs to the one it was made in.
 */
const listeners = new Set<() => void>();

export function keepLastWrite<Write>(key: string, write: Write | null): void {
  writeArrivalMemory(key, write);
  for (const listener of listeners) listener();
}

export function lastWriteKept<Write>(key: string): Write | null {
  return readArrivalMemory<Write | null>(key) ?? null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLastWrite<Write>(key: string | null): Write | null {
  return useSyncExternalStore(subscribe, useCallback(() => (key === null ? null : lastWriteKept<Write>(key)), [key]));
}

/** Receipts whose Undo runs or has ended for good: a second press of either Undo changes and says nothing. */
const taken = new WeakSet<object>();

/** Runs one Undo of `receipt`. `undo` answers whether the receipt is spent; one that is not can be tried again. */
export async function undoOnce(receipt: object, undo: () => Promise<boolean>): Promise<void> {
  if (taken.has(receipt)) return;
  taken.add(receipt);
  let spent = false;
  try {
    spent = await undo();
  } finally {
    if (!spent) taken.delete(receipt);
  }
}
