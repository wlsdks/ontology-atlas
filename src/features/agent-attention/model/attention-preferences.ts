import { useCallback, useSyncExternalStore } from 'react';

import { readStoredText, removeStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { readOnOff, writeOnOff } from '@/shared/lib/preferences/preference-storage/on-off-preference';
import { notifyPreferenceChange, subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';

/**
 * What reaches the person while Atlas is in the background: which moments, and by which delivery.
 * Each is on by default, since an agent waiting on a person who looked away is the case the setting
 * exists for; the system notification still waits for the system's permission.
 */
export type AgentAttentionSetting = 'waiting' | 'finished' | 'failed' | 'systemNotification' | 'dock';

export const AGENT_ATTENTION_SETTINGS: readonly AgentAttentionSetting[] = [
  'waiting',
  'finished',
  'failed',
  'systemNotification',
  'dock',
];

const keyOf = (setting: AgentAttentionSetting) => `atlas.feature.agentAttention.${setting}`;

/**
 * The five choices stood under `atlas.agentAttention.` before the feature had a folder of its own. One found there is
 * the latest, also beside a new one: only an older build opened since could have written it.
 */
export function moveFormerAttentionChoices(): void {
  for (const setting of AGENT_ATTENTION_SETTINGS) {
    const former = `atlas.agentAttention.${setting}`;
    const saved = readStoredText(former);
    if (saved !== null && writeStoredText(keyOf(setting), saved)) removeStoredText(former);
  }
}

// Here, not in a component: every reader imports this module, so no first render shows a default.
moveFormerAttentionChoices();

export const DEFAULT_AGENT_ATTENTION: Readonly<Record<AgentAttentionSetting, boolean>> = {
  waiting: true,
  finished: true,
  failed: true,
  systemNotification: true,
  dock: true,
};

export function readAgentAttention(setting: AgentAttentionSetting): boolean {
  return readOnOff(keyOf(setting), DEFAULT_AGENT_ATTENTION[setting]);
}

export function writeAgentAttention(setting: AgentAttentionSetting, value: boolean): void {
  writeOnOff(keyOf(setting), value);
}

/** Drops the stored choice, so a later change of default reaches this person too. */
export function resetAgentAttention(setting: AgentAttentionSetting): void {
  removeStoredText(keyOf(setting));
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
