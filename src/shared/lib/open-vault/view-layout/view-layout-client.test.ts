import { beforeEach, describe, expect, it, vi } from 'vitest';

import { askLayoutProgramSync } from '../../../../../scripts/design/look/layout-program.mjs';
import type { HexPlacementRecord } from './hex-layout-wire';
import type { MapAnswered } from './map-model-client';
import { conceptPlaces } from './map-wire';

const requestOpenVaultLayout = vi.hoisted(() => vi.fn<(body: Uint8Array) => Promise<Uint8Array>>());
vi.mock('../tauri-open-vault', () => ({ requestOpenVaultLayout }));

const contains = (source: string, target: string) => ({ source, target, relationType: 'contains' });

const shops = new Map<string, MapAnswered>();
/** A project of one domain whose capabilities are `names`, as one answered picture; ids beyond ASCII cross as UTF-8. */
function shop(...names: string[]): MapAnswered {
  const key = names.join('\0');
  const known = shops.get(key);
  if (known) return known;
  const nodes = [
    { id: 'project:가게', label: '가게', kind: 'project' as const },
    { id: 'domain:d', label: 'd', kind: 'domain' as const },
    ...names.map((id) => ({ id, label: id, kind: 'capability' as const })),
  ];
  const about = { graph: { nodes, edges: [contains('project:가게', 'domain:d'), ...names.map((id) => contains('domain:d', id))] }, places: conceptPlaces(nodes), picture: {} };
  shops.set(key, about);
  return about;
}

/** A board of `about` in a room 1.35 wide for 1 high, keeping no earlier record. */
const hex = (about: MapAnswered) => client.askHexLayout(about, { aspect: 1.35, kept: null });

/** The first tile's kind byte: the shared head (10), the re-seed flag (1), the bounds (32), the tile count (4), its concept (4). */
const FIRST_TILE_KIND = 51;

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

describe('the layouts of the hex board', () => {
  it('reads the board Rust wrote, its ids and its record', async () => {
    const about = shop('capability:a', 'capability:나');
    const { nodes } = about.graph;
    const board = await hex(about);

    expect(board.tiles.map((tile) => [nodes[tile.concept]!.id, tile.kind, tile.domain])).toEqual([
      ['project:가게', 'project', -1], ['domain:d', 'domain', 1], ['capability:a', 'capability', 1], ['capability:나', 'capability', 1],
    ]);
    expect(board.regions).toEqual([{ domain: 1, firstCapability: 2, capabilityTiles: 2, capabilityCount: 2, elementCount: 0 }]);
    expect(Object.keys(board.record.cells)).toEqual(['capability:a', 'capability:나']);
    for (const tile of board.tiles.slice(2)) expect(board.record.cells[nodes[tile.concept]!.id]).toEqual([tile.q, tile.r]);
    expect(board.lattice.terminalsOf.map((of) => of.length)).toEqual([6, 6, 6, 6]);
  });

  it('hands a kept record back, concepts the graph no longer holds included', async () => {
    const kept: HexPlacementRecord = { version: 1, reg: 2, seeds: { 'domain:d': [-4, 5], 'domain:gone': [9, -3] }, cells: { 'capability:a': [-5, 5], 'capability:gone': [-4, 4] } };
    const { record } = await client.askHexLayout(shop('capability:a'), { aspect: 1.35, kept });
    expect(record).toEqual(kept);
  });

  it('asks nothing again for a later list of the same picture, as a save that changes no relation makes', async () => {
    const about = shop('a');
    const board = await hex(about);
    expect(await hex({ ...about, graph: { ...about.graph, nodes: about.graph.nodes.map((node) => ({ ...node, label: `${node.label}!` })) } })).toBe(board);
    expect(numbers()).toEqual([1]);
  });

  it('numbers requests from 1, sends one request for two askings of a picture, and none once it settled', async () => {
    const asked = [hex(shop('a')), hex(shop('a'))];
    const [first, second] = await Promise.all(asked);
    expect(second).toBe(first);
    expect(await hex(shop('a'))).toBe(first);
    expect(numbers()).toEqual([1]);
    await hex(shop('b'));
    expect(numbers()).toEqual([1, 2]);
  });

  it('rejects an older request as outdated, whether Rust cancelled it or answered it', async () => {
    const held = holdRequests();
    const outcomes = [hex(shop('a')), hex(shop('b')), hex(shop('c'))].map(codeOf);
    held[0]!.refuse('cancelled');
    held[1]!.answer();
    held[2]!.answer();
    expect(await Promise.all(outcomes)).toEqual([client.OUTDATED_LAYOUT, client.OUTDATED_LAYOUT, 'answered']);
  });

  it('keeps the code of the newest request, and asks a failed picture again', async () => {
    const held = holdRequests();
    const failed = codeOf(hex(shop('a')));
    held[0]!.refuse('cancelled');
    expect(await failed).toBe('cancelled');
    const again = hex(shop('a'));
    held[1]!.answer();
    expect((await again).requestNumber).toBe(2);
  });

  it.each([
    ['cut short', (reply: Uint8Array) => reply.slice(0, -1)],
    ['one byte too long', (reply: Uint8Array) => Uint8Array.from([...reply, 0])],
    ['of another view', (reply: Uint8Array) => reply.with(0, 1)],
    ['to another request', (reply: Uint8Array) => reply.with(1, 9)],
    ['with a tile kind the format does not name', (reply: Uint8Array) => reply.with(FIRST_TILE_KIND, 9)],
  ])('rejects a reply %s as malformed', async (_case, change) => {
    const held = holdRequests();
    const asked = codeOf(hex(shop('a')));
    held[0]!.answer(change);
    expect(await asked).toBe('layout-malformed');
  });

  it('refuses an id UTF-8 cannot carry before anything is sent', async () => {
    expect(await codeOf(hex(shop('\ud800')))).toBe('layout-malformed');
    expect(requestOpenVaultLayout).not.toHaveBeenCalled();
  });
});
