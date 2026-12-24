import { describe, expect, it } from 'vitest';

import {
  decodeFlatLayoutReply,
  writeFlatSettings,
  type FlatLayoutReply,
  type FlatLayoutSettings,
  type FlatLayoutWireFittedScales,
  type FlatLayoutWirePoint,
  type FlatLayoutWireTitle,
} from '@/shared/lib/open-vault/flat-layout-wire';
import {
  decodeDialReply,
  decodeRingsReply,
  writeBranchRingsPart,
  writeDialPart,
  writeMapRingsPart,
  type DialPitches,
  type RingSettings,
} from '@/shared/lib/open-vault/view-layout/branch-layout-wire';
import { writeHexSettings, type HexLayoutSettings } from '@/shared/lib/open-vault/view-layout/hex-layout-wire';
import type { HeldMapGraph, MapConceptKind, MapGraph } from '@/shared/lib/open-vault/view-layout/map-graph';
import { decodeMapModelReply } from '@/shared/lib/open-vault/view-layout/map-model-client';
import { BRANCH_VIEW, conceptPlaces, FLAT_VIEW, HEX_VIEW, MODEL_VIEW, NEURAL_VIEW, numberRequest, writeMapRequest } from '@/shared/lib/open-vault/view-layout/map-wire';
import { decodeNeuralLayoutReply, writeNeuralSettings } from '@/shared/lib/open-vault/view-layout/neural-layout-wire';
import { mapModelOf } from '../helpers/map-model';

import table from '../fixtures/map-wire-cases.json';

/**
 * The page's side of the map's wire against the table Rust reads and writes
 * (`src-tauri/crates/map-model/tests/wire.rs`): each request is written to the table's bytes, each
 * reply read to the table's values, each malformed reply refused for its reason.
 */

type Row<T extends unknown[]> = readonly (readonly [string, ...T])[];
interface FittedJson { worldPerPx: number; memberWorldPerPx: number; areaWidthPx: number | null; areaHeightPx: number | null }
interface FlatJson {
  tokens: FlatLayoutSettings['tokens'];
  frame: {
    areaPx: { width: number; height: number } | null;
    capDiscPx: number;
    hubPx: number;
    titles: Row<[number, number, number]>;
    compactTitles: Row<[number, number, number]> | null;
  } | null;
  pins: { positions: Row<[number, number]>; seeds: Row<[number, number]>; compactTitles: boolean; fittedAt: FittedJson | null; names: { minX: number; minY: number; maxX: number; maxY: number }[] } | null;
}
interface HexJson { aspect: number; kept: { reg: number; seeds: Row<[number, number]>; cells: Row<[number, number]> } | null }
type BranchJson =
  | { dial: DialPitches }
  | { branch: RingSettings & { fill: [number, number, number]; members: [id: string, parent: string | null, depth: number][] } }
  | { map: RingSettings & { foldsOpen: boolean; concepts: [parent: string | null, folded: boolean][] } };
