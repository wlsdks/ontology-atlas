import { describe, expect, it } from 'vitest';

import { sampleMapGraph } from './sample-graph-file';
import type { SampleConcept } from './sample-graph-types';

const concept = (id: string, kind: SampleConcept['kind'], rest: Partial<SampleConcept> = {}): SampleConcept => ({
  id,
  name: id.toUpperCase(),
  kind,
  summary: null,
  hub: false,
  links: 1,
  members: 0,
  needs: [],
  neededBy: [],
  contains: [],
  belongsTo: [],
  related: [],
  ...rest,
});

describe('sampleMapGraph', () => {
  const graph = sampleMapGraph({
    concepts: [
      concept('a', 'domain', { hub: true, links: 2, members: 1, contains: [1] }),
      concept('b', 'capability', { summary: 'What b does.', belongsTo: [0], needs: [0] }),
    ],
    relations: [[0, 1, 'contains'], [1, 0, 'depends_on']],
  });

  it('draws a mark sized by its members and a line between the concepts each relation names', () => {
    expect(graph.nodes.map(({ id, label, isHub, size, fullDegree }) => [id, label, isHub, size, fullDegree])).toEqual([
      ['a', 'A', true, 1, 2],
      ['b', 'B', false, 0, 1],
    ]);
    expect(graph.edges.map(({ id, source, target, kind }) => [id, source, target, kind])).toEqual([
      ['a--contains-->b', 'a', 'b', 'contains'],
      ['b--depends_on-->a', 'b', 'a', 'depends'],
    ]);
  });

  it("gives the panel each neighbour's name under the role it has", () => {
    const facts = graph.conceptById.get('b')!;
    const a = { id: 'a', name: 'A', kind: 'domain' };
    expect(facts).toMatchObject({ name: 'B', summary: 'What b does.', belongsTo: [a], needs: [a], neededBy: [], contains: [], related: [] });
  });
});
