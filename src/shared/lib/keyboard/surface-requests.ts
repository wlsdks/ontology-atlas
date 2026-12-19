import { useEffect, useRef } from "react";

export const OPEN_SETTINGS_EVENT = "ontology-atlas:open-settings";
export const OPEN_SHORTCUTS_EVENT = "ontology-atlas:open-shortcuts";
export const OPEN_SEARCH_EVENT = "ontology-atlas:open-search";

export type SurfaceRequestEvent = typeof OPEN_SETTINGS_EVENT | typeof OPEN_SHORTCUTS_EVENT | typeof OPEN_SEARCH_EVENT;

/** What a request may name beyond the surface: the settings sheet takes the setting to land on. */
export interface SurfaceRequestTarget {
  settingId?: string;
}

interface SurfaceRequestDetail extends SurfaceRequestTarget {
  claimed: boolean;
}

function request(event: SurfaceRequestEvent, target: SurfaceRequestTarget = {}): boolean {
  if (typeof window === "undefined") return false;
  const detail: SurfaceRequestDetail = { ...target, claimed: false };
  window.dispatchEvent(new CustomEvent<SurfaceRequestDetail>(event, { detail }));
  return detail.claimed;
}

/**
 * Opens the settings sheet; with `settingId` it lands on that setting's row, and an id no row
 * carries opens the sheet where it was.
 */
export function requestSettingsOpen(target: SurfaceRequestTarget = {}): boolean {
  return request(OPEN_SETTINGS_EVENT, target);
}

export function requestShortcutSheet(): boolean {
  return request(OPEN_SHORTCUTS_EVENT);
}

/** Opens the Cmd+K search where the shell carries it; false when no screen answered. */
export function requestSearchOpen(): boolean {
  return request(OPEN_SEARCH_EVENT);
}

export function useSurfaceRequest(
  event: SurfaceRequestEvent,
  onRequest: (target: SurfaceRequestTarget) => boolean,
): void {
  const handler = useRef(onRequest);
  useEffect(() => {
    handler.current = onRequest;
  });

  useEffect(() => {
    const listener = (raw: Event) => {
      const detail = (raw as CustomEvent<SurfaceRequestDetail | null>).detail;
      if (!detail || detail.claimed) return;
      if (handler.current({ settingId: typeof detail.settingId === "string" ? detail.settingId : undefined })) {
        detail.claimed = true;
      }
    };
    window.addEventListener(event, listener);
    return () => window.removeEventListener(event, listener);
  }, [event]);
}

const CLOSE_SURFACES_EVENT = "ontology-atlas:close-surfaces";

/** Asks every open modal surface to close, for an arrival from outside the app that shows its own. */
export function requestSurfacesClose(): void {
  window.dispatchEvent(new Event(CLOSE_SURFACES_EVENT));
}

/** Closes an open modal surface when `requestSurfacesClose` asks, the way its own close does. */
export function useSurfacesCloseRequest(open: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!open) return undefined;
    const listener = () => close.current();
    window.addEventListener(CLOSE_SURFACES_EVENT, listener);
    return () => window.removeEventListener(CLOSE_SURFACES_EVENT, listener);
  }, [open]);
}
