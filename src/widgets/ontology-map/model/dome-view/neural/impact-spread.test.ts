import { describe, expect, it } from 'vitest';
import { impactHopsByIndex, impactOfDependents, isOutwardHop, neuralSpreadAt, neuralSpreadHopMs } from './impact-spread';

const depends = (sourceId: string, targetId: string) => ({ sourceId, targetId });

describe("a selection's impact", () => {
  it('gives each dependent the hop of its list', () => {
    const impact = impactOfDependents('a', [['b', 'c'], ['d']]);
    expect(Object.fromEntries(impact.distance)).toEqual({ b: 1, c: 1, d: 2 });
    expect(impact).toMatchObject({ focusId: 'a', countAt: [2, 1], hops: 2 });
    expect(impactOfDependents('a', [])).toMatchObject({ hops: 0, countAt: [] });
  });
});

describe('which dependencies carry the change', () => {
  /** The dependencies the painter lights for a selection, as "source>target@hop", from its hop index. */
  const carried = (edges: ReturnType<typeof depends>[], nodes: string[], dependents: string[][]) => {
    const indexOf = new Map(nodes.map((id, i) => [id, i]));
    const hopOf = impactHopsByIndex(impactOfDependents('a', dependents), indexOf, nodes.length);
    return edges
      .filter((edge) => isOutwardHop(hopOf[indexOf.get(edge.targetId)!], hopOf[indexOf.get(edge.sourceId)!]))
      .map((edge) => `${edge.sourceId}>${edge.targetId}@${hopOf[indexOf.get(edge.sourceId)!]}`);
  };

  it('lights only dependencies whose source is one hop farther out than their target', () => {
    const edges = [depends('b', 'a'), depends('c', 'a'), depends('d', 'b'), depends('c', 'b'), depends('d', 'a'), depends('a', 'x')];
    // c→b joins two concepts at distance 1; a→x is the selection's own need, and x lies outside.
    expect(carried(edges, ['a', 'b', 'c', 'd', 'x'], [['b', 'c', 'd']])).toEqual(['b>a@1', 'c>a@1', 'd>a@1']);
  });

  it('lights the next hop out and not one that skips back a level', () => {
    const edges = [depends('b', 'a'), depends('c', 'b'), depends('d', 'c'), depends('b', 'd')];
    expect(carried(edges, ['a', 'b', 'c', 'd'], [['b'], ['c'], ['d']])).toEqual(['b>a@1', 'c>b@2', 'd>c@3']);
  });

  it('leaves the selection\'s own need and dependencies outside the impact unlit', () => {
    // a→y runs from the selection (0) to y outside (−1): the sentinel must not read as one hop short of it.
    const edges = [depends('b', 'a'), depends('a', 'y'), depends('y', 'x')];
    expect(carried(edges, ['a', 'b', 'x', 'y'], [['b']])).toEqual(['b>a@1']);
    expect(isOutwardHop(-1, 0)).toBe(false);
  });

  it('reads its arguments as target then source', () => {
    expect(isOutwardHop(0, 1)).toBe(true);
    expect(isOutwardHop(1, 0)).toBe(false);
  });
});

describe("the spread's timing", () => {
  const HOP_MS = 600;
  const WHOLE_MS = 1200;

  it('gives one hop the expressive duration', () => {
    const hopMs = neuralSpreadHopMs(1, HOP_MS, WHOLE_MS);
    expect(hopMs).toBe(HOP_MS);
    expect(neuralSpreadAt(HOP_MS / 2, 0, 1, hopMs, false)).toBe(0.5);
    expect(neuralSpreadAt(HOP_MS, 0, 1, hopMs, false)).toBe(1);
  });

  it('starts hop two as hop one arrives, each still at the expressive duration', () => {
    const hopMs = neuralSpreadHopMs(2, HOP_MS, WHOLE_MS);
    expect(hopMs).toBe(HOP_MS);
    expect(neuralSpreadAt(HOP_MS * 1.5, 0, 2, hopMs, false)).toBe(1.5);
  });

  it('shortens every hop equally so six hops take the choreography duration', () => {
    const hopMs = neuralSpreadHopMs(6, HOP_MS, WHOLE_MS);
    expect(hopMs * 6).toBe(WHOLE_MS);
    expect(neuralSpreadAt(WHOLE_MS / 2, 0, 6, hopMs, false)).toBe(3);
    expect(neuralSpreadAt(WHOLE_MS, 0, 6, hopMs, false)).toBe(6);
  });

  it('is complete at once under reduced motion', () => {
    expect(neuralSpreadAt(0, 0, 6, neuralSpreadHopMs(6, HOP_MS, WHOLE_MS), true)).toBe(6);
  });
});
