// Up to 5 recently opened slugs in localStorage, namespaced per vault so lists and slugs do not
// tangle.

export const RECENT_DOCS_STORAGE_PREFIX = 'demo:docs-vault:recent:v2:';
const STORAGE_PREFIX = RECENT_DOCS_STORAGE_PREFIX;
const MAX_RECENTS = 5;

/** Vault namespace key: `local:{folder name}`. Folders with the same name share a key. */
export type VaultRecentKey = `local:${string}`;

function storageKey(key: VaultRecentKey): string {
  return `${STORAGE_PREFIX}${key}`;
}

export function readRecentDocs(key: VaultRecentKey): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(key));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string')
      .slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

export function pushRecentDoc(
  key: VaultRecentKey,
  slug: string,
): string[] {
  if (typeof window === 'undefined') return [];
  const current = readRecentDocs(key).filter((s) => s !== slug);
  const next = [slug, ...current].slice(0, MAX_RECENTS);
  try {
    window.localStorage.setItem(storageKey(key), JSON.stringify(next));
  } catch {
    /* private mode — ignore */
  }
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
  try {
    window.localStorage.setItem(storageKey(key), JSON.stringify(next));
  } catch {
    /* private mode — ignore */
  }
  return next;
}
