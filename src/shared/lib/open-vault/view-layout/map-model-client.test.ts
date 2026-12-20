import { beforeEach, describe, expect, it, vi } from 'vitest';

import { askLayoutProgramSync } from '../../../../../scripts/design/look/layout-program.mjs';
import type { HeldMapGraph, MapGraph } from './map-graph';

const requestOpenVaultLayout = vi.hoisted(() => vi.fn<(body: Uint8Array) => Promise<Uint8Array>>());
vi.mock('../tauri-open-vault', () => ({ requestOpenVaultLayout }));

const concept = (id: string, kind: 'project' | 'domain' | 'capability' | 'element', label = id) => ({ id, kind, label });
const relation = (source: string, target: string, relationType: string) => ({ source, target, relationType });

/** Two domains, one capability of the first depending on one of the second. */
const shop = (label = 'Checkout'): MapGraph => ({
  nodes: [
    concept('domain:b', 'domain'), concept('capability:pay', 'capability', label), concept('domain:a', 'domain'),
    concept('capability:bill', 'capability'), concept('element:card', 'element'),
  ],
  edges: [
    relation('domain:a', 'capability:pay', 'contains'), relation('domain:b', 'capability:bill', 'contains'),
    relation('capability:pay', 'element:card', 'contains'), relation('capability:pay', 'capability:bill', 'depends_on'),
  ],
});
const at = (revision: number, openId = 1): HeldMapGraph => ({ openId, revision, language: 'en' });

/** Where a request says its graph is: the revision it names, or that it carries one. */
const asked = () => requestOpenVaultLayout.mock.calls.map(([body]) =>
  body[5] === 0 ? new DataView(body.buffer, body.byteOffset).getUint32(10, true) : 'carried');
const codeOf = (answer: Promise<unknown>) => answer.then(() => 'answered', (error: { code?: string }) => error.code ?? error);

// The named graphs and the kept pictures live as long as the modules.
let client: typeof import('./map-model-client');
let wire: typeof import('./map-wire');
let holdMapGraph: typeof import('./map-graph').holdMapGraph;
let mapGraphsNamed: typeof import('./map-graph').mapGraphsNamed;
beforeEach(async () => {
  vi.resetModules();
  requestOpenVaultLayout.mockReset();
  requestOpenVaultLayout.mockImplementation((body) => Promise.resolve(askLayoutProgramSync(body)));
  client = await import('./map-model-client');
  wire = await import('./map-wire');
  ({ holdMapGraph, mapGraphsNamed } = await import('./map-graph'));
});

/** Answers every request that names the folder as Rust would for `graph`, unless its revision is `stale`. */
function holdFolder(graph: MapGraph, stale: () => number | null) {
  const carried = askLayoutProgramSync(wire.writeMapRequest(wire.MODEL_VIEW, graph, null, null, null));
  requestOpenVaultLayout.mockImplementation((body) => {
    const revision = new DataView(body.buffer, body.byteOffset).getUint32(10, true);
    return revision === stale() ? Promise.reject('stale-revision') : Promise.resolve(carried);
  });
}
describe('the map model Rust makes', () => {
  it('holds which domain each concept sits in, the flows between domains and their order', async () => {
    const { reply } = await client.askMapModel(shop());
    expect(reply.domains.map(({ id, capabilities, elementCount, dependents }) => ({ id, capabilities, elementCount, dependents }))).toEqual([
      { id: 'domain:a', capabilities: ['capability:pay'], elementCount: 1, dependents: 0 },
      { id: 'domain:b', capabilities: ['capability:bill'], elementCount: 0, dependents: 1 },
    ]);
    expect(reply.flows).toEqual([{ a: 'domain:a', b: 'domain:b', ab: 1, ba: 0 }]);
    expect(reply.dependencies).toEqual([{ from: 'capability:pay', to: 'capability:bill' }]);
    expect([...reply.order].sort()).toEqual(['domain:a', 'domain:b']);
  });

  it('makes the model of a part from the relations inside it', async () => {
    const { reply } = await client.askMapModel(shop(), ['domain:a', 'capability:pay', 'element:card', 'capability:not-drawn']);
    expect(reply.domains.map(({ id }) => id)).toEqual(['domain:a']);
    expect([reply.flows, reply.dependencies]).toEqual([[], []]);
  });

  it('carries the graph while the folder is read and only names it once it is held', async () => {
    const graph = shop();
    await client.askMapModel(graph);
    holdMapGraph(graph.nodes, at(4));
    holdFolder(graph, () => null);
    await client.askMapModel(graph);
    expect(asked()).toEqual(['carried', 4]);
    expect(requestOpenVaultLayout.mock.lastCall![0].byteLength).toBeLessThan(40);
  });

  it('asks once for every list of the same concepts at one revision, and again at the next or after a refusal', async () => {
    const [drawn, again] = [shop(), shop()];
    for (const { nodes } of [drawn, again]) holdMapGraph(nodes, at(4));
    holdFolder(drawn, () => 5);
    const answers = await Promise.all([client.askMapModel(drawn), client.askMapModel(again)]);
    expect(asked()).toEqual([4]);
    expect(answers[1].about.graph).toBe(again);
    for (const revision of [6, 6, 7]) {
      if (revision === 7) requestOpenVaultLayout.mockRejectedValueOnce('layout-failed');
      holdMapGraph(drawn.nodes, at(revision));
      await codeOf(client.askMapModel(drawn));
    }
    await client.askMapModel(drawn);
    expect(asked()).toEqual([4, 6, 7, 7]);
  });

  it('asks again at the newer revision once the page names the same concepts at it', async () => {
    const graph = shop();
    holdMapGraph(graph.nodes, at(4));
    holdFolder(graph, () => 4);
    const answer = client.askMapModel(graph);
    await expect.poll(asked).toEqual([4]);
    holdMapGraph(graph.nodes, at(5));
    expect((await answer).reply.domains).toHaveLength(2);
    expect(asked()).toEqual([4, 5]);
  });

  it('gives a question up as outdated once the folder draws other concepts', async () => {
    const [before, after] = [shop(), shop('Pay')];
    holdMapGraph(before.nodes, at(4));
    holdFolder(before, () => 4);
    const answer = codeOf(client.askMapModel(before));
    await expect.poll(asked).toEqual([4]);
    holdMapGraph(after.nodes, at(5));
    // Not at the first naming: the same render may still name this list second.
    await Promise.resolve();
    expect(asked()).toEqual([4]);
    mapGraphsNamed();
    expect(await answer).toBe('outdated');
  });

  it('keeps one picture for graphs that say the same, and another for one that says more', async () => {
    const first = await client.askMapModel(shop());
    const renamed = await client.askMapModel(shop('Pay'));
    expect(renamed.about.picture).toBe(first.about.picture);
    const { nodes, edges } = shop();
    const more = await client.askMapModel({ nodes, edges: [...edges, relation('capability:bill', 'capability:pay', 'depends_on')] });
    expect(more.about.picture).not.toBe(first.about.picture);
  });

  it('rejects a reply it cannot read as malformed, and any other refusal with its code', async () => {
    requestOpenVaultLayout.mockResolvedValueOnce(Uint8Array.of(6, 0, 0));
    expect(await codeOf(client.askMapModel(shop()))).toBe('layout-malformed');
    requestOpenVaultLayout.mockRejectedValueOnce('no-runtime');
    expect(await codeOf(client.askMapModel(shop()))).toBe('no-runtime');
  });
});
