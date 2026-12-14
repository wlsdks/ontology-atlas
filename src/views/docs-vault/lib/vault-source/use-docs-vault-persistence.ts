import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useMemo,
  useState,
} from 'react';
import {
  pushRecentDoc,
  readPinnedDocs,
  readRecentDocs,
  togglePinnedDoc,
} from '@/widgets/docs-vault';
import type { VaultRecentKey } from '@/widgets/docs-vault';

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
  setRecentSlugs: Dispatch<SetStateAction<string[]>>;
  pinnedSlugs: string[];
  setPinnedSlugs: Dispatch<SetStateAction<string[]>>;
  pinnedSet: Set<string>;
  togglePin: (slug: string) => void;
  /** Puts a document first among the recents. */
  rememberRecent: (slug: string) => void;
}

export function useDocsVaultPersistence({
  localVault,
  stored,
}: UseDocsVaultPersistenceArgs): UseDocsVaultPersistenceResult {
  const recentKey = useMemo<VaultRecentKey>(
    () => (localVault.handle ? `local:${localVault.handle.name}` : 'local:'),
    [localVault.handle],
  );

  const [recentSlugs, setRecentSlugsInternal] = useState<string[]>(() => (stored ? readRecentDocs(recentKey) : []));
  const [pinnedSlugs, setPinnedSlugsInternal] = useState<string[]>(() => (stored ? readPinnedDocs(recentKey) : []));
  // Another folder's lists are read during render, so its tree never paints under the last one's pins.
  const listsKey = `${stored}:${recentKey}`;
  const [readKey, setReadKey] = useState(listsKey);
  if (readKey !== listsKey) {
    setReadKey(listsKey);
    setRecentSlugsInternal(stored ? readRecentDocs(recentKey) : []);
    setPinnedSlugsInternal(stored ? readPinnedDocs(recentKey) : []);
  }

  const setRecentSlugs = useCallback<typeof setRecentSlugsInternal>(
    (next) => setRecentSlugsInternal(next),
    [],
  );
  const setPinnedSlugs = useCallback<typeof setPinnedSlugsInternal>(
    (next) => setPinnedSlugsInternal(next),
    [],
  );

  const togglePin = useCallback(
    (slug: string) => {
      if (stored) {
        setPinnedSlugsInternal(togglePinnedDoc(recentKey, slug));
        return;
      }
      setPinnedSlugsInternal((current) => (current.includes(slug) ? current.filter((s) => s !== slug) : [slug, ...current]));
    },
    [recentKey, stored],
  );

  const rememberRecent = useCallback(
    (slug: string) => {
      if (stored) setRecentSlugsInternal(pushRecentDoc(recentKey, slug));
      else setRecentSlugsInternal((current) => [slug, ...current.filter((s) => s !== slug)].slice(0, RECENTS_HELD));
    },
    [recentKey, stored],
  );

  const pinnedSet = useMemo(() => new Set(pinnedSlugs), [pinnedSlugs]);

  return {
    recentKey,
    recentSlugs,
    setRecentSlugs,
    pinnedSlugs,
    setPinnedSlugs,
    pinnedSet,
    togglePin,
    rememberRecent,
  };
}
