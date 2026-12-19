import { useMemo } from 'react';
import { useLocalVaultState } from '@/entities/vault-session';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { VaultIndexStatus } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import type { TextSearch } from '@/shared/lib/vault-folder/vault-index/text-search';
import { useVaultIndexHits } from '@/shared/lib/vault-folder/vault-index/use-vault-index-hits';

/** As many as the palette lists; Rust reads each hit file to show its matching line. */
export const TEXT_SEARCH_HITS = 15;

/** The files the folder's index found for a query: where they are, never what they hold. */
export interface TextSearchHits {
  rootPath: string;
  paths: string[];
}

/**
 * The palette's search inside documents: the index's best hits for the query. The page holds their
 * paths only; Rust reads the files when it ranks the rows. With no folder open, or `enabled` false,
 * both results are absent and the palette ranks titles, summaries, slugs and tags.
 */
export function useVaultTextSearch({ query, enabled }: { query: string; enabled: boolean }): {
  hits: TextSearchHits | undefined;
  status: VaultIndexStatus | null;
  text: TextSearch;
  askAgain: () => void;
} {
  const { handle } = useLocalVaultState('handle');
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const { hits, status, text, askAgain } = useVaultIndexHits({ rootPath, query, limit: TEXT_SEARCH_HITS, enabled });
  // The previous answer's files stay while the next query settles, so rows do not flicker; Rust
  // ranks them by the current query.
  const isAsked = query.trim() !== '';
  const found = useMemo(
    () => (rootPath !== null && hits !== undefined && isAsked ? { rootPath, paths: hits.map((hit) => hit.path) } : undefined),
    [rootPath, hits, isAsked],
  );
  return { hits: found, status, text, askAgain };
}
