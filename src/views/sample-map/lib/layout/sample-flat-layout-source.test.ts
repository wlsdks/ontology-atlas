import { describe, expect, it, vi } from 'vitest';

import type { FlatLayoutRequest } from '@/shared/lib/open-vault/flat-layout-wire';

import {
  createSampleFlatLayoutSource,
  loadSampleLayoutFile,
  nearestSampleLayoutFrame,
  SAMPLE_LAYOUT_FORMAT,
  sampleLayoutLocale,
  sampleLayoutModelDigest,
  type SampleLayoutFile,
} from './sample-flat-layout-source';
import { SAMPLE_LAYOUT_FRAMES, type SampleLayoutFrame } from './sample-layout-frames';

const FRAMES: SampleLayoutFrame[] = [
  { name: 'wide', canvasPx: { width: 1500, height: 600 }, areaPx: { width: 1350, height: 500 } },
  { name: 'wide-small', canvasPx: { width: 750, height: 300 }, areaPx: { width: 675, height: 250 } },
  { name: 'tall', canvasPx: { width: 390, height: 490 }, areaPx: { width: 290, height: 350 } },
];

function requestFor(areaPx: { width: number; height: number } | null, number = 7): FlatLayoutRequest {
  return {
    requestNumber: number,
    tokens: {
      capSpacing: 36, domainClearance: 58, clusterGap: 56, hubClearance: 110, aspect: 1.6, elementPitch: 13, elementHole: 22,
      orphanPitch: 22, flowWeight: 0.6, anchorWeight: 0.12, anchorReach: 3, domainIterations: 400, capabilityIterations: 240,
      relaxRounds: 60, titleDropPx: 46, titleHalfPx: 84,
    },
    frame: areaPx && { areaPx, titles: new Map(), capDiscPx: 14, hubPx: 51 },
    model: {
      projectId: 'project:shop',
      domains: [{ id: 'domain:orders', capabilityIds: ['capability:cart'], directElementIds: ['element:receipt'] }],
      capabilities: [{ id: 'capability:cart', elementIds: ['element:line'] }],
      flows: [],
      capabilityDependencies: [],
      orphanIds: ['capability:loose'],
    },
    order: ['domain:orders'],
    pins: null,
  };
}

function answer(x: number): SampleLayoutFile['frames'][string] {
  return {
    compactTitles: false,
    fittedAt: { worldPerPx: 2, memberWorldPerPx: 2, areaWidthPx: 1350, areaHeightPx: 500 },
    extent: { minX: -10, minY: -10, maxX: 10, maxY: 10 },
    positions: [
      ['project:shop', 0, 0],
      ['domain:orders', x, 5],
      ['capability:cart', x + 1, 6],
      ['element:line', x + 2, 7],
      ['element:receipt', x + 3, 8],
      ['capability:loose', -x, -5],
    ],
    clusters: [
      {
        domainId: 'domain:orders',
        footprint: 4,
        items: [
          { id: 'capability:cart', x: x + 1, y: 6, elementIds: ['element:line'] },
          { id: null, x: x + 3, y: 8, elementIds: ['element:receipt'] },
        ],
      },
    ],
    orphanIds: ['capability:loose'],
  };
}

function fileFor(request: FlatLayoutRequest, frames: Record<string, SampleLayoutFile['frames'][string]>): SampleLayoutFile {
  return { format: SAMPLE_LAYOUT_FORMAT, inputs: 'inputs', model: sampleLayoutModelDigest(request), frames };
}

describe('nearestSampleLayoutFrame', () => {
  it('takes the frame of the same area, and the first frame when the map has no area yet', () => {
    expect(nearestSampleLayoutFrame(FRAMES, { width: 290, height: 350 }).name).toBe('tall');
    expect(nearestSampleLayoutFrame(FRAMES, null).name).toBe('wide');
  });

  it('weighs a difference in height twice one in width', () => {
    expect(nearestSampleLayoutFrame(FRAMES, { width: 700, height: 450 }).name).toBe('wide');
    expect(nearestSampleLayoutFrame(FRAMES, { width: 680, height: 260 }).name).toBe('wide-small');
  });

  it('keeps a portrait map on the portrait frame when a landscape frame is as tall', () => {
    expect(nearestSampleLayoutFrame(FRAMES, { width: 300, height: 420 }).name).toBe('tall');
  });

  it('gives every measured window of every locale its own frame', () => {
    for (const frames of Object.values(SAMPLE_LAYOUT_FRAMES)) {
      for (const frame of frames) expect(nearestSampleLayoutFrame(frames, frame.areaPx)).toBe(frame);
    }
  });
});

