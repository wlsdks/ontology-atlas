import { describe, expect, it } from 'vitest';
import type { BundledVaultDoc } from './bundled-manifest';
import { withSampleOverlay } from './sample-overlay';
import type { StaticVaultSource } from './static-vault-source';

function doc(slug: string, description: string): BundledVaultDoc {
  return {
    slug,
    path: `samples/storefront/${slug}.md`,
    title: slug,
    description,
    tags: [],
    frontmatter: { kind: 'domain', description },
    headings: [],
    linksOut: [],
    excerpt: description,
    wordCount: 1,
    updatedAt: '2026-12-14',
  } as BundledVaultDoc;
}

describe('withSampleOverlay', () => {
  const english: StaticVaultSource = {
    source: 'storefront',
    manifest: {
      version: '1',
      generatedAt: '2026-12-14',
      docs: [doc('domains/order', 'Owns the order.'), doc('domains/payment', 'Owns the money.')],
      backlinkSources: { 'domains/payment': ['domains/order'] },
      tags: {},
      tree: { name: 'storefront', path: '', type: 'dir' },
    } as StaticVaultSource['manifest'],
    content: { 'domains/order': '# Orders', 'domains/payment': '# Payments' },
  };

  it('replaces the translated documents and their bodies, in place, and keeps the rest English', () => {
    const korean = withSampleOverlay(english, {
      locale: 'ko',
      docs: [doc('domains/order', '주문을 맡습니다.')],
      content: { 'domains/order': '# 주문' },
    });

    expect(korean.manifest.docs.map((entry) => [entry.slug, entry.description])).toEqual([
      ['domains/order', '주문을 맡습니다.'],
      ['domains/payment', 'Owns the money.'],
    ]);
    expect(korean.content).toEqual({ 'domains/order': '# 주문', 'domains/payment': '# Payments' });
    expect(korean.manifest.backlinkSources).toBe(english.manifest.backlinkSources);
    expect(english.manifest.docs[0]?.description).toBe('Owns the order.');
  });
});
