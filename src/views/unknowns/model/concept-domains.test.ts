import { describe, expect, it } from 'vitest';

import { conceptDomains } from './concept-domains';

const doc = (slug: string, frontmatter: Record<string, unknown>) => ({ slug, frontmatter });

describe('conceptDomains', () => {
  it('orders the domains as the documents list them and reads containment from either side', () => {
    const { order, domainOf } = conceptDomains([
      doc('domains/shop', { kind: 'domain', capabilities: ['capabilities/listed'] }),
      doc('domains/billing', { kind: 'domain', elements: ['elements/direct'] }),
      doc('capabilities/own', { kind: 'capability', domain: 'billing', elements: ['elements/under-own'] }),
      doc('capabilities/listed', { kind: 'capability', elements: ['elements/under-listed'] }),
      doc('elements/under-own', { kind: 'element' }),
      doc('elements/under-listed', { kind: 'element' }),
      doc('elements/direct', { kind: 'element' }),
    ]);
    expect(order).toEqual(['domains/shop', 'domains/billing']);
    expect(Object.fromEntries(domainOf)).toEqual({
      'domains/shop': 'domains/shop',
      'domains/billing': 'domains/billing',
      // `domain: billing` names the domain by its last segment.
      'capabilities/own': 'domains/billing',
      'capabilities/listed': 'domains/shop',
      // An element takes its capability's domain, whichever side declared it.
      'elements/under-own': 'domains/billing',
      'elements/under-listed': 'domains/shop',
      'elements/direct': 'domains/billing',
    });
  });

  it("lets a concept's own domain win over a list, and leaves a concept no domain holds out", () => {
    const { domainOf } = conceptDomains([
      doc('domains/a', { kind: 'domain', capabilities: ['capabilities/both'] }),
      doc('domains/b', { kind: 'domain' }),
      doc('capabilities/both', { kind: 'capability', domain: 'domains/b' }),
      doc('capabilities/unknown-domain', { kind: 'capability', domain: 'domains/gone' }),
      doc('capabilities/loose', { kind: 'capability' }),
    ]);
    expect(domainOf.get('capabilities/both')).toBe('domains/b');
    expect(domainOf.has('capabilities/unknown-domain')).toBe(false);
    expect(domainOf.has('capabilities/loose')).toBe(false);
  });
});
