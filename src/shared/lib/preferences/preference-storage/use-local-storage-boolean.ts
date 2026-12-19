import { useCallback, useSyncExternalStore } from "react";
import { readStoredText } from "./browser-storage";

function readLocalStorageBoolean(key: string, fallback: boolean): boolean {
  const saved = readStoredText(key);
  return saved === null ? fallback : saved === "1";
}

export function useLocalStorageBoolean(
  key: string,
  fallback: boolean,
): boolean {
  const getSnapshot = useCallback(
    () => readLocalStorageBoolean(key, fallback),
    [fallback, key],
  );
  const getServerSnapshot = useCallback(() => fallback, [fallback]);
  return useSyncExternalStore(() => () => undefined, getSnapshot, getServerSnapshot);
}