interface RequestJson {
  view: 'flat' | 'hex' | 'model' | 'neural' | 'branch';
  number: number;
  held: HeldMapGraph | null;
  concepts: [id: string, name: string, kind: MapConceptKind][];
  relations: [from: string, to: string, type: string][];
  scope: string[] | null;
  settings: unknown;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

const titles = (rows: Row<[number, number, number]>) =>
  new Map<string, FlatLayoutWireTitle>(rows.map(([id, halfWidthPx, topPx, bottomPx]) => [id, { halfWidthPx, topPx, bottomPx }]));
const points = (rows: Row<[number, number]>) => new Map<string, FlatLayoutWirePoint>(rows.map(([id, x, y]) => [id, { x, y }]));
const fitted = (json: FittedJson | null): FlatLayoutWireFittedScales | null =>
  json && { ...json, areaWidthPx: json.areaWidthPx ?? undefined, areaHeightPx: json.areaHeightPx ?? undefined };
const cells = (rows: Row<[number, number]>) => Object.fromEntries(rows.map(([id, q, r]) => [id, [q, r] as [number, number]]));

const graphOf = (json: RequestJson): MapGraph => ({
  nodes: json.concepts.map(([id, label, kind]) => ({ id, label, kind })),
  edges: json.relations.map(([source, target, type]) => ({ source, target, ...(type === 'lists' ? { relationType: 'contains', listedOnly: true as const } : { relationType: type }) })),
});

function flatSettings({ tokens, frame, pins }: FlatJson): FlatLayoutSettings {
  return {
    tokens,
    frame: frame && { ...frame, titles: titles(frame.titles), compactTitles: frame.compactTitles ? titles(frame.compactTitles) : undefined },
    pins: pins && { positions: points(pins.positions), seeds: points(pins.seeds), compactTitles: pins.compactTitles, fittedAt: fitted(pins.fittedAt), names: pins.names },
  };
}
const hexSettings = ({ aspect, kept }: HexJson): HexLayoutSettings => ({
  aspect,
  kept: kept && { version: 1, reg: kept.reg, seeds: cells(kept.seeds), cells: cells(kept.cells) },
});

function branchPart(places: ReadonlyMap<string, number>, json: BranchJson) {
  if ('dial' in json) return writeDialPart(json.dial);
  if ('branch' in json) return writeBranchRingsPart(places, { ...json.branch, members: json.branch.members.map(([id, parent, depth]) => ({ id, parent, depth })) });
  return writeMapRingsPart(places, { ...json.map, concepts: json.map.concepts.map(([parent, folded]) => ({ parent, folded })) });
}

/** A reply in the table's shape: positions as rows, fitted area sides as `null` when absent. */
const asTableValue = (reply: FlatLayoutReply) => ({
  ...reply,
  fittedAt: reply.fittedAt && { ...reply.fittedAt, areaWidthPx: reply.fittedAt.areaWidthPx ?? null, areaHeightPx: reply.fittedAt.areaHeightPx ?? null },
  positions: [...reply.positions].map(([id, { x, y }]) => [id, x, y]),
});

const requests = table.requests.map((one) => ({ ...one, request: one.request as unknown as RequestJson }));
const named = <One extends { name: string }>(cases: readonly One[]) => cases.map((one) => [one.name, one] as const);

describe('the map wire, as Rust writes and reads it', () => {
  it.each(named(requests))('writes the request "%s" to its bytes', (_, { request, ids, hex: expected }) => {
    const graph = graphOf(request);
    const places = conceptPlaces(graph.nodes);
    const part = request.view === 'flat' ? writeFlatSettings(places, flatSettings(request.settings as FlatJson))
      : request.view === 'hex' ? writeHexSettings(places, hexSettings(request.settings as HexJson))
        : request.view === 'neural' ? writeNeuralSettings(places)
          : request.view === 'branch' ? branchPart(places, request.settings as BranchJson) : null;
    const scope = request.scope && request.scope.map((id) => places.get(id)!);
    const views = { flat: FLAT_VIEW, hex: HEX_VIEW, model: MODEL_VIEW, neural: NEURAL_VIEW, branch: BRANCH_VIEW };
    const bytes = writeMapRequest(views[request.view], graph, request.held, scope, part);
    numberRequest(bytes, request.number);
    expect([...graph.nodes.map((node) => node.id), ...(part?.beside ?? [])]).toEqual(ids);
    expect(hex(bytes)).toBe(expected);
  });

  it.each(requests.filter(({ request }) => request.view === 'flat').flatMap(({ name, ids, reply, seededReply }) => [
    [`${name}, settled`, reply, ids] as const,
    [`${name}, seeded`, seededReply!, ids] as const,
  ]))('reads the layout of "%s"', (_, reply, ids) => {
    expect(asTableValue(decodeFlatLayoutReply(unhex(reply.hex), ids))).toEqual(reply.value);
  });

  it.each(named(requests.filter(({ request }) => request.view === 'model')))('reads "%s" and joins it to the names the page holds', (_, { request, ids, reply }) => {
    const read = decodeMapModelReply(unhex(reply.hex), ids);
    const value = reply.value as unknown as {
      project: { id: string } | null;
      domains: ({ name: string } & (typeof read.domains)[number])[];
      capabilities: ({ name: string } & (typeof read.capabilities)[number])[];
    };
    const unnamed = <One extends { name: string }>(list: One[]) => list.map(({ name: _name, ...rest }) => rest);
    expect(read).toEqual({ ...value, project: value.project?.id ?? null, domains: unnamed(value.domains), capabilities: unnamed(value.capabilities) });

    const { nodes, edges } = graphOf(request);
    const model = mapModelOf(nodes, edges, request.scope);
    expect(model.domains.map(({ id, label }) => [id, label])).toEqual(value.domains.map(({ id, name }) => [id, name]));
    expect([...model.capabilityById.values()].map(({ id, label }) => [id, label]).sort()).toEqual(value.capabilities.map(({ id, name }) => [id, name]).sort());
  });

  it.each(named(requests.filter(({ request }) => request.view === 'neural')))('reads "%s", its domains by name', (_, { request, ids, reply }) => {
    const { requestNumber, xs, ys, zs, clusters, dependencies, domains } = decodeNeuralLayoutReply(unhex(reply.hex), ids);
    const idOf = (place: number) => ids[place] ?? null;
    expect(requestNumber).toBe(request.number);
    expect({ x: [...xs], y: [...ys], z: [...zs], clusters: Array.from(clusters, idOf), dependencies: [...dependencies], domains: Array.from(domains, idOf) }).toEqual(reply.value);
  });

  it.each([
    ['cut short', (bytes: Uint8Array) => bytes.slice(0, -1)],
    ['of another view', (bytes: Uint8Array) => bytes.with(0, HEX_VIEW)],
    ['with bytes after its end', (bytes: Uint8Array) => Uint8Array.from([...bytes, 0])],
    ['with a coordinate that is no number', (bytes: Uint8Array) => bytes.with(16, 0xc0).with(17, 0x7f)],
  ])('refuses a cloud %s', (_, damage) => {
    const { ids, reply } = requests.find(({ request }) => request.view === 'neural')!;
    expect(() => decodeNeuralLayoutReply(damage(unhex(reply.hex)), ids)).toThrow('layout reply: ');
  });

  it.each(named(requests.filter(({ request }) => request.view === 'branch')))('reads the places of "%s"', (_, { request, ids, reply }) => {
    const bytes = unhex(reply.hex);
    const pair = ({ x, y }: { x: number; y: number }) => [x, y];
    if (!('dial' in (request.settings as BranchJson))) {
      expect(decodeRingsReply(bytes).map(pair)).toEqual(reply.value);
      return;
    }
    const { previewRows, extent, orphans, clusters, places, model } = decodeDialReply(bytes, ids);
    expect({
      previewRows,
      extent: [extent.minX, extent.minY, extent.maxX, extent.maxY],
      loose: { centre: pair(orphans.centre), radius: orphans.radius },
      clusters: clusters.map(({ chip, items, ...cluster }) => ({ ...cluster, chip: pair(chip), items: items.map((item) => [item.id, pair(item)]) })),
      places: places.map((place) => [place.id, pair(place)]),
      modelBytes: model.length,
    }).toEqual(reply.value);
    expect(decodeMapModelReply(model, ids).domains.map(({ id }) => id).sort()).toEqual(clusters.map(({ domainId }) => domainId).sort());
  });

  it.each(named(table.malformedReplies))('refuses a reply with %s', (_, one) => {
    expect(() => decodeFlatLayoutReply(unhex(one.hex), one.ids)).toThrow(`${one.reason} at byte ${one.at}`);
  });
});
