import { describe, expect, it } from 'vitest';

import { forgetRemovedEmphasis, litSet, stepEmphasis, stepLineLit } from './map-focus';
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

  it("lights the lines of the hovered, the keyboard's and the selected document, and no other", () => {
    const documents = [doc('hovered'), doc('keyboard'), doc('selected'), doc('other')];
    const lineLit = new Map<string, number>();
    stepLineLit(lineLit, documents, 'hovered', 'keyboard', 'selected', 1 / 60, true);
    expect(Object.fromEntries(lineLit)).toEqual({ hovered: 1, keyboard: 1, selected: 1 });
    stepLineLit(lineLit, documents, null, null, null, 1 / 60, true);
    expect(Object.fromEntries(lineLit)).toEqual({ hovered: 0, keyboard: 0, selected: 0 });
  });

  it('eases a line toward lit over frames, from the value last drawn, and says so until it arrives', () => {
    const lineLit = new Map<string, number>();
    const seen: number[] = [];
    let easing = true;
    for (let frame = 0; frame < 60 && easing; frame += 1) {
      easing = stepLineLit(lineLit, [doc('a')], 'a', null, null, 1 / 60, false);
      seen.push(lineLit.get('a')!);
    }
    expect(seen[0]).toBeGreaterThan(0);
    expect(seen[0]).toBeLessThan(0.5);
    expect(seen.every((value, index) => index === 0 || value >= seen[index - 1])).toBe(true);
    expect(seen.at(-1)).toBe(1);
    expect(easing).toBe(false);
  });
});
