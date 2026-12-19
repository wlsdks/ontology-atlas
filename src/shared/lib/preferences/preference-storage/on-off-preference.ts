import { readStoredText, writeStoredText } from "./browser-storage";
import { notifyPreferenceChange } from "./preference-change-event";

/** Writes "off" explicitly so "never set" and "turned off" stay distinguishable. */
export function readOnOff(key: string, fallback: boolean): boolean {
  const saved = readStoredText(key);
  if (saved === "on") return true;
  if (saved === "off") return false;
  return fallback;
}

/** A refused write still updates this session through the change event. */
export function writeOnOff(key: string, value: boolean): void {
  writeStoredText(key, value ? "on" : "off");
  notifyPreferenceChange();
}
