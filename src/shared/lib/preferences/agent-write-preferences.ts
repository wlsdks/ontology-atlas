import { useCallback, useSyncExternalStore } from "react";

import { readOnOff, writeOnOff } from "./preference-storage/on-off-preference";
import { subscribeToPreferenceChange } from "./preference-storage/preference-change-event";

/**
 * Off by default: an agent's Markdown write inside the opened folder applies without a card, and
 * undo restores it. On, every agent write waits for the person's answer, as before 2026-11-29.
 */
const ASK_BEFORE_EVERY_WRITE_KEY = "atlas.agents.askBeforeEveryWrite";
const DEFAULT_ASK_BEFORE_EVERY_WRITE = false;

/** Read at each request, so a turn already running follows the switch from its next write. */
export function readAskBeforeEveryWrite(): boolean {
  return readOnOff(ASK_BEFORE_EVERY_WRITE_KEY, DEFAULT_ASK_BEFORE_EVERY_WRITE);
}

export function writeAskBeforeEveryWrite(value: boolean): void {
  writeOnOff(ASK_BEFORE_EVERY_WRITE_KEY, value);
}

export function useAskBeforeEveryWrite(): boolean {
  const getSnapshot = useCallback(() => readAskBeforeEveryWrite(), []);
  const getServerSnapshot = useCallback(() => DEFAULT_ASK_BEFORE_EVERY_WRITE, []);
  return useSyncExternalStore(subscribeToPreferenceChange, getSnapshot, getServerSnapshot);
}
