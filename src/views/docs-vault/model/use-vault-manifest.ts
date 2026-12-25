import { useCallback, useMemo, useState } from 'react';
import { mapCensusOf } from '../lib/map-census';
import { ontologyOfManifest, useDocumentDraftScope, useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import type { DocumentCollection } from '@/shared/lib/open-vault/validation-protocol';
import { isOrganizationFolder, plainDocumentCount } from '@/shared/lib/vault-folder/folder-contents';
import { useHeldDocument } from '@/widgets/docs-vault';
import { useDocumentLists } from './use-document-lists';

/**
 * The open folder's documents as this reader scopes them, and the document its address names: the
 * selected document is the address's `?slug=`, resolved through moves and the packaged prefix. An
 * address naming an existing file outside the concept documents opens that one file alone.
 */
export function useVaultManifest({
  querySlug,
  documentScope,
  initialCollection,
}: {
  querySlug: string | null;
  documentScope: 'all' | 'ontology';
  initialCollection: DocumentCollection;
}) {
  const manifest = useOpenFolderManifest();
  const { lists, settled, resolvedAddress: normalizedQuerySlug, addressSettled } = useDocumentLists({
    docs: manifest.docs,
    preferred: initialCollection,
    address: querySlug || null,
  });
  const docsBySlug = useMemo(
    () => new Map(manifest.docs.map((doc) => [doc.slug, doc])),
    [manifest.docs],
  );
  const { status } = useLocalVaultState('status');
  /** What the person is doing here to the file of the document this address names. */
  const [taking, setTaking] = useState<{ address: string | null; by: 'move' | 'delete' } | null>(null);
  if (taking && taking.address !== querySlug) setTaking(null);
  const takeSelected = useCallback((by: 'move' | 'delete' | null) => setTaking(by && { address: querySlug, by }), [querySlug]);
  const { doc: selectedDoc, isGone: selectedIsGone, movedTo: selectedMovedTo, stayBehind } = useHeldDocument({
    vaultScope: useDocumentDraftScope(),
    address: querySlug,
    found: normalizedQuerySlug ? (docsBySlug.get(normalizedQuerySlug) ?? null) : null,
    documents: manifest.docs,
    isRead: status === 'loaded',
    takenBy: taking?.by ?? null,
  });
  const selectedSlug = (selectedIsGone || selectedMovedTo !== null) && selectedDoc ? selectedDoc.slug : normalizedQuerySlug;
  // A folder of plain notes, or of an organization, has no concept document to list, so it lists every one it has.
  const listsEvery = documentScope === 'all' || plainDocumentCount(manifest) > 0 || isOrganizationFolder(manifest);
  // A document saved since the lists were made is not judged yet, so it stays where it was opened.
  const legacyDocumentMode = Boolean(
    !listsEvery && selectedDoc && lists.judged.has(selectedDoc.slug) && !lists.concepts.has(selectedDoc.slug),
  );
  const scopedDocs = useMemo(
    () => legacyDocumentMode && selectedDoc
      ? [selectedDoc]
      : listsEvery
      ? manifest.docs
      : manifest.docs.filter((doc) => lists.concepts.has(doc.slug)),
    [legacyDocumentMode, lists, listsEvery, manifest.docs, selectedDoc],
  );
  const scopedDocSlugs = useMemo(
    () => new Set(scopedDocs.map((doc) => doc.slug)),
    [scopedDocs],
  );
  const ontologyDerivation = useMemo(
    () => ontologyOfManifest(manifest),
    [manifest],
  );

  const mapCensus = useMemo(() => mapCensusOf(ontologyDerivation), [ontologyDerivation]);

  const vaultSlugs = useMemo(
    () => new Set(manifest.docs.map((d) => d.slug)),
    [manifest],
  );
  // Frontmatter references use a bare slug; resolve path form first, then the
  // frontmatter `slug`, then path tail. Unresolved references are not links.
  const refSlugResolver = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of manifest.docs) map.set(d.slug, d.slug);
    for (const d of manifest.docs) {
      const fmSlug =
        typeof d.frontmatter?.slug === "string" ? d.frontmatter.slug.trim() : "";
      if (fmSlug && !map.has(fmSlug)) map.set(fmSlug, d.slug);
    }
    for (const d of manifest.docs) {
      const tail = d.slug.split("/").pop() ?? "";
      if (tail && !map.has(tail)) map.set(tail, d.slug);
    }
    return map;
  }, [manifest]);
  return {
    manifest,
    lists,
    /** False until Rust named the lists of this folder; nothing is drawn or decided from them before. */
    listsSettled: settled,
    /** False while the document an address names is still asked for. */
    addressSettled,
    normalizedQuerySlug,
    selectedSlug,
    legacyDocumentMode,
    scopedDocs,
    scopedDocSlugs,
    selectedDoc,
    /** The document's file left the folder, and it is shown only for the words it never saved. */
    selectedIsGone,
    /** Where the document's file stands now, once another program renamed it. */
    selectedMovedTo,
    stayBehind,
    /** Says what is about to happen to the shown document's file, or with null that it did not. */
    takeSelected,
    ontologyDerivation,
    mapCensus,
    docsBySlug,
    vaultSlugs,
    refSlugResolver,
  };
}
