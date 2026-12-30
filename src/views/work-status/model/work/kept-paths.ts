import { useSyncExternalStore } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

const NONE: readonly string[] = [];
const isPaths = (kept: unknown): kept is string[] => Array.isArray(kept) && kept.every((path) => typeof path === 'string');

/** Paths of projects this computer keeps for the list. */
export function keptPaths(key: string) {
  let paths: readonly string[] | null = null;
  const listeners = new Set<() => void>();
  const read = (): readonly string[] => {
    if (paths === null) {
      const kept = readStoredJson(key);
      paths = isPaths(kept) ? kept : NONE;
    }
    return paths;
  };
  const write = (next: readonly string[]) => {
    paths = next;
    writeStoredJson(key, next);
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    write,
    add: (path: string) => void (read().includes(path) || write([...read(), path])),
    remove: (path: string) => void (read().includes(path) && write(read().filter((one) => one !== path))),
    toggle: (path: string) => write(read().includes(path) ? read().filter((one) => one !== path) : [...read(), path]),
    use: (): readonly string[] => useSyncExternalStore(subscribe, read, () => NONE),
  };
}
