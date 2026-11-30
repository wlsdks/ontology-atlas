import type { PullDescriptions, PullLookupFailure, SavedPullReport, SavedPulls } from '@/shared/lib/git/tauri-change-briefing';

/** What one PR-description read leaves behind once Rust answers. */
export interface SettledPullRead {
  /** Kept for the rate-limit note and the cooldown; any other failure kind leaves none. */
  rateLimit: PullLookupFailure | null;
  /** The answer to show, or null to keep the descriptions already shown and say the refresh failed. */
  shown: PullDescriptions | null;
}

/**
 * Settles a read against what is shown: a failed or unavailable refresh never replaces collected
 * descriptions, and an answer that lands after the saved copies were cleared is held for this
 * session only and reports nothing saved.
 */
export function settlePullRead(value: PullDescriptions, { hadDescriptions, clearedDuringRead }: { hadDescriptions: boolean; clearedDuringRead: boolean }): SettledPullRead {
  const rateLimit = value.failure?.kind === 'rate-limited' ? value.failure : null;
  if ((value.status === 'unavailable' || value.failure) && hadDescriptions) return { rateLimit, shown: null };
  const shown = clearedDuringRead
    ? { ...value, descriptions: value.descriptions.map(pr => ({ ...pr, copyKind: 'session' as const })), saved: { status: 'unchanged' as const, saved: 0, unsaved: 0, evicted: 0 } }
    : value;
  return { rateLimit, shown };
}

/** Whether GitHub's rate limit still holds the read button at `nowMs`. */
export const pullCooldownActive = (failure: PullLookupFailure | null, nowMs: number): boolean => Date.parse(failure?.retryAt ?? '') > nowMs;

type SavedReportKey = 'prSavedUpdated' | 'prSavedUnsupported' | 'prSaveSuperseded' | 'prSaveFailed';

/** The line a read's save report earns, or null when it changed nothing worth saying. */
export function savedReportKey(status: SavedPullReport['status']): SavedReportKey | null {
  switch (status) {
    case 'unchanged': return null;
    case 'saved': return 'prSavedUpdated';
    case 'unsupported': return 'prSavedUnsupported';
    case 'superseded': return 'prSaveSuperseded';
    case 'unavailable': return 'prSaveFailed';
  }
}

/** A save report that a person must know about above the summary: the copies could not be kept. */
export const isSavedReportWarning = (status: SavedPullReport['status']): boolean => status === 'unavailable' || status === 'unsupported' || status === 'superseded';

/** What opening the saved copies says: why they could not be read, that there are none, or nothing. */
export function savedReadKey(saved: SavedPulls): 'prSavedUnsupported' | 'prSavedUnavailable' | 'prSavedNone' | null {
  if (saved.status === 'unsupported') return 'prSavedUnsupported';
  if (saved.status === 'unavailable') return 'prSavedUnavailable';
  return saved.pulls?.descriptions.length ? null : 'prSavedNone';
}
