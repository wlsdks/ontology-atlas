// Pinned document slugs kept in localStorage, namespaced per vault (the same
// pattern as recent-docs). No count limit; order = the order they were pinned.

import { pinnedDocsStorageKey as storageKey } from '@/entities/docs-vault';

import { replaceSlug, type VaultRecentKey } from './recent-docs';
import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

export function readPinnedDocs(key: VaultRecentKey): string[] {
  if (typeof window === 'undefined') return [];
  const parsed = readStoredJson(storageKey(key));
  return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
}

function writePinned(key: VaultRecentKey, list: string[]) {
  if (typeof window === 'undefined') return;
  writeStoredJson(storageKey(key), list);
}

export function togglePinnedDoc(
  key: VaultRecentKey,
  slug: string,
): string[] {
  const current = readPinnedDocs(key);
  const index = current.indexOf(slug);
  let next: string[];
  if (index === -1) {
    next = [slug, ...current];
  } else {
    next = current.filter((s) => s !== slug);
  }
  writePinned(key, next);
  return next;
}

/** A pinned document renamed (`replacement`) or deleted (`null`) on disk; returns the stored list. */
export function replacePinnedDoc(
  key: VaultRecentKey,
  slug: string,
  replacement: string | null,
): string[] {
  const next = replaceSlug(readPinnedDocs(key), slug, replacement);
  writePinned(key, next);
  return next;
}
