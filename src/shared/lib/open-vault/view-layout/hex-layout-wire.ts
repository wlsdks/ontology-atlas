/** One hex board request and its reply; the format is `src-tauri/crates/map-layout/src/wire/hex.rs`. */
import { encodeGraphRequest, ReplyReader, type EncodedRequest, type LayoutGraph } from './graph-wire';

const HEX_VIEW = 2;

/** Where a board put its concepts, kept for the folder. `reg` is the region radius its seeds were spaced for. */
export interface HexPlacementRecord {
  version: 1;
  reg: number;
  seeds: Record<string, [number, number]>;
  cells: Record<string, [number, number]>;
}

export interface HexLayoutRequest {
  graph: LayoutGraph;
  /** Width over height of the first room; only a first placement and a re-seeding read it. */
  aspect: number;
  kept: HexPlacementRecord | null;
}

export type HexReplyTileKind = 'project' | 'domain' | 'capability';

export interface HexReplyTile {
  /** A place in the request's concepts. */
  concept: number;
  kind: HexReplyTileKind;
  q: number;
  r: number;
  x: number;
  y: number;
  /** The tile of its domain, its own for a domain; -1 for the project. */
  domain: number;
  /** Ring distance from the project's cell. */
  ring: number;
  /** 0, 1–2, 3–4, 5–6 or 7+ elements. */
  bucket: number;
  elements: Int32Array;
}

/** The board's lattice: a node's `tiles` are the one or two it opens, -1 for none. */
export interface HexReplyLattice {
  xs: Float64Array;
  ys: Float64Array;
  firstTile: Int32Array;
  secondTile: Int32Array;
  edgeFrom: Int32Array;
  edgeTo: Int32Array;
  edgeCost: Float64Array;
  /** 1 for a terminal, which opens only to its own route. */
  terminal: Uint8Array;
  /** Per tile. */
  terminalsOf: Int32Array[];
}

export interface HexLayoutReply {
  requestNumber: number;
  /** The board was re-seeded: a region outgrew its room. */
  reflowed: boolean;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  tiles: HexReplyTile[];
  /** A region's capabilities are tiles in a row from `firstCapability`. */
  regions: { domain: number; firstCapability: number; capabilityCount: number; elementCount: number }[];
  dependencies: { from: number; to: number }[];
  canals: { from: number; to: number; count: number; twoWay: boolean }[];
  record: HexPlacementRecord;
  lattice: HexReplyLattice;
}

const TILE_KINDS: readonly HexReplyTileKind[] = ['project', 'domain', 'capability'];
const TERMINAL = 2;
const PLACE_BYTES = 12;
/** A tile with no elements. */
const TILE_BYTES = 42;

export function encodeHexLayoutRequest({ graph, aspect, kept }: HexLayoutRequest): EncodedRequest {
  const places = kept ? [Object.entries(kept.seeds), Object.entries(kept.cells)] : [];
  return encodeGraphRequest(HEX_VIEW, graph, {
    byteLength: 8 + 1 + (kept ? 4 : 0) + places.reduce((sum, list) => sum + 4 + list.length * PLACE_BYTES, 0),
    ids: places.flatMap((list) => list.map(([id]) => id)),
    write(view, from, placeOf) {
      view.setFloat64(from, aspect, true);
      view.setUint8(from + 8, kept ? 1 : 0);
      let at = from + 9;
      if (kept) {
        view.setUint32(at, kept.reg, true);
        at += 4;
      }
      for (const list of places) {
        view.setUint32(at, list.length, true);
        at += 4;
        for (const [id, [q, r]] of list) {
          view.setUint32(at, placeOf(id), true);
          view.setInt32(at + 4, q, true);
          view.setInt32(at + 8, r, true);
          at += PLACE_BYTES;
        }
      }
    },
  });
}

/** Reads a reply against the string table of its request; throws on bytes that are not one. O(bytes). */
export function decodeHexLayoutReply(bytes: Uint8Array, ids: readonly string[]): HexLayoutReply {
  const read = new ReplyReader(bytes);
  const list = <Entry>(entryBytes: number, entry: () => Entry): Entry[] => Array.from({ length: read.count(entryBytes) }, entry);
  const placed = (): Record<string, [number, number]> =>
    Object.fromEntries(list(PLACE_BYTES, () => [ids[read.u32()] ?? read.refuse('an id is outside the string table'), [read.i32(), read.i32()]]));

  const requestNumber = read.head(HEX_VIEW);
  const reflowed = read.flag();
  const bounds = { minX: read.f64(), minY: read.f64(), maxX: read.f64(), maxY: read.f64() };
  const tiles = list(TILE_BYTES, (): HexReplyTile => ({
    concept: read.u32(),
    kind: read.named(TILE_KINDS),
    q: read.i32(),
    r: read.i32(),
    x: read.f64(),
    y: read.f64(),
    domain: read.i32(),
    ring: read.u32(),
    bucket: read.u8(),
    elements: read.places(read.count(4)),
  }));
  const regions = list(16, () => ({ domain: read.u32(), firstCapability: read.u32(), capabilityCount: read.u32(), elementCount: read.u32() }));
  const dependencies = list(8, () => ({ from: read.u32(), to: read.u32() }));
  const canals = list(13, () => ({ from: read.u32(), to: read.u32(), count: read.u32(), twoWay: read.flag() }));
  const record: HexPlacementRecord = { version: 1, reg: read.u32(), seeds: placed(), cells: placed() };

  const nodes = read.u32();
  const edges = read.u32();
  const lattice: HexReplyLattice = {
    xs: read.f64s(nodes),
    ys: read.f64s(nodes),
    firstTile: read.places(nodes),
    secondTile: read.places(nodes),
    edgeFrom: read.places(edges),
    edgeTo: read.places(edges),
    edgeCost: read.f64s(edges),
    terminal: read.bytesOf(nodes).map((kind) => (kind === TERMINAL ? 1 : 0)),
    terminalsOf: tiles.map(() => read.places(read.count(4))),
  };
  read.end();
  return { requestNumber, reflowed, bounds, tiles, regions, dependencies, canals, record, lattice };
}
