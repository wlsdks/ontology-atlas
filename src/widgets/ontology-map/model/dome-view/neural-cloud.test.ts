import { beforeEach, describe, expect, it, vi } from 'vitest';

import { askLayoutProgramSync } from '@/scripts/design/look/layout-program.mjs';
import { conceptPlaces } from '@/shared/lib/open-vault/view-layout/map-wire';
import { layOutNeuralCloud } from '@/tests/helpers/neural-cloud';

import { DOME_PITCH_DEFAULT, DOME_YAW_DEFAULT } from './camera/orbit';
import { DOME_FIT_RADIUS, domeEgoWorldBounds } from './camera/projection';
import { layOutDome, type DomeInputNode } from './dome-model.fixture';
import { flatAnchorOf } from './flat-anchor';
import type { CloudWorld } from './neural-cloud';

const requestOpenVaultLayout = vi.hoisted(() => vi.fn<(body: Uint8Array) => Promise<Uint8Array>>());
vi.mock('@/shared/lib/open-vault/tauri-open-vault', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/open-vault/tauri-open-vault')>()),
  requestOpenVaultLayout,
}));

/** Byte 5 of a request: whether it carries the graph itself or names the folder Rust holds. */
const CARRIED = 1;
const carried = (body: Uint8Array) => body[5] === CARRIED;

const concept = (id: string, kind: 'project' | 'domain' | 'capability', parentId: string | null) => ({ id, label: id, kind, parentId });
const relation = (sourceId: string, targetId: string, relationType = 'contains') => ({ sourceId, targetId, relationType });

function world(...added: ReturnType<typeof relation>[]): CloudWorld {
  return {
    nodes: [concept('p', 'project', null), concept('d1', 'domain', 'p'), concept('d2', 'domain', 'p'), concept('a', 'capability', 'd1'), concept('b', 'capability', 'd2')],
    edges: [relation('p', 'd1'), relation('p', 'd2'), relation('d1', 'a'), relation('d2', 'b'), ...added],
  };
}
const graphOf = ({ nodes, edges }: CloudWorld) => ({
  nodes,
  edges: edges.map(({ sourceId, targetId, relationType }) => ({ source: sourceId, target: targetId, relationType })),
});

// A fresh page each case: the kept reply lives as long as the modules.
let page: typeof import('./neural-cloud');
let holdMapGraph: typeof import('@/shared/lib/open-vault/view-layout/map-graph').holdMapGraph;
beforeEach(async () => {
  vi.resetModules();
  requestOpenVaultLayout.mockReset();
  requestOpenVaultLayout.mockImplementation((body) => Promise.resolve(askLayoutProgramSync(body)));
  page = await import('./neural-cloud');
  ({ holdMapGraph } = await import('@/shared/lib/open-vault/view-layout/map-graph'));
});

/** `asked` drawn of the folder Rust holds, its model answered under `picture`. */
function held(asked: CloudWorld, picture = {}): CloudWorld {
  const graph = graphOf(asked);
  holdMapGraph(graph.nodes, { openId: 1, revision: 1, language: 'en' });
  return { ...asked, dial: { model: { about: { graph, places: conceptPlaces(graph.nodes), picture } } } };
}

