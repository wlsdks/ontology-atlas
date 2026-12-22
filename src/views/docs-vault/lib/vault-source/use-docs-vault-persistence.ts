import { useCallback, useMemo, useState } from 'react';
import {
  pushRecentDoc,
  readPinnedDocs,
  readRecentDocs,
  replacePinnedDoc,
  replaceRecentDoc,
  replaceSlug,
  togglePinnedDoc,
} from '@/widgets/docs-vault';
import type { VaultRecentKey } from '@/widgets/docs-vault';
import { folderNameOnDisk } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

interface LocalVaultLike {
  handle: FileSystemDirectoryHandle | null;
}

interface UseDocsVaultPersistenceArgs {
  localVault: LocalVaultLike;
  /** False for the read-only example: its recents and pins live in this screen only. */
  stored: boolean;
}

const RECENTS_HELD = 5;

interface UseDocsVaultPersistenceResult {
  recentKey: VaultRecentKey;
  recentSlugs: string[];
  pinnedSlugs: string[];
  pinnedSet: Set<string>;
  togglePin: (slug: string) => void;
  /** Puts a document first among the recents. */
  rememberRecent: (slug: string) => void;
  /** A document renamed (`replacement`) or deleted (`null`) on disk: both lists follow, where they are kept. */
  replaceInLists: (slug: string, replacement: string | null) => void;
}

export function useDocsVaultPersistence({
  localVault,
  stored,
}: UseDocsVaultPersistenceArgs): UseDocsVaultPersistenceResult {
  const recentKey = useMemo<VaultRecentKey>(
    () => (localVault.handle ? `local:${folderNameOnDisk(localVault.handle)}` : 'local:'),
    [localVault.handle],
  );

  const [recentSlugs, setRecentSlugs] = useState<string[]>(() => (stored ? readRecentDocs(recentKey) : []));
  const [pinnedSlugs, setPinnedSlugs] = useState<string[]>(() => (stored ? readPinnedDocs(recentKey) : []));
  // Another folder's lists are read during render, so its tree never paints under the last one's pins.
  const listsKey = `${stored}:${recentKey}`;
  const [readKey, setReadKey] = useState(listsKey);
  if (readKey !== listsKey) {
    setReadKey(listsKey);
    setRecentSlugs(stored ? readRecentDocs(recentKey) : []);
    setPinnedSlugs(stored ? readPinnedDocs(recentKey) : []);
  }


  const togglePin = useCallback(
    (slug: string) => {
      if (stored) {
        setPinnedSlugs(togglePinnedDoc(recentKey, slug));
        return;
      }
      setPinnedSlugs((current) => (current.includes(slug) ? current.filter((s) => s !== slug) : [slug, ...current]));
    },
    [recentKey, stored],
  );

  const rememberRecent = useCallback(
    (slug: string) => {
      if (stored) setRecentSlugs(pushRecentDoc(recentKey, slug));
      else setRecentSlugs((current) => [slug, ...current.filter((s) => s !== slug)].slice(0, RECENTS_HELD));
    },
    [recentKey, stored],
  );

  const replaceInLists = useCallback(
    (slug: string, replacement: string | null) => {
      if (stored) {
        setRecentSlugs(replaceRecentDoc(recentKey, slug, replacement));
        setPinnedSlugs(replacePinnedDoc(recentKey, slug, replacement));
        return;
      }
      setRecentSlugs((current) => replaceSlug(current, slug, replacement));
      setPinnedSlugs((current) => replaceSlug(current, slug, replacement));
    },
    [recentKey, stored],
  );

  const pinnedSet = useMemo(() => new Set(pinnedSlugs), [pinnedSlugs]);

  return {
    recentKey,
    recentSlugs,
    pinnedSlugs,
    pinnedSet,
    togglePin,
    rememberRecent,
    replaceInLists,
  };
}
