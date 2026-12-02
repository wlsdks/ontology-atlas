import { useMemo } from 'react';
import { useOpenFolderManifest } from '@/entities/vault-session';
import { deriveOntologyFromVault } from '@/entities/docs-vault';
import {
  isAuthorableOntologyDocument,
  resolveDocsVaultSlugAlias,
} from '../lib/docs-vault-collection';

/**
 * The open folder's documents as this reader scopes them, and the document its address names: the
 * selected document is the address's `?slug=`, resolved through moves and the packaged prefix. An
 * address naming an existing file outside the concept documents opens that one file alone.
 */
export function useVaultManifest({
  querySlug,
  documentScope,
}: {
  querySlug: string | null;
  documentScope: 'all' | 'ontology';
}) {
  const manifest = useOpenFolderManifest();
  const normalizedQuerySlug = useMemo(
    () => resolveDocsVaultSlugAlias(querySlug, manifest.docs, manifest.aliases),
    [manifest.aliases, manifest.docs, querySlug],
  );
  const legacyTargetDoc = useMemo(
    () => normalizedQuerySlug
      ? manifest.docs.find((doc) => doc.slug === normalizedQuerySlug) ?? null
      : null,
    [manifest.docs, normalizedQuerySlug],
  );
  const legacyDocumentMode = Boolean(
    legacyTargetDoc && !isAuthorableOntologyDocument(legacyTargetDoc),
  );
  const scopedDocs = useMemo(
    () => legacyDocumentMode && legacyTargetDoc
      ? [legacyTargetDoc]
      : documentScope === 'ontology'
      ? manifest.docs.filter(isAuthorableOntologyDocument)
      : manifest.docs,
    [documentScope, legacyDocumentMode, legacyTargetDoc, manifest.docs],
  );
  const scopedDocSlugs = useMemo(
    () => new Set(scopedDocs.map((doc) => doc.slug)),
    [scopedDocs],
  );
  const ontologyDerivation = useMemo(
    () => deriveOntologyFromVault(manifest),
    [manifest],
  );

  const docsBySlug = useMemo(() => {
    const map = new Map<string, (typeof manifest.docs)[number]>();
    for (const d of manifest.docs) map.set(d.slug, d);
    return map;
  }, [manifest]);
  const selectedSlug = normalizedQuerySlug;
  const selectedDoc = selectedSlug && scopedDocSlugs.has(selectedSlug)
    ? (docsBySlug.get(selectedSlug) ?? null)
    : null;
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
    normalizedQuerySlug,
    selectedSlug,
    legacyDocumentMode,
    scopedDocs,
    scopedDocSlugs,
    selectedDoc,
    ontologyDerivation,
    docsBySlug,
    vaultSlugs,
    refSlugResolver,
  };
}
