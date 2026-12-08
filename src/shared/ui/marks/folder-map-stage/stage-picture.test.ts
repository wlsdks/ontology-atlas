import { describe, expect, it } from 'vitest';

import { readVaultMapSummary, summarizeVaultMap, type MapSummaryDoc } from '@/shared/lib/vault-folder/map-summary/map-summary';

import { composeStagePicture, lightTour, stageLabelBox, stageRadius, STAGE_LIGHT_HOPS, STAGE_MIN_RADIUS_PX } from './stage-picture';

function shop(domains: number, capabilities: number, elements: number): MapSummaryDoc[] {
  const docs: MapSummaryDoc[] = [{ slug: 'shop', title: 'Shop', frontmatter: { kind: 'project' } }];
  for (let d = 0; d < domains; d += 1) {
    const caps = Array.from({ length: capabilities }, (_, c) => `capabilities/d${d}-c${c}`);
    docs.push({ slug: `domains/d${d}`, title: `Domain ${d}`, frontmatter: { kind: 'domain', capabilities: caps } });
    for (const cap of caps) {
      const held = Array.from({ length: elements }, (_, e) => `elements/${cap.slice(13)}-e${e}`);
      docs.push({ slug: cap, frontmatter: { kind: 'capability', elements: held } });
      for (const element of held) docs.push({ slug: element, frontmatter: { kind: 'element' } });
    }
  }
  return docs;
}

const picture = (docs: MapSummaryDoc[]) => readVaultMapSummary(summarizeVaultMap(docs))!;

describe('stageRadius', () => {
  it('keeps a small folder small and lets a large one fill the stage', () => {
    expect(stageRadius(3, 700)).toBe(STAGE_MIN_RADIUS_PX);
    expect(stageRadius(50, 700)).toBeLessThan(stageRadius(150, 700));
    expect(stageRadius(200, 700)).toBe(700 / 2 - 36);
  });
});

describe('composeStagePicture', () => {
  it('puts the hub at the centre and the outer ring on the stage radius', () => {
    const stage = composeStagePicture(picture(shop(4, 3, 2)), 900, 700);
    expect(stage.hub).toBe(0);
    expect(stage.nodes[0]).toMatchObject({ x: 0, y: 0, depth: 0 });
    const reach = Math.max(...stage.nodes.map((node) => Math.hypot(node.x, node.y)));
    expect(reach).toBeCloseTo(stage.radiusPx, 0);
  });

  it('cuts every relation from outline to outline, never through a silhouette', () => {
    const stage = composeStagePicture(picture(shop(3, 2, 2)), 900, 700);
    for (const edge of stage.edges) expect(edge.length).toBeGreaterThan(0);
    const hubEdges = stage.edges.filter((edge) => edge.tier === 'main');
    expect(hubEdges).toHaveLength(3);
    for (const edge of hubEdges) expect(Math.hypot(edge.x, edge.y)).toBeGreaterThan(stage.nodes[0].halfHeight * Math.cos(Math.PI / 6));
  });

  it('numbers the rings along the containment tree', () => {
    const stage = composeStagePicture(picture(shop(2, 2, 1)), 900, 700);
    const depthByKind = new Map(stage.nodes.map((node) => [node.kind, node.depth]));
    expect(Object.fromEntries(depthByKind)).toEqual({ project: 0, domain: 1, capability: 2, element: 3 });
  });

  it('walks the light along drawn relations: in through the hub and out the deepest branch', () => {
    const stage = composeStagePicture(picture(shop(3, 2, 2)), 900, 700);
    expect(stage.hops).toHaveLength(STAGE_LIGHT_HOPS);
    expect(stage.hops[0].to).toBe(0);
    expect(stage.nodes[stage.hops.at(-1)!.to].kind).toBe('element');
  });
});

describe('lightTour', () => {
  it('runs down one branch when the folder has no project, and is empty for one concept', () => {
    expect(lightTour(null, [[1], [2], []], [0])).toEqual([0, 1, 2]);
    expect(lightTour(0, [[]], [])).toEqual([]);
  });

  it('ends its walk on a damaged tree whose children loop back', () => {
    expect(lightTour(null, [[1], [2], [1]], [0]).length).toBeLessThanOrEqual(STAGE_LIGHT_HOPS + 1);
    expect(lightTour(0, [[1], [2], [1]], [1]).length).toBeLessThanOrEqual(STAGE_LIGHT_HOPS + 1);
  });
});

describe('first-ring names', () => {
  it('keeps no two names overlapping on a crowded first ring at the door size', () => {
    const docs: MapSummaryDoc[] = [{ slug: 'shop', frontmatter: { kind: 'project' } }];
    for (let d = 0; d < 12; d += 1) {
      docs.push({ slug: `domains/d${d}`, title: `Customer onboarding area ${d}`, frontmatter: { kind: 'domain', capabilities: [`capabilities/d${d}-a`, `capabilities/d${d}-b`] } });
      for (const end of ['a', 'b']) {
        docs.push({ slug: `capabilities/d${d}-${end}`, frontmatter: { kind: 'capability', elements: Array.from({ length: 3 }, (_, e) => `elements/d${d}-${end}-${e}`) } });
        for (let e = 0; e < 3; e += 1) docs.push({ slug: `elements/d${d}-${end}-${e}`, frontmatter: { kind: 'element' } });
      }
    }
    // The stage's box at a 1440 by 832 window.
    const stage = composeStagePicture(picture(docs), 856, 656);
    const named = stage.nodes.filter((node) => node.label !== null);
    expect(named.length).toBeGreaterThan(0);
    const boxes = named.map(stageLabelBox);
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const apart = boxes[i].right <= boxes[j].left || boxes[j].right <= boxes[i].left || boxes[i].bottom <= boxes[j].top || boxes[j].bottom <= boxes[i].top;
        expect(apart, `${named[i].label} and ${named[j].label}`).toBe(true);
      }
    }
  });
});
