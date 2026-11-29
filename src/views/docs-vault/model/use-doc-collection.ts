import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import type { VaultManifest } from '@/entities/docs-vault';
import { pushRecentDoc } from '@/widgets/docs-vault';
import {
  buildTagIndexForDocs,
  filterDocsByCollection,
  firstReadableSlug,
  followMovedSlugs,
  resolveDocsVaultCollection,
  resolveInitialDocsCollection,
  type DocsVaultCollection,
  type DocsVaultDocCollection,
} from '../lib/docs-vault-collection';
import type { useDocsVaultAddress } from './use-docs-vault-url';
import type { useDocsVaultFolder } from './use-docs-vault-folder';
import type { useDocTabs } from './use-doc-tabs';
import type { useVaultManifest } from './use-vault-manifest';

export function useDocCollection({
  address,
  vault,
  src,
  tabs,
  documentScope,
  initialCollection,
  setActiveTag,
}: {
  address: ReturnType<typeof useDocsVaultAddress>;
  vault: ReturnType<typeof useVaultManifest>;
  src: ReturnType<typeof useDocsVaultFolder>;
  tabs: ReturnType<typeof useDocTabs>;
  documentScope: 'all' | 'ontology';
  initialCollection: DocsVaultDocCollection;
  setActiveTag: (tag: string | null) => void;
}) {
  const { writeAddress, generalDocsAddress } = address;
  const {
    manifest,
    scopedDocs,
    scopedDocSlugs,
    selectedSlug,
    selectedDoc,
    outOfScopeQuerySlug,
  } = vault;
  const { recentKey, recentSlugs, setRecentSlugs, pinnedSlugs, vaultScopeSettled } = src;
  const {
    openDocTabsHydrated,
    pendingRestoredActiveSlug,
    rememberActiveSlug,
    closeDocTabInWorkingSet,
  } = tabs;
  const navigate = useNavigate({ from: '/$locale' });
  const [docCollection, setDocCollection] = useState<DocsVaultCollection>(initialCollection);
  const [highlightQuery, setHighlightQuery] = useState<string | undefined>(undefined);
  const collectionDocs = useMemo(
    () => documentScope === 'ontology'
      ? scopedDocs
      : filterDocsByCollection(manifest.docs, docCollection),
    [docCollection, documentScope, manifest.docs, scopedDocs],
  );
  const collectionTags = useMemo(
    () => buildTagIndexForDocs(collectionDocs),
    [collectionDocs],
  );
  const collectionTagCounts = useMemo(
    () =>
      Object.entries(collectionTags).map(([tag, slugs]) => ({
        tag,
        count: slugs.length,
      })),
    [collectionTags],
  );
  const collectionManifest = useMemo<VaultManifest>(
    () => ({
      ...manifest,
      docs: collectionDocs,
      tags: collectionTags,
    }),
    [collectionDocs, collectionTags, manifest],
  );
  const collectionDocSlugs = useMemo(
    () => new Set(collectionDocs.map((doc) => doc.slug)),
    [collectionDocs],
  );

  const collectionCounts = useMemo<Record<DocsVaultCollection, number>>(
    () => ({
      all: scopedDocs.length,
      guides: documentScope === 'ontology'
        ? 0
        : filterDocsByCollection(manifest.docs, 'guides').length,
      ontology: documentScope === 'ontology'
        ? scopedDocs.length
        : filterDocsByCollection(manifest.docs, 'ontology').length,
    }),
    [documentScope, manifest.docs, scopedDocs],
  );
  const collectionPinnedSlugs = useMemo(
    () => followMovedSlugs(pinnedSlugs, manifest.aliases).filter((slug) => collectionDocSlugs.has(slug)),
    [collectionDocSlugs, manifest.aliases, pinnedSlugs],
  );
  const collectionRecentSlugs = useMemo(
    () => followMovedSlugs(recentSlugs, manifest.aliases).filter((slug) => collectionDocSlugs.has(slug)),
    [collectionDocSlugs, manifest.aliases, recentSlugs],
  );
  // Reinterpret the default collection once, when documents first land, so the first screen
  // is not empty; repeating it would undo a deliberately chosen empty collection.
  const [initialCollectionResolved, setInitialCollectionResolved] = useState(false);
  if (documentScope !== 'ontology' && !initialCollectionResolved && manifest.docs.length > 0) {
    setInitialCollectionResolved(true);
    setDocCollection(resolveInitialDocsCollection(manifest.docs, initialCollection));
  }

  // A newly opened document moves the list to its collection, unless the list shows them all.
  const [collectionFollowedDoc, setCollectionFollowedDoc] = useState<typeof selectedDoc>(null);
  if (selectedDoc !== collectionFollowedDoc) {
    setCollectionFollowedDoc(selectedDoc);
    if (documentScope !== 'ontology' && selectedDoc && docCollection !== 'all') {
      setDocCollection(resolveDocsVaultCollection(selectedDoc));
    }
  }

  const pickDefaultDocForCollection = useCallback(
    (collection: DocsVaultCollection): string | null => {
      const docs = documentScope === 'ontology'
        ? scopedDocs
        : filterDocsByCollection(manifest.docs, collection);
      const slugs = new Set(docs.map((doc) => doc.slug));
      const candidates = [
        ...pinnedSlugs,
        ...recentSlugs,
        collection !== 'ontology' ? 'README' : null,
        collection !== 'ontology' ? 'FEATURES' : null,
        collection !== 'ontology' ? 'PRODUCT-DIRECTION' : null,
        collection !== 'ontology' ? 'ARCHITECTURE' : null,
        firstReadableSlug(docs),
      ];
      return (
        candidates.find((slug): slug is string => typeof slug === 'string' && slugs.has(slug)) ??
        null
      );
    },
    [documentScope, manifest.docs, pinnedSlugs, recentSlugs, scopedDocs],
  );

  const handleCollectionChange = useCallback(
    (next: DocsVaultCollection) => {
      if (documentScope === 'ontology') return;
      setDocCollection(next);
      setActiveTag(null);
      const nextSlugs = new Set(
        filterDocsByCollection(manifest.docs, next).map((doc) => doc.slug),
      );
      if (selectedSlug && nextSlugs.has(selectedSlug)) return;

      writeAddress({ slug: pickDefaultDocForCollection(next) });
    },
    [documentScope, manifest.docs, pickDefaultDocForCollection, writeAddress, selectedSlug, setActiveTag],
  );

  useEffect(() => {
    if (!openDocTabsHydrated || pendingRestoredActiveSlug) return;
    if (outOfScopeQuerySlug) return;
    if (selectedSlug && scopedDocSlugs.has(selectedSlug)) return;
    if (!vaultScopeSettled) return;

    const candidates = [
      ...collectionPinnedSlugs,
      ...collectionRecentSlugs,
      'README',
      'FEATURES',
      'PRODUCT-DIRECTION',
      'ARCHITECTURE',
      firstReadableSlug(collectionDocs),
    ];
    const nextSlug = candidates.find(
      (slug): slug is string => typeof slug === 'string' && collectionDocSlugs.has(slug),
    );
    if (!nextSlug) return;

    writeAddress({ slug: nextSlug });
  }, [collectionDocSlugs, collectionDocs, collectionPinnedSlugs, collectionRecentSlugs, openDocTabsHydrated, outOfScopeQuerySlug, pendingRestoredActiveSlug, scopedDocSlugs, selectedSlug, vaultScopeSettled, writeAddress]);

  const handleSelect = useCallback(
    (slug: string, query?: string) => {
      if (documentScope === 'ontology' && !scopedDocSlugs.has(slug)) {
        void navigate({ ...generalDocsAddress(slug), resetScroll: false });
        return;
      }
      rememberActiveSlug(slug);
      setHighlightQuery(query);
      setRecentSlugs(pushRecentDoc(recentKey, slug));
      writeAddress({ slug });
    },
    [documentScope, generalDocsAddress, recentKey, rememberActiveSlug, writeAddress, navigate, scopedDocSlugs, setRecentSlugs],
  );

  const handleCloseDocTab = useCallback(
    (slug: string) => {
      const nextActiveSlug = closeDocTabInWorkingSet(slug, selectedSlug);
      if (nextActiveSlug) {
        handleSelect(nextActiveSlug);
        return;
      }
      const fallbackSlug = collectionDocSlugs.has('README')
        ? 'README'
        : firstReadableSlug(collectionDocs);
      if (fallbackSlug) {
        handleSelect(fallbackSlug);
      } else {
        writeAddress({ slug: null });
      }
    },
    [
      closeDocTabInWorkingSet,
      selectedSlug,
      handleSelect,
      collectionDocSlugs,
      collectionDocs,
      writeAddress,
    ],
  );
  return {
    docCollection,
    highlightQuery,
    collectionDocs,
    collectionTagCounts,
    collectionManifest,
    collectionDocSlugs,
    collectionCounts,
    collectionPinnedSlugs,
    collectionRecentSlugs,
    handleCollectionChange,
    handleSelect,
    handleCloseDocTab,
  };
}
