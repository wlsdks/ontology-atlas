/** The hex board's own part of a map request, and its reply; the format is `src-tauri/crates/map-layout/src/wire/hex.rs`. */
import { HEX_VIEW, ReplyReader, writeViewPart, type ViewPart } from './map-wire';

/** Where a board put its concepts, kept for the folder. `reg` is the region radius its seeds were spaced for. */
export interface HexPlacementRecord {
  version: 1;
  reg: number;
  seeds: Record<string, [number, number]>;
  cells: Record<string, [number, number]>;
}

/** How a board is laid out, whatever its graph. */
export interface HexLayoutSettings {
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
  regions: { domain: number; firstCapability: number; capabilityTiles: number; capabilityCount: number; elementCount: number }[];
  dependencies: { from: number; to: number }[];
  canals: { from: number; to: number; count: number; twoWay: boolean }[];
  /** Places of the concepts no domain holds: they have no tile, and no tile counts them. */
  unplaced: Int32Array;
  record: HexPlacementRecord;
  lattice: HexReplyLattice;
}

const TILE_KINDS: readonly HexReplyTileKind[] = ['project', 'domain', 'capability'];
const TERMINAL = 2;
const PLACE_BYTES = 12;
/** A tile with no elements. */
const TILE_BYTES = 42;

/** Writes a board's own part. O(kept cells). */
export function writeHexSettings(conceptPlaces: ReadonlyMap<string, number>, { aspect, kept }: HexLayoutSettings): ViewPart {
  return writeViewPart(conceptPlaces, (out, place) => {
    out.f64(aspect);
    out.flag(kept !== null);
    if (!kept) return;
    out.u32(kept.reg);
    for (const placed of [kept.seeds, kept.cells]) {
      const entries = Object.entries(placed);
      out.u32(entries.length);
      for (const [id, [q, r]] of entries) {
        out.u32(place(id));
        out.i32(q);
        out.i32(r);
      }
    }
  });
}

/** Reads a reply against the request's ids, its concepts and then those its part names; throws on bytes that are not one. O(bytes). */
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
  const regions = list(20, () => ({ domain: read.u32(), firstCapability: read.u32(), capabilityTiles: read.u32(), capabilityCount: read.u32(), elementCount: read.u32() }));
  const dependencies = list(8, () => ({ from: read.u32(), to: read.u32() }));
  const canals = list(13, () => ({ from: read.u32(), to: read.u32(), count: read.u32(), twoWay: read.flag() }));
  const unplaced = read.places(read.count(4));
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
  return { requestNumber, reflowed, bounds, tiles, regions, dependencies, canals, unplaced, record, lattice };
}
