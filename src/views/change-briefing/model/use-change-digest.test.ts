import { describe, expect, it } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';
import { conceptDocumentPaths, domainTitles } from './use-change-digest';

function doc(slug: string, frontmatter: Record<string, unknown>, title = slug): VaultDoc {
  return { slug, title, frontmatter } as unknown as VaultDoc;
}

describe('the concept documents a repository holds', () => {
  const docs = [
    { ...doc('capabilities/checkout', { kind: 'capability' }), path: 'capabilities/checkout.md' },
    { ...doc('README', {}), path: 'README.md' },
  ];

  it('names them as Git does, from the repository the folder is in, on either system', () => {
    expect([...conceptDocumentPaths(docs, '/work/shop/docs/map/', '/work/shop')]).toEqual(['docs/map/capabilities/checkout.md']);
    expect([...conceptDocumentPaths(docs, '/work/shop', '/work/shop')]).toEqual(['capabilities/checkout.md']);
    expect([...conceptDocumentPaths(docs, 'C:\\work\\shop\\map', 'C:\\work\\shop')]).toEqual(['map/capabilities/checkout.md']);
  });

  it('is empty for a folder beside the repository or none', () => {
    expect(conceptDocumentPaths(docs, '/work/shop-map', '/work/shop').size).toBe(0);
    expect(conceptDocumentPaths(docs, null, '/work/shop').size).toBe(0);
  });
});

describe('the domain each touched concept sits in', () => {
  const docs = [
    doc('domains/order', { kind: 'domain', display_ko: '주문' }, 'Order'),
    doc('capabilities/checkout', { kind: 'capability', domain: 'domains/order' }),
    doc('capabilities/loose', { kind: 'capability' }),
    doc('capabilities/orphan', { kind: 'capability', domain: 'domains/missing' }),
  ];
  const concepts = new Map([['capabilities/checkout', 'Checkout'], ['capabilities/loose', 'Loose'], ['capabilities/orphan', 'Orphan']]);

  it('reads the domain display name in the locale, then its title, then its slug, and skips a concept without one', () => {
    expect([...domainTitles(concepts, docs, 'ko')]).toEqual([['capabilities/checkout', '주문'], ['capabilities/orphan', 'domains/missing']]);
    expect(domainTitles(concepts, docs, 'en').get('capabilities/checkout')).toBe('Order');
  });
});
