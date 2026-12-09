import { useCallback, useSyncExternalStore } from "react";

const AUDIENCE_PLAIN_KEY = "demo:audience-plain:v1";
const AUDIENCE_EVENT = "ontology-atlas:audience-preference-change";

/** The developer view is the default; the plain view is the opt-in. */
export const DEFAULT_AUDIENCE_PLAIN = false;

export function readAudiencePlain(): boolean {
  if (typeof window === "undefined") return DEFAULT_AUDIENCE_PLAIN;
  try {
    return window.localStorage.getItem(AUDIENCE_PLAIN_KEY) === "1";
  } catch {
    return DEFAULT_AUDIENCE_PLAIN;
  }
}

export function writeAudiencePlain(next: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUDIENCE_PLAIN_KEY, next ? "1" : "0");
  } catch {
    /* private mode — session-only, no persistence */
  }
  window.dispatchEvent(new Event(AUDIENCE_EVENT));
}

export function resetAudiencePlain(): void {
  writeAudiencePlain(DEFAULT_AUDIENCE_PLAIN);
}

export function subscribeAudiencePlain(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(AUDIENCE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(AUDIENCE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getServerSnapshot(): boolean {
  return DEFAULT_AUDIENCE_PLAIN;
}

export function useAudiencePlain(): [boolean, (next: boolean) => void] {
  const value = useSyncExternalStore(subscribeAudiencePlain, readAudiencePlain, getServerSnapshot);
  const set = useCallback((next: boolean) => writeAudiencePlain(next), []);
  return [value, set];
}
