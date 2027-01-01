import { useCallback, useSyncExternalStore } from "react";
import { onOffPreference } from "./preference-storage/on-off-preference";
import { notifyPreferenceChange, subscribeToPreferenceChange } from "./preference-storage/preference-change-event";
import { createStoredSnapshot } from "./preference-storage/stored-snapshot";
import { readStoredJson, writeStoredJson } from "./preference-storage/browser-storage";

/**
 * On by default, unlike the opt-in frame meter: an agent editing the folder is a fact, not a diagnostic,
 * so the setting exists to turn it off.
 */
const AGENT_STATUS_KEY = "atlas.agentActivity.status";
const AGENT_NOTIFICATIONS_KEY = "atlas.agentActivity.notifications";
const AGENT_NOTIFICATION_KINDS_KEY = "atlas.agentActivity.kinds";

export const agentActivityStatus = onOffPreference(AGENT_STATUS_KEY, true);
export const { write: writeAgentActivityStatus, use: useAgentActivityStatusEnabled } = agentActivityStatus;
export const agentNotifications = onOffPreference(AGENT_NOTIFICATIONS_KEY, true);
export const { write: writeAgentNotificationsEnabled, use: useAgentNotificationsEnabled } = agentNotifications;

/**
 * Stores the muted kinds, not the enabled ones, so a newly added kind arrives on for everyone
 * rather than silently off for existing users.
 */
const EMPTY_MUTED: ReadonlySet<string> = new Set();

export function readMutedAgentNotificationKinds(): ReadonlySet<string> {
  const parsed = readStoredJson(AGENT_NOTIFICATION_KINDS_KEY);
  return Array.isArray(parsed)
    ? new Set(parsed.filter((item): item is string => typeof item === "string"))
    : EMPTY_MUTED;
}

export function writeMutedAgentNotificationKinds(kinds: ReadonlySet<string>): void {
  writeStoredJson(AGENT_NOTIFICATION_KINDS_KEY, [...kinds].sort());
  notifyPreferenceChange();
}

const mutedSnapshot = createStoredSnapshot(
  AGENT_NOTIFICATION_KINDS_KEY,
  EMPTY_MUTED,
  readMutedAgentNotificationKinds,
);

export function useMutedAgentNotificationKinds(): ReadonlySet<string> {
  const getSnapshot = useCallback(() => mutedSnapshot(), []);
  const getServerSnapshot = useCallback(() => EMPTY_MUTED, []);
  return useSyncExternalStore(subscribeToPreferenceChange, getSnapshot, getServerSnapshot);
}
