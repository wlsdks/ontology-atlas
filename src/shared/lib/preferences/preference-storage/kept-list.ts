import { useSyncExternalStore } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

export const isPaths = (kept: unknown): kept is readonly string[] => Array.isArray(kept) && kept.every((path) => typeof path === 'string');

/** What this computer keeps of the list as a row of `Item`. */
export function keptList<Item>(key: string, isKept: (kept: unknown) => kept is readonly Item[]) {
  const none: readonly Item[] = [];
  let items: readonly Item[] | null = null;
  const listeners = new Set<() => void>();
  const read = (): readonly Item[] => {
    if (items === null) {
      const kept = readStoredJson(key);
      items = isKept(kept) ? kept : none;
    }
    return items;
  };
  const write = (next: readonly Item[]) => {
    items = next;
    writeStoredJson(key, next);
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return { read, write, use: (): readonly Item[] => useSyncExternalStore(subscribe, read, () => none) };
}

/** Paths of projects this computer keeps for the list. */
export function keptPaths(key: string) {
  const kept = keptList(key, isPaths);
  const { read, write } = kept;
  const add = (path: string) => void (read().includes(path) || write([...read(), path]));
  const remove = (path: string) => void (read().includes(path) && write(read().filter((one) => one !== path)));
  return { ...kept, add, remove, toggle: (path: string) => (read().includes(path) ? remove(path) : add(path)) };
}
