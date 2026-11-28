import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether a CSS media query matches now, and again when it changes. Read through `useSyncExternalStore`
 * with a server snapshot of `false`, so a prerender and the hydration that follows agree; the real answer
 * arrives with the first client render.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  const read = useCallback(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches,
    [query],
  );
  return useSyncExternalStore(subscribe, read, () => false);
}
