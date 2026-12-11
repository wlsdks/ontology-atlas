// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { BundledVaultDoc } from '../lib/bundled-vault/bundled-manifest';
import type { VaultHeading } from '../model/vault-manifest';
import dogfoodContent from '../data/content.json';
import dogfoodHeadings from '../data/manifest.headings.json';
import dogfoodManifest from '../data/manifest.json';
import storefrontContent from '../data/sample-storefront.content.json';
import storefrontHeadings from '../data/sample-storefront.headings.json';
import storefrontManifest from '../data/sample-storefront.manifest.json';
import { deriveDocumentDetail } from './document-detail';

/**
 * The subject is what the bundling script wrote, so this reads the generated samples themselves. It asserts
 * only what holds for any vault the script bundles: every document's derived detail equals the script's, so
 * an edit to `docs/ontology/` cannot change the verdict unless the two extractors disagree on it.
 */
const SAMPLES = [
  ['dogfood', dogfoodManifest, dogfoodContent, dogfoodHeadings],
  ['storefront', storefrontManifest, storefrontContent, storefrontHeadings],
] as const;

describe('deriveDocumentDetail equals the detail the bundling script wrote', () => {
  it.each(SAMPLES)('matches the headings and word count of every document of the bundled %s sample', (_name, manifest, rawContent, rawHeadings) => {
    const content = rawContent as Record<string, string>;
    const headings = rawHeadings as Record<string, VaultHeading[]>;
    const docs = (manifest as unknown as { docs: BundledVaultDoc[] }).docs;
    expect(docs.length).toBeGreaterThan(0);
    for (const doc of docs) {
      const raw = content[doc.slug];
      expect(raw, doc.slug).toBeTypeOf('string');
      const derived = deriveDocumentDetail(raw);
      // The script cuts excerpts with its own copy of the extractor, so a bundled sample serves
      // its inline excerpt; its headings and word count are an independent oracle.
      expect([derived.headings, derived.wordCount], doc.slug).toEqual([headings[doc.slug] ?? [], doc.wordCount]);
    }
  });
});
