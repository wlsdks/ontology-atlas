import { describe, expect, it } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';
import { domainTitles } from './use-change-digest';

function doc(slug: string, frontmatter: Record<string, unknown>, title = slug): VaultDoc {
  return { slug, title, frontmatter } as unknown as VaultDoc;
}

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
