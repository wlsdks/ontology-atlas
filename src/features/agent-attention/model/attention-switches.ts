import { readStoredText, removeStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

/**
 * What reaches the person while Atlas is in the background: which moments, and by which delivery.
 * Each is on by default, since an agent waiting on a person who looked away is the case the setting
 * exists for; the system notification still waits for the system's permission.
 */
export const attention = {
  waiting: onOffPreference('atlas.feature.agentAttention.waiting', true),
  finished: onOffPreference('atlas.feature.agentAttention.finished', true),
  failed: onOffPreference('atlas.feature.agentAttention.failed', true),
  systemNotification: onOffPreference('atlas.feature.agentAttention.systemNotification', true),
  dock: onOffPreference('atlas.feature.agentAttention.dock', true),
} as const;

/**
 * The five choices stood under `atlas.agentAttention.` before the feature had a folder of its own. One found there is
 * the latest, also beside a new one: only an older build opened since could have written it.
 */
export function moveFormerAttentionChoices(): void {
  for (const [setting, { key }] of Object.entries(attention)) {
    const former = `atlas.agentAttention.${setting}`;
    const saved = readStoredText(former);
    if (saved !== null && writeStoredText(key, saved)) removeStoredText(former);
  }
}

// Here, not in a component: every reader imports this module, so no first render shows a default.
moveFormerAttentionChoices();
