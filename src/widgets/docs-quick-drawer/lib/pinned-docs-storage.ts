import { readStoredJson, writeStoredJson } from "@/shared/lib/preferences/preference-storage/browser-storage";
const MAX_PINNED_STORED = 500;

/** Reads a saved slug list; anything that is not a JSON array of strings reads as empty. */
export function readStoredSlugs(key: string, limit: number): string[] {
  if (typeof window === "undefined") return [];
  const parsed = readStoredJson(key);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((entry): entry is string => typeof entry === "string").slice(0, limit);
}

/** Same behaviour as the docs-vault widget's togglePinnedDoc: pinning inserts at the front. */
export function togglePinnedInStorage(pinnedKey: string, slug: string): string[] {
  if (typeof window === "undefined") return [];
  const current = readStoredSlugs(pinnedKey, MAX_PINNED_STORED);
  const next = current.includes(slug)
    ? current.filter((pinnedSlug) => pinnedSlug !== slug)
    : [slug, ...current];
  writeStoredJson(pinnedKey, next);
  return next;
}
