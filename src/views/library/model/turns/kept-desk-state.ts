import { useCallback, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';

/**
 * What the question desk of each folder holds for the app session: the question, its evidence and the
 * answer an agent turn was spent on. Leaving the Library unmounts the desk, and coming back draws it
 * again from here. Memory only, never written; a setter reaches its own folder's desk also after the
 * screen that made it is gone, so an answer filed while the person is elsewhere is not offered twice.
 */
const kept = new Map<string, unknown>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * `useState` kept per folder, with a third value that reads it as it is now. `empty` must be a
 * constant outside the component.
 */
export function useKeptDeskState<T>(vaultScope: string, name: string, empty: T): [T, Dispatch<SetStateAction<T>>, () => T] {
  const key = `${name}\u0000${vaultScope}`;
  const read = useCallback(() => (kept.has(key) ? (kept.get(key) as T) : empty), [empty, key]);
  const write = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    const before = read();
    const after = typeof next === 'function' ? (next as (current: T) => T)(before) : next;
    if (Object.is(before, after)) return;
    if (Object.is(after, empty)) kept.delete(key);
    else kept.set(key, after);
    for (const listener of [...listeners]) listener();
  }, [empty, key, read]);
  return [useSyncExternalStore(subscribe, read, read), write, read];
}
