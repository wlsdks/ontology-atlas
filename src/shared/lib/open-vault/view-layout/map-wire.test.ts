import { describe, expect, it } from 'vitest';

import { decodeFlatLayoutReply, writeFlatSettings, type FlatLayoutSettings } from '../flat-layout-wire';
import type { MapConcept, MapGraph } from './map-graph';
import { conceptPlaces, FLAT_VIEW, MODEL_VIEW, numberRequest, sameBytes, writeMapRequest } from './map-wire';

const concept = (id: string, kind: MapConcept['kind'] = 'capability'): MapConcept => ({ id, label: id, kind });
const relation = (source: string, target: string, relationType: string) => ({ source, target, relationType });

const tokens: FlatLayoutSettings['tokens'] = {
  capSpacing: 36, domainClearance: 58, clusterGap: 56, hubClearance: 110, aspect: 1.6, elementPitch: 13, elementHole: 22,
  orphanPitch: 22, flowWeight: 0.6, anchorWeight: 0.12, anchorReach: 3, domainIterations: 400, capabilityIterations: 240,
  relaxRounds: 60, titleDropPx: 46, titleHalfPx: 84, projectChannelPx: 96, projectBlockAirPx: 56, projectHeldPx: 64,
};
const graph: MapGraph = { nodes: [concept('domain:a', 'domain'), concept('domain:b', 'domain')], edges: [] };
const places = conceptPlaces(graph.nodes);
const pinned = (positions: readonly string[]) =>
  writeFlatSettings(places, { tokens, frame: null, pins: { positions: new Map(positions.map((id) => [id, { x: id.length, y: 1 }])), seeds: new Map(), compactTitles: false, names: [] } });

describe('a map request', () => {
  it('writes equal pins filled in another order as equal bytes', () => {
    expect(pinned(['domain:b', 'domain:a'])).toEqual(pinned(['domain:a', 'domain:b']));
  });

  it('differs from the same request under another number in bytes 1 to 4 alone', () => {
    const bytes = writeMapRequest(FLAT_VIEW, graph, null, null, pinned([]));
    const numbered = bytes.slice();
    numberRequest(numbered, 0x0303_0303);
    expect([...bytes.keys()].filter((at) => bytes[at] !== numbered[at])).toEqual([1, 2, 3, 4]);
  });

  it('names an id the part repeats once, after the concepts', () => {
    const part = writeFlatSettings(places, {
      tokens, frame: null, pins: { positions: new Map([['domain:gone', { x: 0, y: 0 }]]), seeds: new Map([['domain:gone', { x: 1, y: 1 }]]), compactTitles: false, names: [] },
    });
    expect(part.beside).toEqual(['domain:gone']);
  });

  it('refuses an id holding a lone surrogate instead of writing it as a replacement character', () => {
    expect(() => writeMapRequest(MODEL_VIEW, { nodes: [concept('domain:\ud800')], edges: [] }, null, null, null)).toThrow('lone surrogate');
  });

  it('keeps every byte of a graph longer than its first buffer, whatever write crosses the end', () => {
    for (let length = 1; length < 12; length += 1) {
      const nodes = Array.from({ length: 400 }, (_, at) => concept(`${at}`.padStart(length, 'x')));
      const bytes = writeMapRequest(MODEL_VIEW, { nodes, edges: [] }, null, null, null);
      const last = nodes.at(-1)!.id;
      // The last concept's id and name, its kind, no relation and no scope.
      const tail = bytes.slice(-(2 * (4 + last.length) + 1 + 4 + 1));
      expect(new TextDecoder().decode(tail.slice(4, 4 + last.length)), `${length}`).toBe(last);
    }
  });

  it('says a folder still read the way the held one is read: each containment from its parent, no relation the map leaves out', () => {
    const nodes = [concept('domain:a', 'domain'), concept('capability:c')];
    const stated = (edges: MapGraph['edges']) => writeMapRequest(MODEL_VIEW, { nodes, edges }, null, null, null);
    expect(stated([relation('capability:c', 'domain:a', 'belongs_to')])).toEqual(stated([relation('domain:a', 'capability:c', 'contains')]));
    expect(stated([relation('capability:c', 'capability:gone', 'depends_on')])).toEqual(stated([]));
  });
});

describe('a map reply', () => {
  it('is read from inside a larger buffer', () => {
    const reply = Uint8Array.from([
      FLAT_VIEW, 2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0,
      ...new Uint8Array(new Float64Array([0, 0, 0, 0]).buffer),
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const padded = new Uint8Array(reply.length + 8);
    padded.set(reply, 5);
    expect(decodeFlatLayoutReply(padded.subarray(5, 5 + reply.length), [])).toMatchObject({ requestNumber: 2, outcome: 'seeded', fittedAt: null, orphanIds: [] });
  });
});

it('compares bytes by length, then by value', () => {
  expect(sameBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 2))).toBe(true);
  expect(sameBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 3))).toBe(false);
  expect(sameBytes(Uint8Array.of(1), Uint8Array.of(1, 0))).toBe(false);
});
