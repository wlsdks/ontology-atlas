import { describe, expect, it } from 'vitest';

import {
  decodeFlatLayoutReply,
  encodeFlatLayoutRequest,
  flatLayoutRequestKey,
  type FlatLayoutRequest,
} from './flat-layout-wire';

const tokens: FlatLayoutRequest['tokens'] = {
  capSpacing: 36, domainClearance: 58, clusterGap: 56, hubClearance: 110, aspect: 1.6, elementPitch: 13, elementHole: 22,
  orphanPitch: 22, flowWeight: 0.6, anchorWeight: 0.12, anchorReach: 3, domainIterations: 400, capabilityIterations: 240,
  relaxRounds: 60, titleDropPx: 46, titleHalfPx: 84,
};

function request(pinOrder: readonly string[]): FlatLayoutRequest {
  return {
    requestNumber: 2,
    tokens,
    frame: null,
    model: {
      projectId: 'project:p',
      domains: [{ id: 'domain:a', capabilityIds: [], directElementIds: [] }, { id: 'domain:b', capabilityIds: [], directElementIds: [] }],
      capabilities: [],
      flows: [],
      capabilityDependencies: [],
      orphanIds: [],
    },
    order: ['domain:a', 'domain:b'],
    pins: {
      positions: new Map(pinOrder.map((id, k) => [id, { x: k, y: -k }])),
      seeds: new Map(),
      compactTitles: false,
    },
  };
}

describe('encodeFlatLayoutRequest', () => {
  it('writes equal pins filled in another order as equal bytes', () => {
    const forward = encodeFlatLayoutRequest(request(['domain:a', 'domain:b']));
    const backward = encodeFlatLayoutRequest({
      ...request([]),
      pins: { ...request([]).pins!, positions: new Map([['domain:b', { x: 1, y: -1 }], ['domain:a', { x: 0, y: -0 }]]) },
    });
    expect(backward.bytes).toEqual(forward.bytes);
  });

  it('writes two requests that differ only in number with different bytes 1 to 4 and one key', () => {
    const first = encodeFlatLayoutRequest(request(['domain:a'])).bytes;
    const second = encodeFlatLayoutRequest({ ...request(['domain:a']), requestNumber: 0x0303_0303 }).bytes;
    const differing = Array.from(first.keys()).filter((k) => first[k] !== second[k]);
    expect(differing).toEqual([1, 2, 3, 4]);
    expect(flatLayoutRequestKey(second)).toEqual(flatLayoutRequestKey(first));
    const moved = encodeFlatLayoutRequest({ ...request(['domain:a']), tokens: { ...tokens, capSpacing: 37 } }).bytes;
    expect(flatLayoutRequestKey(moved)).not.toEqual(flatLayoutRequestKey(first));
  });

  it('refuses an id holding a lone surrogate instead of writing it as a replacement character', () => {
    const broken = { ...request([]), order: ['domain:a', 'domain:\ud800'] };
    expect(() => encodeFlatLayoutRequest(broken)).toThrow('an id holds a lone surrogate');
  });

  it('names an id used twice once in the string table', () => {
    expect(encodeFlatLayoutRequest(request(['domain:a'])).ids).toEqual(['project:p', 'domain:a', 'domain:b']);
  });
});

describe('decodeFlatLayoutReply', () => {
  it('reads a reply that sits inside a larger buffer', () => {
    const reply = Uint8Array.from([
      1, 2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0,
      ...new Uint8Array(new Float64Array([0, 0, 0, 0]).buffer),
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const padded = new Uint8Array(reply.length + 8);
    padded.set(reply, 5);
    const decoded = decodeFlatLayoutReply(padded.subarray(5, 5 + reply.length), []);
    expect(decoded).toMatchObject({ requestNumber: 2, outcome: 'seeded', fittedAt: null, orphanIds: [] });
  });
});
