import { describe, expect, it } from 'vitest';

import { conceptLabels, labelOf } from './concept-labels';

describe('conceptLabels', () => {
  const docs = [
    { slug: 'domains/order', title: 'Order (checkout and refunds)', frontmatter: { kind: 'domain', display_ko: '주문' } },
    { slug: 'capabilities/refund', title: 'Refund', frontmatter: { kind: 'capability', domain: 'order' } },
  ];

  it('names a concept in the reader language, then by its short title, with its kind', () => {
    const en = conceptLabels(docs, 'en');
    expect(labelOf(en, 'domains/order')).toEqual({ title: 'Order', kind: 'domain' });
    expect(labelOf(conceptLabels(docs, 'ko'), 'domains/order').title).toBe('주문');
  });

  it('falls back to the slug tail for a document the folder no longer holds', () => {
    expect(labelOf(conceptLabels(docs, 'en'), 'elements/gone')).toEqual({ title: 'gone', kind: null });
  });
});
