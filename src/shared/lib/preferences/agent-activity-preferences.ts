import { useCallback, useSyncExternalStore } from "react";
import { readOnOff, writeOnOff } from "./preference-storage/on-off-preference";
import { notifyPreferenceChange, subscribeToPreferenceChange } from "./preference-storage/preference-change-event";
import { createStoredSnapshot } from "./preference-storage/stored-snapshot";

/**
 * On by default, unlike the opt-in frame meter: an agent editing the folder is a fact, not a diagnostic,
 * so the setting exists to turn it off.
 */
const AGENT_STATUS_KEY = "atlas.agentActivity.status";
const AGENT_NOTIFICATIONS_KEY = "atlas.agentActivity.notifications";
const AGENT_NOTIFICATION_KINDS_KEY = "atlas.agentActivity.kinds";

const DEFAULT_AGENT_ACTIVITY_STATUS = true;
const DEFAULT_AGENT_NOTIFICATIONS = true;

function readAgentActivityStatus(): boolean {
  return readOnOff(AGENT_STATUS_KEY, DEFAULT_AGENT_ACTIVITY_STATUS);
}

export function writeAgentActivityStatus(value: boolean): void {
  writeOnOff(AGENT_STATUS_KEY, value);
}

export function useAgentActivityStatusEnabled(): boolean {
  const getSnapshot = useCallback(() => readAgentActivityStatus(), []);
  const getServerSnapshot = useCallback(() => DEFAULT_AGENT_ACTIVITY_STATUS, []);
  return useSyncExternalStore(subscribeToPreferenceChange, getSnapshot, getServerSnapshot);
}

function readAgentNotificationsEnabled(): boolean {
  return readOnOff(AGENT_NOTIFICATIONS_KEY, DEFAULT_AGENT_NOTIFICATIONS);
}

export function writeAgentNotificationsEnabled(value: boolean): void {
  writeOnOff(AGENT_NOTIFICATIONS_KEY, value);
}

export function useAgentNotificationsEnabled(): boolean {
  const getSnapshot = useCallback(() => readAgentNotificationsEnabled(), []);
  const getServerSnapshot = useCallback(() => DEFAULT_AGENT_NOTIFICATIONS, []);
  return useSyncExternalStore(subscribeToPreferenceChange, getSnapshot, getServerSnapshot);
}

/**
 * Stores the muted kinds, not the enabled ones, so a newly added kind arrives on for everyone
 * rather than silently off for existing users.
 */
const EMPTY_MUTED: ReadonlySet<string> = new Set();

function readMutedAgentNotificationKinds(): ReadonlySet<string> {
  if (typeof window === "undefined") return EMPTY_MUTED;
  try {
    const saved = window.localStorage.getItem(AGENT_NOTIFICATION_KINDS_KEY);
    if (!saved) return EMPTY_MUTED;
    const parsed: unknown = JSON.parse(saved);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((item): item is string => typeof item === "string"))
      : EMPTY_MUTED;
  } catch {
    return EMPTY_MUTED;
  }
}

export function writeMutedAgentNotificationKinds(kinds: ReadonlySet<string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AGENT_NOTIFICATION_KINDS_KEY, JSON.stringify([...kinds].sort()));
  } catch {
    // Storage blocked; the event still updates this session.
  }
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

/**
 * What reaches the person while Atlas is in the background: which moments, and by which delivery.
 * Each is on by default, since an agent waiting on a person who looked away is the case the setting
 * exists for; the system notification still waits for the system's permission.
 */
export type AgentAttentionSetting = "waiting" | "finished" | "failed" | "systemNotification" | "dock";

export const AGENT_ATTENTION_SETTINGS: readonly AgentAttentionSetting[] = [
  "waiting",
  "finished",
  "failed",
  "systemNotification",
  "dock",
];

const AGENT_ATTENTION_KEYS: Readonly<Record<AgentAttentionSetting, string>> = {
  waiting: "atlas.agentAttention.waiting",
  finished: "atlas.agentAttention.finished",
  failed: "atlas.agentAttention.failed",
  systemNotification: "atlas.agentAttention.systemNotification",
  dock: "atlas.agentAttention.dock",
};

export const DEFAULT_AGENT_ATTENTION: Readonly<Record<AgentAttentionSetting, boolean>> = {
  waiting: true,
  finished: true,
  failed: true,
  systemNotification: true,
  dock: true,
};

export function readAgentAttention(setting: AgentAttentionSetting): boolean {
  return readOnOff(AGENT_ATTENTION_KEYS[setting], DEFAULT_AGENT_ATTENTION[setting]);
}

export function writeAgentAttention(setting: AgentAttentionSetting, value: boolean): void {
  writeOnOff(AGENT_ATTENTION_KEYS[setting], value);
}

/** Drops the stored choice, so a later change of default reaches this person too. */
export function resetAgentAttention(setting: AgentAttentionSetting): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(AGENT_ATTENTION_KEYS[setting]);
  } catch {
    // Storage blocked; the event still updates this session.
  }
  notifyPreferenceChange();
}

export function resetAllAgentAttention(): void {
  for (const setting of AGENT_ATTENTION_SETTINGS) resetAgentAttention(setting);
}

export function agentAttentionChanged(values: Readonly<Record<AgentAttentionSetting, boolean>>): boolean {
  return AGENT_ATTENTION_SETTINGS.some((setting) => values[setting] !== DEFAULT_AGENT_ATTENTION[setting]);
}

let attentionSnapshot: Readonly<Record<AgentAttentionSetting, boolean>> = DEFAULT_AGENT_ATTENTION;

/** The same object until a value changes, as `useSyncExternalStore` requires. */
function readAllAgentAttention(): Readonly<Record<AgentAttentionSetting, boolean>> {
  const next = Object.fromEntries(
    AGENT_ATTENTION_SETTINGS.map((setting) => [setting, readAgentAttention(setting)]),
  ) as Record<AgentAttentionSetting, boolean>;
  const same = AGENT_ATTENTION_SETTINGS.every((setting) => next[setting] === attentionSnapshot[setting]);
  if (!same) attentionSnapshot = next;
  return attentionSnapshot;
}

export function useAgentAttention(): Readonly<Record<AgentAttentionSetting, boolean>> {
  const getServerSnapshot = useCallback(() => DEFAULT_AGENT_ATTENTION, []);
  return useSyncExternalStore(subscribeToPreferenceChange, readAllAgentAttention, getServerSnapshot);
}
