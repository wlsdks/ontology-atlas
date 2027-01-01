import { readStoredText, removeStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { numberPreference } from '@/shared/lib/preferences/preference-storage/number-preference';
import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

/**
 * What reaches the person while Atlas is in the background: which moments, and by which delivery.
 * Each but the sound is on by default, since an agent waiting on a person who looked away is the case the
 * setting exists for; the system notification still waits for the system's permission.
 */
export const attention = {
  waiting: onOffPreference('atlas.feature.agentAttention.waiting', true),
  finished: onOffPreference('atlas.feature.agentAttention.finished', true),
  failed: onOffPreference('atlas.feature.agentAttention.failed', true),
  systemNotification: onOffPreference('atlas.feature.agentAttention.systemNotification', true),
  sound: onOffPreference('atlas.feature.agentAttention.sound', false),
  dock: onOffPreference('atlas.feature.agentAttention.dock', true),
  moru: onOffPreference('atlas.feature.agentAttention.moru', true),
  moruNews: onOffPreference('atlas.feature.agentAttention.moruNews', true),
  moruShows: onOffPreference('atlas.feature.agentAttention.moruShows', true),
} as const;

/** In minutes; 0 is any length. */
export const FINISHED_AFTER_MINUTES = [0, 1, 5, 15, 30] as const;

/** Work that ends sooner ends without a notice. Any other than 0 also has Rust tell of sessions outside Atlas. */
export const finishedAfter = numberPreference('atlas.feature.agentAttention.finishedAfter', FINISHED_AFTER_MINUTES, 0);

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
