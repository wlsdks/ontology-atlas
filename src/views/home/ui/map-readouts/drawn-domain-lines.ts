import { useEffect, useSyncExternalStore } from "react";

/** How many of the directed domain pairs the flat map's resting lines draw. */
export interface DrawnDomainLines {
  shown: number;
  total: number;
}

let drawn: DrawnDomainLines | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The legend learns the line budget from the frame and the corner states it, two overlays the map
 * mounts apart; the key publishes while it shows and clears as it leaves.
 */
export function usePublishDrawnDomainLines(lines: DrawnDomainLines | null): void {
  const shown = lines?.shown ?? null;
  const total = lines?.total ?? null;
  useEffect(() => {
    drawn = shown === null || total === null ? null : { shown, total };
    for (const listener of listeners) listener();
    return () => {
      drawn = null;
      for (const listener of listeners) listener();
    };
  }, [shown, total]);
}

export function useDrawnDomainLines(): DrawnDomainLines | null {
  return useSyncExternalStore(subscribe, () => drawn, () => null);
}
