import { useSyncExternalStore } from "react";

import { readStoredText, removeStoredText, writeStoredText } from "./preference-storage/browser-storage";
import { notifyPreferenceChange, subscribeToPreferenceChange } from "./preference-storage/preference-change-event";

const KEY = "demo:index-panel-collapsed:v1";
const DEFAULT_COLLAPSED = false;

const read = (): boolean => {
  const saved = readStoredText(KEY);
  return saved === null ? DEFAULT_COLLAPSED : saved === "1";
};

/** Whether the map's concept list starts folded. Folding it on the map writes the same choice. */
export const indexCollapsedPreference = {
  fallback: DEFAULT_COLLAPSED,
  read,
  write: (collapsed: boolean) => {
    writeStoredText(KEY, collapsed ? "1" : "0");
    notifyPreferenceChange();
  },
  reset: () => {
    removeStoredText(KEY);
    notifyPreferenceChange();
  },
  subscribe: subscribeToPreferenceChange,
  use: () => useSyncExternalStore(subscribeToPreferenceChange, read, () => DEFAULT_COLLAPSED),
};
