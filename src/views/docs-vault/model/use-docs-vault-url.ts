import { useCallback, useEffect, useMemo } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { topologyProjectAddress } from '@/entities/project';
import {
  buildTopologyReturnMarker,
  parseTopologyReturnMarker,
} from '@/entities/knowledge-graph';
import { docsVaultAddress } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import {
  DEFAULT_DOCS_TREE_GROUP,
  DEFAULT_DOCS_TREE_SORT,
  type DocsTreeGroup,
  type DocsTreeSort,
} from '@/widgets/docs-vault';
import { nextDocsVaultSearch, type DocsVaultAddressChange } from '../lib/docs-vault-search';
import type { useVaultManifest } from './use-vault-manifest';

/**
 * The reader's state as its address holds it: the open document and the list order are read from the
 * route's query and written back to it, never copied into React state.
 */
export function useDocsVaultAddress(search: LibrarySearch) {
  const querySlug = search.slug ?? null;
  const queryDogfood = search.dogfood ?? null;
  const treeSort: DocsTreeSort = search.sort ?? DEFAULT_DOCS_TREE_SORT;
  const treeGroup: DocsTreeGroup = search.group ?? DEFAULT_DOCS_TREE_GROUP;
  // `via=topology:<nodeId>` sends the crumb back to that node, selected.
  const topologyReturnNode = parseTopologyReturnMarker(search.via);
  const projectsListAddress = DESTINATION_ADDRESS.projects;
  const getDocAddress = useCallback(
    (slug: string, hash?: string) =>
      docsVaultAddress({
        slug,
        hash,
        via: topologyReturnNode
          ? buildTopologyReturnMarker(topologyReturnNode)
          : null,
      }),
    [topologyReturnNode],
  );
  // `/?p=` loses its query in the locale-less root redirect; link /topology directly.
  const getProjectAddress = useCallback(
    (slug: string) => topologyProjectAddress(slug),
    [],
  );

  const replaceSearch = useReplaceSearch<LibrarySearch>();
  const writeAddress = useCallback(
    (change: DocsVaultAddressChange) => replaceSearch((previous) => nextDocsVaultSearch(previous, change)),
    [replaceSearch],
  );
  const handleTreeSortChange = useCallback((sort: DocsTreeSort) => writeAddress({ sort }), [writeAddress]);
  const handleTreeGroupChange = useCallback((group: DocsTreeGroup) => writeAddress({ group }), [writeAddress]);
  // Both keep the hash on show (`hash: true`), so a section anchor survives the move.
  const generalDocsAddress = useCallback((slug: string): AppAddress => {
    const { tab: _tab, ...rest } = search;
    return { to: '/$locale/docs/', search: { ...rest, slug }, hash: true };
  }, [search]);
  const legacyLibraryRedirectAddress = useCallback(
    (): AppAddress => ({ to: '/$locale/library/', search: { ...search, tab: 'ontology' }, hash: true }),
    [search],
  );
  const libraryOntologyAddress = useMemo((): AppAddress => {
    const { slug: _slug, ...rest } = search;
    return { to: '/$locale/library/', search: { ...rest, tab: 'ontology' } };
  }, [search]);
  return {
    querySlug,
    queryDogfood,
    treeSort,
    treeGroup,
    getDocAddress,
    getProjectAddress,
    projectsListAddress,
    writeAddress,
    handleTreeSortChange,
    handleTreeGroupChange,
    generalDocsAddress,
    legacyLibraryRedirectAddress,
    libraryOntologyAddress,
  };
}

/** An address the reader does not show here moves to the screen that does, once the folder has settled. */
export function useDocsVaultRedirects({
  address,
  vault,
  vaultScopeSettled,
}: {
  address: ReturnType<typeof useDocsVaultAddress>;
  vault: ReturnType<typeof useVaultManifest>;
  vaultScopeSettled: boolean;
}) {
  const { generalDocsAddress, legacyLibraryRedirectAddress } = address;
  const { outOfScopeQuerySlug, legacyRedirectToLibrary } = vault;
  const navigate = useNavigate({ from: '/$locale' });
  useEffect(() => {
    if (!vaultScopeSettled || !outOfScopeQuerySlug) return;
    void navigate({ ...generalDocsAddress(outOfScopeQuerySlug), replace: true, resetScroll: false });
  }, [generalDocsAddress, navigate, outOfScopeQuerySlug, vaultScopeSettled]);
  useEffect(() => {
    if (!vaultScopeSettled || !legacyRedirectToLibrary) return;
    void navigate({ ...legacyLibraryRedirectAddress(), replace: true, resetScroll: false });
  }, [legacyLibraryRedirectAddress, legacyRedirectToLibrary, navigate, vaultScopeSettled]);
}
