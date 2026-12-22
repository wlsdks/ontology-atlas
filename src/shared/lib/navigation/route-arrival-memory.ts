import { useCallback, useState } from "react";

import { useLatestRef } from "../use-latest-ref";
import { readArrivalMemory, writeArrivalMemory } from "./route-arrival-memory-store";

/**
 * A `useState` whose first value is the last one this key resolved to in this tab; the fresh value
 * replaces it in place. Memory, not a cache: no expiry; files on disk stay the authority. Key it on
 * the vault; `null` means do not remember.
 */

/** A `useState` that survives the unmount a route change causes. A `null` key means do not remember, right while the vault path is not known yet. `holdsTypedWords` is for a value a person writes: while it says yes, quitting asks. */
export function useArrivalMemory<T>(
  key: string | null,
  fallback: T,
  holdsTypedWords?: (value: T) => boolean,
): [T, (next: T) => void] {
  const resolve = (forKey: string | null): T =>
    forKey === null ? fallback : (readArrivalMemory<T>(forKey) ?? fallback);

  const [entry, setEntry] = useState<{ key: string | null; value: T }>(() => ({
    key,
    value: resolve(key),
  }));

  /*
   * Stable identity like a `useState` setter, so callers can list it in dependencies. The memory is
   * written here, beside the state, for the key on screen: an updater may run during render, where
   * side effects are forbidden (`tests/contract/architecture/pure-updater.contract.test.ts`).
   */
  const shownKey = useLatestRef(entry.key);
  const typedWords = useLatestRef(holdsTypedWords);
  const set = useCallback((next: T) => {
    const forKey = shownKey.current;
    if (forKey !== null) writeArrivalMemory(forKey, next, typedWords.current?.(next) ?? false);
    setEntry((previous) => ({ key: previous.key, value: next }));
  }, [shownKey, typedWords]);

  /*
   * The key changed, so the value on screen describes something else. Deriving the new
   * key's value **during this render** is React's documented adjustment pattern, and it is
   * the only option that costs no extra paint: an effect would commit one frame showing the
   * previous key's value, which is the class of defect this module removes.
   */
  if (entry.key !== key) {
    const value = resolve(key);
    setEntry({ key, value });
    return [value, set];
  }

  return [entry.value, set];
}
