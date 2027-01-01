import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import type { VaultManifest } from '@/entities/docs-vault';
import type { DocumentCollection } from '@/shared/lib/open-vault/validation-protocol';
import type { useDocsVaultAddress } from './use-docs-vault-url';
import type { useDocsVaultFolder } from './use-docs-vault-folder';
import type { useDocTabs } from './use-doc-tabs';
import type { useQuerySlugVerdict } from './use-query-slug-verdict';
import type { useVaultManifest } from './use-vault-manifest';

export function useDocCollection({
  address,
  vault,
  src,
  tabs,
  appTouchedSlugsRef,
  documentScope,
  initialCollection,
  setActiveTag,
}: {
  address: ReturnType<typeof useDocsVaultAddress>;
  vault: ReturnType<typeof useVaultManifest>;
  src: ReturnType<typeof useDocsVaultFolder>;
  tabs: ReturnType<typeof useDocTabs>;
  appTouchedSlugsRef: ReturnType<typeof useQuerySlugVerdict>['appTouchedSlugsRef'];
  documentScope: 'all' | 'ontology';
  initialCollection: DocumentCollection;
  setActiveTag: (tag: string | null) => void;
}) {
  const { writeAddress, generalDocsAddress } = address;
  const {
    manifest,
    lists,
    listsSettled,
    legacyDocumentMode,
    docsBySlug,
    scopedDocs,
    scopedDocSlugs,
    selectedSlug,
    selectedDoc,
  } = vault;
  const { recentSlugs, rememberRecent, pinnedSlugs, vaultScopeSettled } = src;
  const {
    openDocTabsHydrated,
    pendingRestoredActiveSlug,
    rememberActiveSlug,
    closeDocTabInWorkingSet,
  } = tabs;
  const navigate = useNavigate({ from: '/$locale' });
  const [docCollection, setDocCollection] = useState<DocumentCollection>(initialCollection);
  const [highlightQuery, setHighlightQuery] = useState<string | undefined>(undefined);
  const docsOf = useCallback(
    (collection: DocumentCollection): VaultManifest['docs'] => {
      if (documentScope === 'ontology') return scopedDocs;
      if (collection === 'all') return manifest.docs;
      return manifest.docs.filter((doc) => lists.ontology.has(doc.slug) === (collection === 'ontology'));
    },
    [documentScope, lists, manifest.docs, scopedDocs],
  );
  const firstReadableSlug = useCallback(
    (docs: VaultManifest['docs']) => docs.find((doc) => !lists.profiles.has(doc.slug))?.slug,
    [lists],
  );
  const collectionDocs = useMemo(() => docsOf(docCollection), [docCollection, docsOf]);
  const collectionTags = useMemo(() => {
    const shown = new Set(collectionDocs.map((doc) => doc.slug));
    return Object.fromEntries(
      Object.entries(manifest.tags)
        .map(([tag, slugs]) => [tag, slugs.filter((slug) => shown.has(slug))] as const)
        .filter(([, slugs]) => slugs.length > 0),
    );
  }, [collectionDocs, manifest.tags]);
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

  const collectionCounts = useMemo<Record<DocumentCollection, number>>(
    () => ({
      all: scopedDocs.length,
      guides: documentScope === 'ontology' ? 0 : docsOf('guides').length,
      ontology: docsOf('ontology').length,
    }),
    [docsOf, documentScope, scopedDocs],
  );
  const collectionPinnedSlugs = useMemo(
    () => pinnedSlugs.filter((slug) => collectionDocSlugs.has(slug)),
    [collectionDocSlugs, pinnedSlugs],
  );
  const collectionRecentSlugs = useMemo(
    () => recentSlugs.filter((slug) => collectionDocSlugs.has(slug)),
    [collectionDocSlugs, recentSlugs],
  );
  // Reinterpret the default collection once, when documents first land, so the first screen
  // is not empty; repeating it would undo a deliberately chosen empty collection.
  const [initialCollectionResolved, setInitialCollectionResolved] = useState(false);
  if (documentScope !== 'ontology' && !initialCollectionResolved && listsSettled && manifest.docs.length > 0) {
    setInitialCollectionResolved(true);
    setDocCollection(lists.opensOn);
  }

  // A newly opened document moves the list to its collection, unless the list shows them all.
  const [collectionFollowedDoc, setCollectionFollowedDoc] = useState<typeof selectedDoc>(null);
  if (selectedDoc !== collectionFollowedDoc && (!selectedDoc || lists.judged.has(selectedDoc.slug))) {
    setCollectionFollowedDoc(selectedDoc);
    if (documentScope !== 'ontology' && selectedDoc && docCollection !== 'all') {
      setDocCollection(lists.ontology.has(selectedDoc.slug) ? 'ontology' : 'guides');
    }
  }

  const pickDefaultDocForCollection = useCallback(
    (collection: DocumentCollection): string | null => {
      const docs = docsOf(collection);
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
    [docsOf, firstReadableSlug, pinnedSlugs, recentSlugs],
  );

  const handleCollectionChange = useCallback(
    (next: DocumentCollection) => {
      if (documentScope === 'ontology') return;
      setDocCollection(next);
      setActiveTag(null);
      const nextSlugs = new Set(docsOf(next).map((doc) => doc.slug));
      if (selectedSlug && nextSlugs.has(selectedSlug)) return;

      writeAddress({ slug: pickDefaultDocForCollection(next) });
    },
    [docsOf, documentScope, pickDefaultDocForCollection, writeAddress, selectedSlug, setActiveTag],
  );

  useEffect(() => {
    if (!openDocTabsHydrated || pendingRestoredActiveSlug) return;
    if (selectedDoc) return;
    if (!vaultScopeSettled) return;
    // The app is moving this document: its new address is on the way, and opening another one here
    // would win over it.
    if (selectedSlug && appTouchedSlugsRef.current.has(selectedSlug)) return;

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
  }, [collectionDocSlugs, collectionDocs, collectionPinnedSlugs, collectionRecentSlugs, firstReadableSlug, openDocTabsHydrated, pendingRestoredActiveSlug, selectedDoc, selectedSlug, vaultScopeSettled, writeAddress, appTouchedSlugsRef]);

  /** A document outside the concept documents; one saved since the lists were made is not judged yet. */
  const opensElsewhere = useCallback(
    (slug: string) => {
      if (documentScope !== 'ontology' || scopedDocSlugs.has(slug)) return false;
      return legacyDocumentMode || lists.judged.has(slug) || !docsBySlug.has(slug);
    },
    [docsBySlug, documentScope, legacyDocumentMode, lists, scopedDocSlugs],
  );

  const openDocument = useCallback(
    (slug: string, { query, addsHistoryEntry }: { query?: string; addsHistoryEntry: boolean }) => {
      if (opensElsewhere(slug)) {
        void navigate({ ...generalDocsAddress(slug), resetScroll: false });
        return;
      }
      rememberActiveSlug(slug);
      setHighlightQuery(query);
      rememberRecent(slug);
      writeAddress({ slug }, { addsHistoryEntry });
    },
    [generalDocsAddress, opensElsewhere, rememberActiveSlug, writeAddress, navigate, rememberRecent],
  );
  /** The document a person chose to read; Back leads to the one read before it. */
  const handleSelect = useCallback(
    (slug: string, query?: string) => openDocument(slug, { query, addsHistoryEntry: slug !== selectedSlug }),
    [openDocument, selectedSlug],
  );

  const handleCloseDocTab = useCallback(
    (slug: string) => {
      const nextActiveSlug = closeDocTabInWorkingSet(slug, selectedSlug);
      if (nextActiveSlug) {
        openDocument(nextActiveSlug, { addsHistoryEntry: false });
        return;
      }
      const fallbackSlug = collectionDocSlugs.has('README')
        ? 'README'
        : firstReadableSlug(collectionDocs);
      if (fallbackSlug) {
        openDocument(fallbackSlug, { addsHistoryEntry: false });
      } else {
        writeAddress({ slug: null });
      }
    },
    [
      closeDocTabInWorkingSet,
      selectedSlug,
      openDocument,
      collectionDocSlugs,
      collectionDocs,
      firstReadableSlug,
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
