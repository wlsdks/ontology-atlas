import { useSyncExternalStore } from 'react';

/** The agent whose setup sheet a press on another surface asked for: the dock that shows its card may not be drawn yet. */
let requested: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null): void {
  if (requested === next) return;
  requested = next;
  for (const listener of [...listeners]) listener();
}

export function requestSetupSheet(runtimeId: string): void {
  set(runtimeId);
}

/** Answered, or no longer what the person is doing: a later visit must not open the sheet by itself. */
export function forgetSheetRequest(): void {
  set(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSheetRequested(runtimeId: string): boolean {
  return useSyncExternalStore(subscribe, () => requested === runtimeId);
}
