import { describe, expect, it } from 'vitest';

import { resolveWikilinkTargetSlug } from './wikilink-target';

describe('resolveWikilinkTargetSlug', () => {
  it.each([
    ['a bare name inside the nested ontology/ vault', 'capabilities/render', 'ontology/elements/engine', 'ontology/capabilities/render'],
    ['a name that already has the ontology/ prefix', 'ontology/project', 'ontology/domains/views', 'ontology/project'],
    ['a bare name inside wiki/', 'budget', 'wiki/quarter-plan', 'wiki/budget'],
    ['a name with a slash inside wiki/', 'capabilities/checkout', 'wiki/quarter-plan', 'capabilities/checkout'],
    ['a name in any other folder', 'budget', 'capabilities/checkout', 'budget'],
  ])('names the document %s links to', (_, target, from, expected) => {
    expect(resolveWikilinkTargetSlug(target, from)).toBe(expected);
  });
});
