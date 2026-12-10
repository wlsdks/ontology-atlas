import { describe, expect, it } from 'vitest';

import {
  decodeFlatLayoutReply,
  encodeFlatLayoutRequest,
  type FlatLayoutReply,
  type FlatLayoutRequest,
  type FlatLayoutWireFittedScales,
  type FlatLayoutWirePoint,
  type FlatLayoutWireTitle,
} from '@/shared/lib/open-vault/flat-layout-wire';

import table from '../fixtures/flat-layout-wire-cases.json';

/**
 * The TypeScript codec against the table Rust's codec reads and writes
 * (`src-tauri/crates/map-layout/tests/wire.rs`): each request is written to the table's bytes and
 * string table, each reply read to the table's values, each malformed reply refused for its reason.
 */

type Row<T extends unknown[]> = readonly (readonly [string, ...T])[];
interface FittedJson { worldPerPx: number; memberWorldPerPx: number; areaWidthPx: number | null; areaHeightPx: number | null }
interface RequestJson {
  requestNumber: number;
  tokens: FlatLayoutRequest['tokens'];
  frame: {
    areaPx: { width: number; height: number } | null;
    capDiscPx: number;
    hubPx: number;
    titles: Row<[number, number, number]>;
    compactTitles: Row<[number, number, number]> | null;
  } | null;
  projectId: string | null;
  domains: FlatLayoutRequest['model']['domains'];
  capabilities: FlatLayoutRequest['model']['capabilities'];
  order: string[];
  flows: FlatLayoutRequest['model']['flows'];
  capabilityDependencies: FlatLayoutRequest['model']['capabilityDependencies'];
  orphanIds: string[];
  pins: { positions: Row<[number, number]>; seeds: Row<[number, number]>; compactTitles: boolean; fittedAt: FittedJson | null } | null;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

const titles = (rows: Row<[number, number, number]>) =>
  new Map<string, FlatLayoutWireTitle>(rows.map(([id, halfWidthPx, topPx, bottomPx]) => [id, { halfWidthPx, topPx, bottomPx }]));
const points = (rows: Row<[number, number]>) =>
  new Map<string, FlatLayoutWirePoint>(rows.map(([id, x, y]) => [id, { x, y }]));
const fitted = (json: FittedJson | null): FlatLayoutWireFittedScales | null =>
  json && { ...json, areaWidthPx: json.areaWidthPx ?? undefined, areaHeightPx: json.areaHeightPx ?? undefined };

function requestOf(json: RequestJson): FlatLayoutRequest {
  const { frame, pins } = json;
  return {
    requestNumber: json.requestNumber,
    tokens: json.tokens,
    frame: frame && {
      areaPx: frame.areaPx,
      capDiscPx: frame.capDiscPx,
      hubPx: frame.hubPx,
      titles: titles(frame.titles),
      ...(frame.compactTitles ? { compactTitles: titles(frame.compactTitles) } : {}),
    },
    model: {
      projectId: json.projectId,
      domains: json.domains,
      capabilities: json.capabilities,
      flows: json.flows,
      capabilityDependencies: json.capabilityDependencies,
      orphanIds: json.orphanIds,
    },
    order: json.order,
    pins: pins && {
      positions: points(pins.positions),
      seeds: points(pins.seeds),
      compactTitles: pins.compactTitles,
      fittedAt: fitted(pins.fittedAt),
    },
  };
}

/** A reply in the table's shape: positions as rows, fitted area sides as `null` when absent. */
function asTableValue(reply: FlatLayoutReply) {
  return {
    ...reply,
    fittedAt: reply.fittedAt && {
      ...reply.fittedAt,
      areaWidthPx: reply.fittedAt.areaWidthPx ?? null,
      areaHeightPx: reply.fittedAt.areaHeightPx ?? null,
    },
    positions: [...reply.positions].map(([id, { x, y }]) => [id, x, y]),
  };
}

describe('the Flat layout wire, as Rust writes and reads it', () => {
  it.each(table.requests.map((c) => [c.name, c] as const))('writes the request "%s" to its bytes', (_, c) => {
    const encoded = encodeFlatLayoutRequest(requestOf(c.request as RequestJson));
    expect(encoded.ids).toEqual(c.ids);
    expect(hex(encoded.bytes)).toBe(c.hex);
  });

  it.each(table.requests.flatMap((c) => [
    [`${c.name}, settled`, c.reply, c.ids] as const,
    [`${c.name}, seeded`, c.seededReply, c.ids] as const,
  ]))('reads the reply to "%s"', (_, reply, ids) => {
    expect(asTableValue(decodeFlatLayoutReply(unhex(reply.hex), ids))).toEqual(reply.value);
  });

  it.each(table.malformedReplies.map((c) => [c.name, c] as const))('refuses a reply with %s', (_, c) => {
    expect(() => decodeFlatLayoutReply(unhex(c.hex), c.ids)).toThrow(`${c.reason} at byte ${c.at}`);
  });
});
