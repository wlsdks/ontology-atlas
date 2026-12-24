import {
  readStoredJson,
  readStoredText,
  removeStoredText,
  storedTextKeys,
  writeStoredJson,
  writeStoredText,
} from '@/shared/lib/preferences/preference-storage/browser-storage';

const DAYS_KEPT = 30;
const KEPT_MS = DAYS_KEPT * 24 * 60 * 60 * 1000;
const UNLISTED_SINCE_KEY = 'atlas.features.unlistedSince';
const NEWEST_VERSION_KEY = 'atlas.features.newestVersion';
const FEATURE_KEY = /^atlas\.feature\.([^.]+)\./;

function readUnlistedSince(): Readonly<Record<string, unknown>> {
  const saved = readStoredJson(UNLISTED_SINCE_KEY);
  return typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : {};
}

function versionParts(text: string | null): number[] | null {
  return /^\d+\.\d+\.\d+$/.test(text ?? '') ? text!.split('.').map(Number) : null;
}

/** Whether no newer build has started on this storage; the version of one that is the newest is kept. */
function isNewestStarted(version: string): boolean {
  const own = versionParts(version);
  if (!own) return false;
  const newest = versionParts(readStoredText(NEWEST_VERSION_KEY)) ?? [0, 0, 0];
  const at = own.findIndex((part, index) => part !== newest[index]);
  if (at === -1) return true;
  if (own[at]! < newest[at]!) return false;
  writeStoredText(NEWEST_VERSION_KEY, version);
  return true;
}

/**
 * Removes the stored keys of a feature that has been off the list for 30 days. The days count from the first start
 * that missed it, not from the last that had it: a person who was away keeps their choices when the feature returns.
 * A start that lists it again ends the count. A build older than one that has started may never have known the
 * feature, so it neither counts nor clears. A record that does not read, or one from a later clock, starts the count
 * again.
 */
export function clearRetiredFeatureKeys(listed: readonly string[], version: string, now = Date.now()): void {
  const before = readUnlistedSince();
  const newest = isNewestStarted(version);
  const since: Record<string, number> = {};
  for (const key of storedTextKeys()) {
    const id = FEATURE_KEY.exec(key)?.[1];
    if (id === undefined || listed.includes(id)) continue;
    const saved = before[id];
    const counted = typeof saved === 'number' && saved <= now ? saved : null;
    if (!newest) {
      if (counted !== null) since[id] = counted;
      continue;
    }
    const start = counted ?? now;
    if (now - start < KEPT_MS || !removeStoredText(key)) since[id] = start;
  }
  if (Object.keys(since).length > 0) writeStoredJson(UNLISTED_SINCE_KEY, since);
  else removeStoredText(UNLISTED_SINCE_KEY);
}
