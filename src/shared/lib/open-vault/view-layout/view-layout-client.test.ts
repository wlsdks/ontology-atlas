import { beforeEach, describe, expect, it, vi } from 'vitest';

import { askLayoutProgramSync } from '../../../../../scripts/design/look/layout-program.mjs';
import type { LayoutGraph } from './graph-wire';
import type { HexPlacementRecord } from './hex-layout-wire';

const requestOpenVaultLayout = vi.hoisted(() => vi.fn<(body: Uint8Array) => Promise<Uint8Array>>());
vi.mock('../tauri-open-vault', () => ({ requestOpenVaultLayout }));

const contains = (source: string, target: string) => ({ source, target, kind: 'contains' as const, relationType: 'contains' });

/** A project of one domain whose capabilities are `names`; ids beyond ASCII cross as UTF-8. */
function shop(...names: string[]): LayoutGraph {
  return {
    concepts: [
      { id: 'project:가게', kind: 'project' },
      { id: 'domain:d', kind: 'domain' },
      ...names.map((id) => ({ id, kind: 'capability' as const })),
    ],
    relations: [contains('project:가게', 'domain:d'), ...names.map((id) => contains('domain:d', id))],
  };
}

const numbers = () => requestOpenVaultLayout.mock.calls.map(([body]) => new DataView(body.buffer, body.byteOffset).getUint32(1, true));
const codeOf = (asked: Promise<unknown>) => asked.then(() => 'answered', (error: { code?: string }) => error.code ?? error);

/** Holds every request until the test answers it with the program's reply, or refuses it. */
function holdRequests() {
  const held: { answer: (change?: (reply: Uint8Array) => Uint8Array) => void; refuse: (code: string) => void }[] = [];
  requestOpenVaultLayout.mockImplementation((body) => new Promise((resolve, reject) => {
    const bytes = body.slice();
    held.push({ answer: (change = (reply) => reply) => resolve(change(askLayoutProgramSync(bytes))), refuse: reject });
  }));
  return held;
}

// A fresh page each case: the numbers and the kept reply live as long as the modules.
let client: typeof import('./view-layout-client');
beforeEach(async () => {
  vi.resetModules();
  requestOpenVaultLayout.mockReset();
  requestOpenVaultLayout.mockImplementation((body) => Promise.resolve(askLayoutProgramSync(body)));
  client = await import('./view-layout-client');
});

describe('the layouts of the hex board and the tree', () => {
  it('reads the board Rust wrote, its ids and its record', async () => {
    const graph = shop('capability:a', 'capability:나');
    const board = await client.askHexLayout({ graph, aspect: 1.35, kept: null });

    expect(board.tiles.map((tile) => [graph.concepts[tile.concept]!.id, tile.kind, tile.domain])).toEqual([
      ['project:가게', 'project', -1], ['domain:d', 'domain', 1], ['capability:a', 'capability', 1], ['capability:나', 'capability', 1],
    ]);
    expect(board.regions).toEqual([{ domain: 1, firstCapability: 2, capabilityCount: 2, elementCount: 0 }]);
    expect(Object.keys(board.record.cells)).toEqual(['capability:a', 'capability:나']);
    for (const tile of board.tiles.slice(2)) expect(board.record.cells[graph.concepts[tile.concept]!.id]).toEqual([tile.q, tile.r]);
    expect(board.lattice.terminalsOf.map((of) => of.length)).toEqual([6, 6, 6, 6]);
  });

  it('hands a kept record back, concepts the graph no longer holds included', async () => {
    const kept: HexPlacementRecord = { version: 1, reg: 2, seeds: { 'domain:d': [-4, 5], 'domain:gone': [9, -3] }, cells: { 'capability:a': [-5, 5], 'capability:gone': [-4, 4] } };
    const { record } = await client.askHexLayout({ graph: shop('capability:a'), aspect: 1.35, kept });
    expect(record).toEqual(kept);
  });

  it('reads the tree Rust wrote, leaving out relations no layout reads', async () => {
    const graph = shop('capability:a', 'capability:b');
    const tree = await client.askTreeLayout({
      ...graph,
      relations: [
        ...graph.relations,
        { source: 'capability:a', target: 'capability:b', kind: 'depends', relationType: 'depends_on' },
        { source: 'capability:b', target: 'capability:a', kind: 'depends', relationType: 'related_to' },
        { source: 'capability:b', target: 'capability:nowhere', kind: 'depends', relationType: 'depends_on' },
      ],
    });
    expect(Array.from(tree.concept)).toEqual([0, 1, 2, 3]);
    expect(Array.from(tree.parent)).toEqual([-1, 0, 1, 1]);
    expect([Array.from(tree.needsStart), Array.from(tree.needs)]).toEqual([[0, 0, 0, 1, 1], [3]]);
    expect(tree.kinds).toEqual(['project', 'domain', 'capability', 'capability']);
    expect(tree.radius).toBeGreaterThan(0);
  });

  it('numbers each view from 1, sends one request for two askings of a picture, and none once it settled', async () => {
    const asked = [client.askTreeLayout(shop('a')), client.askTreeLayout(shop('a')), client.askHexLayout({ graph: shop('a'), aspect: 1, kept: null })];
    const [first, second] = await Promise.all(asked);
    expect(second).toBe(first);
    expect(await client.askTreeLayout(shop('a'))).toBe(first);
    expect(numbers()).toEqual([1, 1]);
    await client.askTreeLayout(shop('b'));
    expect(numbers()).toEqual([1, 1, 2]);
  });

  it('rejects an older request as outdated, whether Rust cancelled it or answered it', async () => {
    const held = holdRequests();
    const outcomes = [client.askTreeLayout(shop('a')), client.askTreeLayout(shop('b')), client.askTreeLayout(shop('c'))].map(codeOf);
    held[0]!.refuse('cancelled');
    held[1]!.answer();
    held[2]!.answer();
    expect(await Promise.all(outcomes)).toEqual([client.OUTDATED_LAYOUT, client.OUTDATED_LAYOUT, 'answered']);
  });

  it('keeps the code of the newest request, and asks a failed picture again', async () => {
    const held = holdRequests();
    const failed = codeOf(client.askTreeLayout(shop('a')));
    held[0]!.refuse('cancelled');
    expect(await failed).toBe('cancelled');
    const again = client.askTreeLayout(shop('a'));
    held[1]!.answer();
    expect((await again).requestNumber).toBe(2);
  });

  it.each([
    ['cut short', (reply: Uint8Array) => reply.slice(0, -1)],
    ['one byte too long', (reply: Uint8Array) => Uint8Array.from([...reply, 0])],
    ['of another view', (reply: Uint8Array) => reply.with(0, 2)],
    ['to another request', (reply: Uint8Array) => reply.with(1, 9)],
    ['with a kind the format does not name', (reply: Uint8Array) => reply.with(reply.length - 1, 5)],
  ])('rejects a reply %s as malformed', async (_case, change) => {
    const held = holdRequests();
    const asked = codeOf(client.askTreeLayout(shop('a')));
    held[0]!.answer(change);
    expect(await asked).toBe('layout-malformed');
  });

  it('refuses an id UTF-8 cannot carry before anything is sent', async () => {
    expect(await codeOf(client.askTreeLayout(shop('\ud800')))).toBe('layout-malformed');
    expect(requestOpenVaultLayout).not.toHaveBeenCalled();
  });
});