describe('createSampleFlatLayoutSource', () => {
  it("answers with the settled positions of the page's frame nearest the map's area, under the request's own number", async () => {
    const request = requestFor({ width: 288.8, height: 346.75 });
    const refused = vi.fn();
    const frames = Object.fromEntries(SAMPLE_LAYOUT_FRAMES.en.map((frame, index) => [frame.name, answer(index)]));

    const reply = await createSampleFlatLayoutSource(fileFor(request, frames), 'en', refused)(request);

    // 390x844 is the fifth English frame, written with x = 4.
    expect(reply.requestNumber).toBe(7);
    expect(reply.outcome).toBe('settled');
    expect(reply.positions.get('domain:orders')).toEqual({ x: 4, y: 5 });
    expect(reply.clusters[0]!.items.map((item) => item.id)).toEqual(['capability:cart', null]);
    expect(refused).not.toHaveBeenCalled();
  });

  it('never draws a file written for another model, order or tokens: it tells the page and rejects', async () => {
    const written = requestFor({ width: 288.8, height: 346.75 });
    const frames = Object.fromEntries(SAMPLE_LAYOUT_FRAMES.ko.map((frame) => [frame.name, answer(1)]));
    const cases: FlatLayoutRequest[] = [
      { ...written, order: ['domain:other'] },
      { ...written, tokens: { ...written.tokens, clusterGap: 57 } },
      { ...written, model: { ...written.model, orphanIds: [] } },
    ];
    for (const request of cases) {
      const refused = vi.fn();
      await expect(createSampleFlatLayoutSource(fileFor(written, frames), 'ko', refused)(request)).rejects.toMatchObject({ code: 'layout-malformed' });
      expect(refused).toHaveBeenCalledTimes(1);
    }
  });

  it('refuses a file that leaves a drawn concept without a place, or is in another format', async () => {
    const request = requestFor({ width: 288.8, height: 346.75 });
    const frames = Object.fromEntries(SAMPLE_LAYOUT_FRAMES.en.map((frame) => [frame.name, answer(1)]));
    const missingElement = structuredClone(frames);
    missingElement['390x844']!.clusters[0]!.items[0]!.elementIds = [];
    const missingOrphan = structuredClone(frames);
    missingOrphan['390x844']!.positions = missingOrphan['390x844']!.positions.filter(([id]) => id !== 'capability:loose');
    const files: SampleLayoutFile[] = [
      fileFor(request, missingElement),
      fileFor(request, missingOrphan),
      { ...fileFor(request, frames), format: SAMPLE_LAYOUT_FORMAT + 1 },
      fileFor(request, {}),
    ];
    for (const file of files) {
      const refused = vi.fn();
      await expect(createSampleFlatLayoutSource(file, 'en', refused)(request)).rejects.toMatchObject({ code: 'layout-malformed' });
      expect(refused).toHaveBeenCalledTimes(1);
    }
  });

  it('names a picture apart from its number, frame and pins', () => {
    const request = requestFor({ width: 288.8, height: 346.75 });
    const digest = sampleLayoutModelDigest(request);
    expect(digest).toMatch(/^[0-9a-f]{16}$/);
    expect(sampleLayoutModelDigest({ ...requestFor(null, 99), pins: { positions: new Map(), seeds: new Map(), compactTitles: true } })).toBe(digest);
  });
});

describe('loadSampleLayoutFile', () => {
  it("loads the reader's own file, and the English one for a locale without a file", async () => {
    expect(sampleLayoutLocale('ko')).toBe('ko');
    expect(sampleLayoutLocale('fr')).toBe('en');
    const english = await loadSampleLayoutFile('fr');
    expect(english.format).toBe(SAMPLE_LAYOUT_FORMAT);
    expect(Object.keys(english.frames)).toEqual(SAMPLE_LAYOUT_FRAMES.en.map((frame) => frame.name));
  });
});
