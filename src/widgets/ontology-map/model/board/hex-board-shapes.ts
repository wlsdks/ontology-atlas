import type { HexPlacementRecord, HexReplyTileKind } from "@/shared/lib/open-vault/view-layout/hex-layout-wire";
import type { Axial } from "./hex-grid";

/**
 * The hex board as Rust lays it out (`src-tauri/crates/map-layout/src/hex/`), with the folder's
 * names: one capability per tile, a domain as a contiguous region round its title tile, the project
 * at the centre, and empty moat cells between regions that carry every route.
 */
export interface HexTile {
  id: string;
  kind: HexReplyTileKind;
  name: string;
  q: number;
  r: number;
  x: number;
  y: number;
  /** A domain's own id for its title tile; null for the project. */
  domainId: string | null;
  elementCount: number;
  elementIds: readonly string[];
  /** 0, 1–2, 3–4, 5–6, 7+. */
  bucket: number;
  /** Ring distance from the project cell, the arrival stagger. */
  ring: number;
}

interface HexRegion {
  domainId: string;
  /** Title tile first, then capabilities. */
  cells: Axial[];
  /** The capabilities whose tiles stand in it. */
  capabilityIds: string[];
  /** What the domain holds through any number of steps: the numbers every screen states. */
  capabilityCount: number;
  elementCount: number;
}

/** Both directions are counted when the flow is two-way. */
interface HexCanal {
  fromDomain: string;
  toDomain: string;
  count: number;
  twoWay: boolean;
}

export interface HexBoardLayout {
  project: HexTile | null;
  domains: HexTile[];
  capabilities: HexTile[];
  tiles: HexTile[];
  byId: ReadonlyMap<string, HexTile>;
  /** The tile's id by its cell's `hexKey`. */
  occupied: ReadonlyMap<string, string>;
  regions: HexRegion[];
  /** Element ends rolled up to their capability. */
  dependencies: { from: string; to: string }[];
  /** Opposite directions merged. */
  canals: HexCanal[];
  /** Concepts no domain holds: they have no tile, and no tile counts them. */
  unplacedIds: ReadonlySet<string>;
  /** Cell outlines included. */
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  reg: number;
  reflowed: boolean;
  record: HexPlacementRecord;
}

/** The board's lattice (`hex-routes.ts`): corners, empty cells' centres and the tiles' terminals. */
export interface HexLattice {
  xs: Float64Array;
  ys: Float64Array;
  /** 1 for a terminal, which opens only to its own route. */
  terminal: Uint8Array;
  edgeFrom: Int32Array;
  edgeTo: Int32Array;
  edgeCost: Float64Array;
  /** A node's one or two tiles, by place in `tileIds`; -1 for none. */
  firstTile: Int32Array;
  secondTile: Int32Array;
  tileIds: readonly string[];
  terminalsOf: ReadonlyMap<string, Int32Array>;
}

/** What one layout answers for the hex board. */
export interface HexBoard {
  layout: HexBoardLayout;
  lattice: HexLattice;
}
