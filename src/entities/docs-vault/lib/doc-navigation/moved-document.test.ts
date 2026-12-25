import { describe, expect, it } from 'vitest';

import { movedDocument } from './moved-document';

const doc = (slug: string, title: string, mtime: number, uid?: string) => ({ slug, title, mtime, frontmatter: uid ? { uid } : {} });

describe('movedDocument', () => {
  it('knows a concept by its uid, whatever its new title or time', () => {
    const moved = doc('domains/help', 'Help', 9, 'u1');
    expect(movedDocument(doc('domains/support', 'Support', 5, 'u1'), [doc('domains/pay', 'Support', 5, 'u2'), moved], [])).toBe(moved);
  });

  it('knows a page without a uid by its title and time together', () => {
    const left = doc('wiki/hours', 'Hours', 5);
    const moved = doc('wiki/opening-hours', 'Hours', 5);
    expect(movedDocument(left, [moved, doc('wiki/x', 'Hours', 6), doc('wiki/y', 'Other', 5)], [])).toBe(moved);
  });

  it('answers nothing for one that is gone, or when two fit', () => {
    const left = doc('wiki/hours', 'Hours', 5);
    expect(movedDocument(left, [doc('wiki/x', 'Hours', 6)], [])).toBeNull();
    expect(movedDocument(left, [doc('wiki/x', 'Hours', 5), doc('wiki/y', 'Hours', 5)], [])).toBeNull();
    expect(movedDocument(doc('domains/a', 'A', 5, 'u1'), [doc('domains/b', 'A', 5)], [])).toBeNull();
  });

  it('never takes a document that stood beside it for the one that left, though a copy kept its uid', () => {
    const left = doc('domains/refund', 'Refund', 5, 'u1');
    const copy = doc('domains/payment', 'Payment', 7, 'u1');
    expect(movedDocument(left, [copy], [left, copy])).toBeNull();
    const moved = doc('domains/money-back', 'Refund', 5, 'u1');
    expect(movedDocument(left, [copy, moved], [left, copy])).toBe(moved);
  });
});
