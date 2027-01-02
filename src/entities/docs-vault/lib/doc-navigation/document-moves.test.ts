import { expect, it } from 'vitest';

import { documentNow, noteDocumentMove } from './document-moves';

const capability = (slug: string) => ({ slug, frontmatter: { kind: 'capability' } });

it('leads from the slug and the id of before to where the file stands after all its moves', () => {
  noteDocumentMove('shop', capability('capabilities/cart'), 'capabilities/basket');
  noteDocumentMove('shop', capability('capabilities/basket'), 'capabilities/sales/bag');
  expect(documentNow('shop', 'capability:cart')).toBe('capabilities/sales/bag');
  expect(documentNow('shop', 'capabilities/cart')).toBe('capabilities/sales/bag');
  expect(documentNow('shop', 'domain:cart'), 'another kind of the same name').toBeNull();
  expect(documentNow('another folder', 'capability:cart')).toBeNull();
});

it('knows no move of a name that the file has again', () => {
  noteDocumentMove('back', capability('capabilities/cart'), 'capabilities/basket');
  noteDocumentMove('back', capability('capabilities/basket'), 'capabilities/cart');
  expect(documentNow('back', 'capability:cart')).toBeNull();
  expect(documentNow('back', 'capability:basket')).toBe('capabilities/cart');
});
