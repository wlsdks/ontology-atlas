import type { BundledVaultDoc } from './bundled-manifest';
import type { StaticVaultSource } from './static-vault-source';

/** What `scripts/docs-vault/build-docs-vault.mjs` writes for one locale of a sample (`sample-storefront.ko.json`). */
export interface SampleOverlay {
  locale: string;
  docs: BundledVaultDoc[];
  content: Record<string, string>;
}

/**
 * The sample in a reader's language: each translated document replaces the English one with its
 * slug, body included; every other document, the tree and the backlinks stay English, which the
 * build keeps true by refusing a translation that links elsewhere. O(documents).
 */
export function withSampleOverlay(source: StaticVaultSource, overlay: SampleOverlay): StaticVaultSource {
  const translated = new Map(overlay.docs.map((doc) => [doc.slug, doc]));
  return {
    ...source,
    manifest: {
      ...source.manifest,
      docs: source.manifest.docs.map((doc) => translated.get(doc.slug) ?? doc),
    },
    content: { ...source.content, ...overlay.content },
  };
}
