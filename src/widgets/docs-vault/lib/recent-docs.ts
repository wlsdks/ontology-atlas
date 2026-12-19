import { recentDocsStorageKey as storageKey } from '@/entities/docs-vault';
import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

// Up to 5 recently opened slugs in localStorage, namespaced per vault so lists and slugs do not
// tangle.

const MAX_RECENTS = 5;

/** Vault namespace key: `local:{folder name}`. Folders with the same name share a key. */
export type VaultRecentKey = `local:${string}`;



export function readRecentDocs(key: VaultRecentKey): string[] {
  if (typeof window === 'undefined') return [];
  const parsed = readStoredJson(storageKey(key));
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENTS);
}

export function pushRecentDoc(
  key: VaultRecentKey,
  slug: string,
): string[] {
  if (typeof window === 'undefined') return [];
  const current = readRecentDocs(key).filter((s) => s !== slug);
  const next = [slug, ...current].slice(0, MAX_RECENTS);
  writeStoredJson(storageKey(key), next);
  return next;
}

/** `list` with `slug` renamed to `replacement`, or left out when `replacement` is `null`. */
export function replaceSlug(list: readonly string[], slug: string, replacement: string | null): string[] {
  return replacement === null ? list.filter((s) => s !== slug) : list.map((s) => (s === slug ? replacement : s));
}

/** A recent document renamed (`replacement`) or deleted (`null`) on disk; returns the stored list. */
export function replaceRecentDoc(
  key: VaultRecentKey,
  slug: string,
  replacement: string | null,
): string[] {
  const next = replaceSlug(readRecentDocs(key), slug, replacement);
  writeStoredJson(storageKey(key), next);
  return next;
}