describe("Neural's cloud, asked of Rust", () => {
  it('reads each concept, its cluster and its dependencies by name', async () => {
    const asked = world(relation('a', 'b', 'depends_on'));
    const { coords, graph } = await page.askNeuralCloud(asked, () => true);
    expect([...coords.keys()]).toEqual(['p', 'd1', 'd2', 'a', 'b']);
    expect(Object.fromEntries(graph.clusterOf)).toEqual({ d1: 'd1', d2: 'd2', a: 'd1', b: 'd2' });
    expect(Object.fromEntries(graph.dependencyCount)).toEqual({ a: 1, b: 1 });
    expect(graph.domainIds).toEqual(['d1', 'd2']);
  });

  it('asks nothing again for a later world with the same concepts and relations', async () => {
    const first = await page.askNeuralCloud(world(), () => true);
    const again = await page.askNeuralCloud(world(), () => true);
    expect(requestOpenVaultLayout).toHaveBeenCalledTimes(1);
    expect(again).toEqual(first);
    expect(again.coords.get('a'), 'a drag writes into the cloud it is drawn from').not.toBe(first.coords.get('a'));
  });

  it('asks again for a second parent, though the map model says the same of it', async () => {
    const picture = {};
    requestOpenVaultLayout.mockRejectedValue('cancelled');
    await expect(page.askNeuralCloud(held(world(), picture), () => true)).rejects.toBe('cancelled');
    await expect(page.askNeuralCloud(held(world(relation('d1', 'b')), picture), () => true)).rejects.toBe('cancelled');
    expect(requestOpenVaultLayout).toHaveBeenCalledTimes(2);
    expect(page.sameCloudInputs(world(), world(relation('d1', 'b')))).toBe(false);
    expect(page.sameCloudInputs(world(relation('a', 'b', 'depends_on')), world(relation('a', 'b', 'related_to'))), 'the cells count dependencies').toBe(false);
  });

  it('names the folder Rust holds, and carries the graph once that folder moved on', async () => {
    const asked = held(world());
    requestOpenVaultLayout.mockImplementation((body) => {
      if (carried(body)) return Promise.resolve(askLayoutProgramSync(body));
      holdMapGraph([], { openId: 1, revision: 2, language: 'en' });
      return Promise.reject('stale-revision');
    });
    const { coords } = await page.askNeuralCloud(asked, () => true);
    expect(requestOpenVaultLayout.mock.calls.map(([body]) => carried(body))).toEqual([false, true]);
    expect(coords).toEqual(layOutNeuralCloud(graphOf(asked).nodes, graphOf(asked).edges).coords);
  });

  it('asks nothing more for a world that is no longer drawn', async () => {
    requestOpenVaultLayout.mockImplementation(() => {
      holdMapGraph([], { openId: 1, revision: 2, language: 'en' });
      return Promise.reject('stale-revision');
    });
    await expect(page.askNeuralCloud(held(world()), () => false)).rejects.toMatchObject({ code: 'outdated' });
    expect(requestOpenVaultLayout).toHaveBeenCalledTimes(1);
  });
});

describe('the cloud Rust lays out, seen through the page', () => {
  /** Domains holding `members` capabilities each. */
  function clusters(members: readonly number[]) {
    const nodes: DomeInputNode[] = [{ id: 'p', kind: 'project', x: 0, y: 0, parentId: null }];
    members.forEach((count, d) => {
      nodes.push({ id: `d${d}`, kind: 'domain', x: 0, y: 0, parentId: 'p' });
      for (let c = 0; c < count; c += 1) nodes.push({ id: `d${d}-${c}`, kind: 'capability', x: 0, y: 0, parentId: `d${d}` });
    });
    return layOutDome(nodes);
  }

  it('reaches exactly the radius the camera fits', () => {
    const { coords } = clusters([5, 3, 9]);
    const reach = Math.max(...[...coords.values()].map(({ px, py, pz }) => Math.hypot(px, py, pz)));
    expect(reach).toBeCloseTo(DOME_FIT_RADIUS, 4);
  });

  it.each([[[17, 12, 14, 15]], [[8, 8, 8, 8, 8, 8]], [[24, 24, 18, 25, 40, 3, 17, 9, 26, 5, 12]]])('covers no cluster with another at the pose the page opens it at, %j', (members) => {
    const cloud = clusters(members);
    const overlap = (yaw: number) => {
      const discs = members.map((count, d) => {
        const at = domeEgoWorldBounds(cloud, [`d${d}`, ...Array.from({ length: count }, (_, c) => `d${d}-${c}`)], yaw, DOME_PITCH_DEFAULT)!;
        return { x: (at.minX + at.maxX) / 2, y: (at.minY + at.maxY) / 2, r: Math.max(at.maxX - at.minX, at.maxY - at.minY) / 2 };
      });
      return Math.max(...discs.flatMap((a, i) => discs.slice(i + 1).map((b) => a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y))));
    };
    expect(overlap(DOME_YAW_DEFAULT)).toBeLessThanOrEqual(0);
    const turned = Array.from({ length: 11 }, (_, k) => overlap(DOME_YAW_DEFAULT + ((k + 1) * Math.PI) / 6));
    expect(Math.max(...turned), 'the pose is what keeps them apart').toBeGreaterThan(0);
  });
});

describe('flatAnchorOf', () => {
  it('stands the cloud on the mean of the flat picture, as wide as its farthest concept', () => {
    expect(flatAnchorOf([{ x: 0, y: 0 }, { x: 1000, y: 0 }])).toEqual({ centerX: 500, centerY: 0, unit: 500 / DOME_FIT_RADIUS });
  });

  it('keeps a tiny folder from collapsing to a point', () => {
    expect(flatAnchorOf([{ x: 7, y: 7 }])).toEqual({ centerX: 7, centerY: 7, unit: 220 / DOME_FIT_RADIUS });
    expect(flatAnchorOf([]).unit).toBeGreaterThan(0);
  });
});
