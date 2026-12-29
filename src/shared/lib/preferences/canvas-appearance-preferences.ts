import { useCallback, useSyncExternalStore } from "react";
import { notifyPreferenceChange, subscribeToPreferenceChange } from "./preference-storage/preference-change-event";
import { readStoredText, writeStoredText } from "./preference-storage/browser-storage";

/**
 * Whether the frame meter is drawn over the map. Off by default: it is a diagnostic, not product
 * chrome; opt-in in settings so a number can come from the machine that hurts.
 */
const FRAME_METER_KEY = "atlas.appearance.frameMeter";

export const DEFAULT_FRAME_METER = false;

export function readFrameMeter(): boolean {
  if (typeof window === "undefined") return DEFAULT_FRAME_METER;
  const saved = readStoredText(FRAME_METER_KEY);
  return saved === null ? DEFAULT_FRAME_METER : saved === "on";
}

export function writeFrameMeter(value: boolean): void {
  if (typeof window === "undefined") return;
  writeStoredText(FRAME_METER_KEY, value ? "on" : "off");
  notifyPreferenceChange();
}

export function resetFrameMeter(): void {
  writeFrameMeter(DEFAULT_FRAME_METER);
}

export function useFrameMeter(): boolean {
  const getSnapshot = useCallback(() => readFrameMeter(), []);
  const getServerSnapshot = useCallback(() => DEFAULT_FRAME_METER, []);
  return useSyncExternalStore(subscribeToPreferenceChange, getSnapshot, getServerSnapshot);
}
