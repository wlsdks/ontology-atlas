import { describe, expect, it } from 'vitest';

import { deriveOntologyFromVault, type VaultManifest } from '@/entities/docs-vault';

import { conceptDomains } from './concept-domains';

const doc = (slug: string, frontmatter: Record<string, unknown>) => ({
  slug,
  title: slug.split('/').at(-1)!,
  frontmatter,
  body: '',
});
const domainsOf = (docs: ReturnType<typeof doc>[]) =>
  conceptDomains(deriveOntologyFromVault({ docs } as unknown as VaultManifest));
const slugsByDomain = (docs: ReturnType<typeof doc>[]) =>
  Object.fromEntries([...domainsOf(docs).domainOf].map(([slug, domain]) => [slug, domain.slug]));

describe('conceptDomains', () => {
  it('resolves references as the map does: bare names, folder refs and a title-case domain', () => {
    expect(slugsByDomain([
      doc('domains/billing', { kind: 'domain', capabilities: ['refunds'] }),
      doc('domains/shop', { kind: 'domain', capabilities: ['capabilities/cart'] }),
      doc('capabilities/refunds', { kind: 'capability' }),
      doc('capabilities/cart', { kind: 'capability' }),
      doc('capabilities/invoice', { kind: 'capability', domain: 'Billing' }),
      doc('elements/receipt', { kind: 'element', domain: 'domains/billing' }),
    ])).toEqual({
      'domains/billing': 'domains/billing',
      'domains/shop': 'domains/shop',
      'capabilities/refunds': 'domains/billing',
      'capabilities/cart': 'domains/shop',
      'capabilities/invoice': 'domains/billing',
      'elements/receipt': 'domains/billing',
    });
  });

  it('puts an element under its capability domain, and a concept three levels down under the same', () => {
    expect(slugsByDomain([
      doc('domains/billing', { kind: 'domain', capabilities: ['refunds'] }),
      doc('capabilities/refunds', { kind: 'capability', elements: ['refund-form'] }),
      doc('elements/refund-form', { kind: 'element', contains: ['elements/amount-field'] }),
      doc('elements/amount-field', { kind: 'element' }),
    ])).toMatchObject({
      'elements/refund-form': 'domains/billing',
      'elements/amount-field': 'domains/billing',
    });
  });

  it('gives a capability two domains list to the one whose id sorts first, as the map draws it', () => {
    expect(slugsByDomain([
      doc('domains/shop', { kind: 'domain', capabilities: ['refunds'] }),
      doc('domains/billing', { kind: 'domain', capabilities: ['refunds'] }),
      doc('capabilities/refunds', { kind: 'capability' }),
    ])['capabilities/refunds']).toBe('domains/billing');
  });

  it('orders the domains by id and keeps a domain only named, with no document of its own', () => {
    const { order, domainOf } = domainsOf([
      doc('domains/shop', { kind: 'domain' }),
      doc('capabilities/ledger', { kind: 'capability', domain: 'Accounting' }),
    ]);
    expect(order.map((domain) => [domain.id, domain.slug])).toEqual([
      ['domain:accounting', null],
      ['domain:shop', 'domains/shop'],
    ]);
    expect(domainOf.get('capabilities/ledger')?.title).toBe('Accounting');
  });

  it('ends a containment cycle with no domain', () => {
    expect(slugsByDomain([
      doc('elements/a', { kind: 'element', contains: ['elements/b'] }),
      doc('elements/b', { kind: 'element', contains: ['elements/a'] }),
    ])).toEqual({});
  });
});
