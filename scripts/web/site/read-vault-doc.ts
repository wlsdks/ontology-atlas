import { resolveStaticVaultSource } from '@/entities/docs-vault';
import type { GatewayDocument } from '@/views/gateway-doc';

import { markdownBody } from '../../lib/frontmatter-codec.mjs';

/**
 * Reads the vault documents the gateway's reading pages render, while the website is built. The
 * bundled vault JSON is a static import here, so no page imports this file or every page ships it.
 */

/**
 * Vault slug to raw markdown, or `null`. `'dogfood'` is pinned: the guide and changelog are this
 * product's documents, not the chosen sample's. The resolver is still used (importing the raw JSON
 * would break its contract); only the argument is fixed.
 */
export function readVaultDoc(slug: string): string | null {
  const { content, contentPreviews } = resolveStaticVaultSource('dogfood');
  const doc = content[slug];
  if (typeof doc === 'string') return markdownBody(doc);
  // A document not fully bundled (CHANGELOG) is read from its truncated preview; the folded count comes from `readVaultDocOmittedSections`.
  const preview = contentPreviews?.[slug];
  return typeof preview?.body === 'string' ? preview.body : null;
}

/**
 * Sections already folded at bundle time in `readVaultDoc(slug)`'s body. `GatewayDocPage` adds its
 * own fold to this, or the bundle's truncation would go unstated.
 */
export function readVaultDocOmittedSections(slug: string): number {
  const { contentPreviews } = resolveStaticVaultSource('dogfood');
  return contentPreviews?.[slug]?.omittedSections ?? 0;
}

export function readGatewayDocument(slug: string): GatewayDocument {
  return { raw: readVaultDoc(slug), bundledOmittedSections: readVaultDocOmittedSections(slug), language: 'en' };
}
