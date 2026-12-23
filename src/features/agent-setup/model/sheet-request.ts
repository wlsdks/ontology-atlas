import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * The setup sheet a press on another surface asked for: the card that opens it may not be drawn yet.
 * `leftBy` is the page the person went to for it and left again, and the request then says nothing.
 */
let request: { runtimeId: string; leftBy: object | null } | null = null;
const listeners = new Set<() => void>();

function set(next: typeof request): void {
  request = next;
  for (const listener of [...listeners]) listener();
}

export function requestSetupSheet(runtimeId: string): void {
  set({ runtimeId, leftBy: null });
}

/** Answered, or no longer what the person is doing: a later visit must not open the sheet by itself. */
export function forgetSheetRequest(): void {
  if (request) set(null);
}

/** For the page a request leads to: leaving it before the sheet opened ends the request. */
export function useSheetRequestEndsOnLeave(): void {
  const page = useRef(null);
  useEffect(() => {
    // Strict mode runs this again on the same page, which nobody left.
    if (request?.leftBy === page) set({ ...request, leftBy: null });
    return () => {
      if (request && !request.leftBy) set({ ...request, leftBy: page });
    };
  }, []);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSheetRequested(runtimeId: string): boolean {
  return useSyncExternalStore(subscribe, () => request?.runtimeId === runtimeId && request.leftBy === null);
}
