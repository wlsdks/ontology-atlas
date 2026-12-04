import { describe, expect, it } from 'vitest';

import { forgetRemovedEmphasis, litSet, stepEmphasis } from './map-focus';
import type { OrganizationMapDocument } from './organization-map-input';

const doc = (slug: string): OrganizationMapDocument => ({ slug, type: 'role', title: slug, x: 0, y: 0, home: null, notKnown: [], pastDue: false, degree: 1 });

describe('focus on the organization map', () => {
  const neighbours = new Map([['a', new Set(['b'])], ['b', new Set(['a'])]]);

  it('recedes nothing when the selected document is no longer in the input', () => {
    const documents = [doc('b'), doc('c')];
    const drawn = new Map(documents.map((document) => [document.slug, document]));
    const lit = litSet('a', neighbours, drawn);
    expect(lit).toBeNull();
    const emphasis = new Map<string, number>();
    stepEmphasis(emphasis, documents, lit, 0.16, 1 / 60, true);
    expect([...emphasis.values()]).toEqual([1, 1]);
  });

  it('keeps the selected document and its neighbours lit while it is drawn', () => {
    const documents = [doc('a'), doc('b'), doc('c')];
    const drawn = new Map(documents.map((document) => [document.slug, document]));
    const emphasis = new Map<string, number>();
    stepEmphasis(emphasis, documents, litSet('a', neighbours, drawn), 0.16, 1 / 60, true);
    expect(Object.fromEntries(emphasis)).toEqual({ a: 1, b: 1, c: 0.16 });
  });

  it('forgets the emphasis of documents the input no longer holds', () => {
    const emphasis = new Map([['a', 1], ['gone', 0.16]]);
    forgetRemovedEmphasis(emphasis, new Map([['a', {}]]));
    expect([...emphasis.keys()]).toEqual(['a']);
  });
});
