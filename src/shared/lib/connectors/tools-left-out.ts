import { useCallback, useSyncExternalStore } from 'react';

/**
 * The connected tools of a folder that this computer allowed and that changed since: a new conversation starts
 * without them, and its panel, which reads no connectors itself, says so.
 */
const byFolder = new Map<string, readonly string[]>();
const listeners = new Set<() => void>();
const NONE: readonly string[] = [];

export function tellToolsLeftOut(folder: string, names: readonly string[]): void {
  const before = byFolder.get(folder) ?? NONE;
  if (before.length === names.length && before.every((name, at) => name === names[at])) return;
  byFolder.set(folder, names);
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useToolsLeftOut(folder: string | null): readonly string[] {
  const read = useCallback(() => (folder === null ? NONE : byFolder.get(folder) ?? NONE), [folder]);
  return useSyncExternalStore(subscribe, read, () => NONE);
}
