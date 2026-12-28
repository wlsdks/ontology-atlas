import { useCallback, useSyncExternalStore } from "react";

import { readArrivalMemory, writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

/**
 * What the page keeps of each folder for as long as the app runs. An act writes to it whatever screen
 * the person is on by then, and every screen that shows it draws again.
 */
export function folderMemory<T extends object>(name: string, nothing: T, holdsWords: (value: T) => boolean = () => false) {
  const listeners = new Set<() => void>();
  const keyOf = (vaultPath: string) => `${vaultPath}:${name}`;
  const of = (vaultPath: string): T => readArrivalMemory<T>(keyOf(vaultPath)) ?? nothing;
  const change = (vaultPath: string, part: Partial<T>): void => {
    const next = { ...of(vaultPath), ...part };
    writeArrivalMemory(keyOf(vaultPath), next, holdsWords(next));
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const use = (vaultPath: string): [T, (part: Partial<T>) => void] => [
    useSyncExternalStore(subscribe, () => of(vaultPath), () => nothing),
    useCallback((part: Partial<T>) => change(vaultPath, part), [vaultPath]),
  ];
  return { of, change, use };
}
