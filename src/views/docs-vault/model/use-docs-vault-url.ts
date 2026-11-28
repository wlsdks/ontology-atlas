import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { topologyProjectAddress } from '@/entities/project';
import {
  buildTopologyReturnMarker,
  parseTopologyReturnMarker,
} from '@/entities/knowledge-graph';
import { docsVaultAddress } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { firstSearchText } from '@/shared/lib/navigation/search-text';
import { stringifySearch } from '@/shared/lib/navigation/atlas-search';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { usePrevious } from '@/shared/lib/use-previous';
import {
  parseDocsTreeGroup,
  parseDocsTreeSort,
  type DocsTreeGroup,
  type DocsTreeSort,
} from '@/widgets/docs-vault';
import { replaceDocsVaultUrlState } from '../lib/url-state';
import {
  parseDocsVaultView as parseView,
  scheduleStateSync,
  type DocsVaultView,
} from '../lib/persistence';
import type { useVaultManifest } from './use-vault-manifest';

export function useDocsVaultAddress(search: LibrarySearch) {
  const { pathname: routePathname } = useCommittedAddress();
  const searchString = useMemo(() => stringifySearch(search), [search]);
  const searchParams = useMemo(() => new URLSearchParams(searchString), [searchString]);
  const querySlug = firstSearchText(search.slug) ?? null;
  const queryView = parseView(firstSearchText(search.view));
  const queryDogfood = firstSearchText(search.dogfood) ?? null;
  const queryTreeSort = parseDocsTreeSort(firstSearchText(search.sort));
  const queryTreeGroup = parseDocsTreeGroup(firstSearchText(search.group));
  // `via=topology:<nodeId>` sends the crumb back to that node, selected.
  const topologyReturnNode = parseTopologyReturnMarker(firstSearchText(search.via));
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

  const replaceUrlState = replaceDocsVaultUrlState;
  const [view, setView] = useState<DocsVaultView>(queryView);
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
    const { slug: _slug, view: _view, ...rest } = search;
    return { to: '/$locale/library/', search: { ...rest, tab: 'ontology' } };
  }, [search]);
  return {
    searchParams,
    routePathname,
    querySlug,
    queryView,
    view,
    setView,
    queryDogfood,
    queryTreeSort,
    queryTreeGroup,
    getDocAddress,
    getProjectAddress,
    projectsListAddress,
    replaceUrlState,
    generalDocsAddress,
    legacyLibraryRedirectAddress,
    libraryOntologyAddress,
  };
}

export function useDocsVaultUrlSync({
  address,
  vault,
  selectedSlug,
  setSelectedSlug,
  setAdvancedOpen,
  vaultScopeSettled,
}: {
  address: ReturnType<typeof useDocsVaultAddress>;
  vault: ReturnType<typeof useVaultManifest>;
  selectedSlug: string | null;
  setSelectedSlug: (slug: string | null) => void;
  setAdvancedOpen: (open: boolean) => void;
  vaultScopeSettled: boolean;
}) {
  const {
    searchParams,
    queryView,
    queryTreeSort,
    queryTreeGroup,
    view,
    setView,
    replaceUrlState,
    generalDocsAddress,
    legacyLibraryRedirectAddress,
  } = address;
  const { normalizedQuerySlug, outOfScopeQuerySlug, legacyRedirectToLibrary } = vault;
  const navigate = useNavigate({ from: '/$locale' });
  const [treeSort, setTreeSort] = useState<DocsTreeSort>(queryTreeSort);
  const [treeGroup, setTreeGroup] = useState<DocsTreeGroup>(queryTreeGroup);
  const initialPrefsAppliedRef = useRef(false);
  useEffect(() => {
    if (initialPrefsAppliedRef.current) return;
    initialPrefsAppliedRef.current = true;
    scheduleStateSync(() => {
      if (!searchParams.has('view')) setView(queryView);
    });
  }, [searchParams, queryView, setView]);

  useEffect(() => {
    if (!vaultScopeSettled || !outOfScopeQuerySlug) return;
    void navigate({ ...generalDocsAddress(outOfScopeQuerySlug), replace: true, resetScroll: false });
  }, [generalDocsAddress, navigate, outOfScopeQuerySlug, vaultScopeSettled]);
  useEffect(() => {
    if (!vaultScopeSettled || !legacyRedirectToLibrary) return;
    void navigate({ ...legacyLibraryRedirectAddress(), replace: true, resetScroll: false });
  }, [legacyLibraryRedirectAddress, legacyRedirectToLibrary, navigate, vaultScopeSettled]);
  const previousQuerySlug = usePrevious(normalizedQuerySlug);
  useEffect(() => {
    if (outOfScopeQuerySlug) return;
    if (previousQuerySlug !== normalizedQuerySlug && normalizedQuerySlug !== selectedSlug) {
      scheduleStateSync(() => setSelectedSlug(normalizedQuerySlug));
    }
  }, [normalizedQuerySlug, outOfScopeQuerySlug, previousQuerySlug, selectedSlug, setSelectedSlug]);
  const previousQueryView = usePrevious(queryView);
  useEffect(() => {
    if (previousQueryView !== queryView && queryView !== view) {
      scheduleStateSync(() => setView(queryView));
    }
  }, [previousQueryView, queryView, view, setView]);
  // Order also changes through back, shared links and agent URLs.
  const previousQueryTreeSort = usePrevious(queryTreeSort);
  useEffect(() => {
    if (previousQueryTreeSort !== queryTreeSort && queryTreeSort !== treeSort) {
      scheduleStateSync(() => setTreeSort(queryTreeSort));
    }
  }, [previousQueryTreeSort, queryTreeSort, treeSort]);
  const previousQueryTreeGroup = usePrevious(queryTreeGroup);
  useEffect(() => {
    if (previousQueryTreeGroup !== queryTreeGroup && queryTreeGroup !== treeGroup) {
      scheduleStateSync(() => setTreeGroup(queryTreeGroup));
    }
  }, [previousQueryTreeGroup, queryTreeGroup, treeGroup]);

  const handleViewChange = useCallback(
    (next: DocsVaultView) => {
      setView(next);
      replaceUrlState({ view: next });
      setAdvancedOpen(false);
    },
    [replaceUrlState, setAdvancedOpen, setView],
  );

  const handleTreeSortChange = useCallback(
    (next: DocsTreeSort) => {
      setTreeSort(next);
      replaceUrlState({ sort: next });
    },
    [replaceUrlState],
  );

  const handleTreeGroupChange = useCallback(
    (next: DocsTreeGroup) => {
      setTreeGroup(next);
      replaceUrlState({ group: next });
    },
    [replaceUrlState],
  );
  return {
    treeSort,
    treeGroup,
    handleViewChange,
    handleTreeSortChange,
    handleTreeGroupChange,
  };
}
