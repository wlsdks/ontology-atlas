import { describe, expect, it } from 'vitest';

import { relationReasons } from './relation-reasons';

describe('why a document is related to others', () => {
  it('reads each note under the relation the document writes, in the order of the notes', () => {
    expect(relationReasons({ frontmatter: {
      domain: 'domains/customer', dependencies: ['capabilities/order-lookup'], relates: ['domains/order'],
      relation_notes: { 'domains/order': ' Orders stay. ', 'capabilities/order-lookup': 'It waits for them.', 'domains/customer': 'It ends a membership.' },
    } })).toEqual([
      { slug: 'domains/order', word: 'related_to', reason: 'Orders stay.' },
      { slug: 'capabilities/order-lookup', word: 'depends_on', reason: 'It waits for them.' },
      { slug: 'domains/customer', word: 'belongs_to', reason: 'It ends a membership.' },
    ]);
  });

  it('says nothing for a note without its relation, an empty one, or notes that are not a map', () => {
    expect(relationReasons({ frontmatter: { dependencies: ['a'], relation_notes: { b: 'Gone.', a: ' ' } } })).toEqual([]);
    for (const relation_notes of [undefined, null, 'text', ['a']]) expect(relationReasons({ frontmatter: { dependencies: ['a'], relation_notes } })).toEqual([]);
  });
});
