import { useSyncExternalStore } from "react";

import { readStoredText, removeStoredText, writeStoredText } from "./browser-storage";
import { notifyPreferenceChange, subscribeToPreferenceChange } from "./preference-change-event";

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

export interface OnOffPreference {
  readonly key: string;
  readonly fallback: boolean;
  read(): boolean;
  write(value: boolean): void;
  /** Drops the stored choice, so a later change of default reaches this person too. */
  reset(): void;
  subscribe(onChange: () => void): () => void;
  use(): boolean;
}

/** A choice between on and off, whole from its key and its default. */
export function onOffPreference(key: string, fallback: boolean): OnOffPreference {
  const read = () => readOnOff(key, fallback);
  const readServer = () => fallback;
  return {
    key,
    fallback,
    read,
    write: (value) => writeOnOff(key, value),
    reset: () => {
      removeStoredText(key);
      notifyPreferenceChange();
    },
    subscribe: subscribeToPreferenceChange,
    use: () => useSyncExternalStore(subscribeToPreferenceChange, read, readServer),
  };
}
