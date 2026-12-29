import { describe, expect, it } from 'vitest';
import { changedName, leadConcept, marksOfTurn } from './change-names';

const KINDS: Record<string, string> = { 'capabilities/check': 'capability', 'elements/store': 'element', 'elements/engine': 'element' };
const conceptOf = (slug: string) => (KINDS[slug] ? { slug, name: `Name of ${slug}`, kind: KINDS[slug] } : null);

describe('the name a turn goes by', () => {
  it('is the concept it changed most, an ability before the code roles it ties with', () => {
    expect(leadConcept([{ slug: 'elements/store', count: 3 }, { slug: 'capabilities/check', count: 3 }], conceptOf)).toBe('capabilities/check');
    expect(leadConcept([{ slug: 'elements/store', count: 4 }, { slug: 'capabilities/check', count: 3 }], conceptOf)).toBe('elements/store');
    expect(leadConcept([], conceptOf)).toBeNull();
  });

  it('keeps the end of the document name for a concept that is gone', () => {
    expect(changedName(conceptOf, 'capabilities/check')).toBe('Name of capabilities/check');
    expect(changedName(conceptOf, 'capabilities/gone')).toBe('gone');
  });
});

describe('the light a turn lays on the map', () => {
  it('marks what the map holds, frames every one and numbers no rank', () => {
    const concepts = Array.from({ length: 7 }, (_, index) => ({ slug: `c${index}`, count: 7 - index }));
    const marks = marksOfTurn(concepts, (slug) => (slug === 'c0' ? undefined : `id:${slug}`));
    expect(marks?.map(({ conceptId, rank }) => [conceptId, rank])).toEqual([['id:c1', 1], ['id:c2', 2], ['id:c3', 3], ['id:c4', 4], ['id:c5', 5], ['id:c6', 5]]);
    expect(marks?.every(({ level }) => level)).toBe(true);
  });

  it('is none when the map holds none of them, so nothing dims', () => {
    expect(marksOfTurn([{ slug: 'gone', count: 1 }], () => undefined)).toBeNull();
  });
});
