import { readStoredJson, removeStoredText, storedTextKeys, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

const DAYS_KEPT = 30;
const KEPT_MS = DAYS_KEPT * 24 * 60 * 60 * 1000;
const UNLISTED_SINCE_KEY = 'atlas.features.unlistedSince';
const FEATURE_KEY = /^atlas\.feature\.([^.]+)\./;

function readUnlistedSince(): Readonly<Record<string, unknown>> {
  const saved = readStoredJson(UNLISTED_SINCE_KEY);
  return typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : {};
}

/**
 * Removes the stored keys of a feature that has been off the list for 30 days. The days count from the first start
 * that missed it, not from the last that had it: a person who was away keeps their choices when the feature returns.
 * A start that lists it again ends the count, so an older build opened in between clears nothing. A record that does
 * not read, or one from a later clock, starts the count again.
 */
export function clearRetiredFeatureKeys(listed: readonly string[], now = Date.now()): void {
  const before = readUnlistedSince();
  const since: Record<string, number> = {};
  for (const key of storedTextKeys()) {
    const id = FEATURE_KEY.exec(key)?.[1];
    if (id === undefined || listed.includes(id)) continue;
    const saved = before[id];
    const start = typeof saved === 'number' && saved <= now ? saved : now;
    if (now - start < KEPT_MS || !removeStoredText(key)) since[id] = start;
  }
  if (Object.keys(since).length > 0) writeStoredJson(UNLISTED_SINCE_KEY, since);
  else removeStoredText(UNLISTED_SINCE_KEY);
}
