/**
 * The Flat layout's own part of a map request, and its reply. Rust's codec and the format it states
 * are `src-tauri/crates/map-layout/src/wire/`; `tests/fixtures/map-wire-cases.json` holds cases
 * both sides must write and read byte for byte. An id crosses as its place among the request's
 * concepts, so a reply is read against them.
 */
import { FLAT_VIEW, ReplyReader, writeViewPart, type RequestWriter, type ViewPart } from './view-layout/map-wire';

/** The id a reply writes for a domain's item holding its elements outside any capability. */
const DIRECT_ITEM = 0xffff_ffff;

/** The 19 layout tokens, written as `f64` in this order. */
export interface FlatLayoutWireTokens {
  capSpacing: number;
  domainClearance: number;
  clusterGap: number;
  hubClearance: number;
  aspect: number;
  elementPitch: number;
  elementHole: number;
  orphanPitch: number;
  flowWeight: number;
  anchorWeight: number;
  anchorReach: number;
  domainIterations: number;
  capabilityIterations: number;
  relaxRounds: number;
  titleDropPx: number;
  titleHalfPx: number;
  projectChannelPx: number;
  projectBlockAirPx: number;
  projectHeldPx: number;
}

const TOKEN_ORDER: readonly (keyof FlatLayoutWireTokens)[] = [
  'capSpacing', 'domainClearance', 'clusterGap', 'hubClearance', 'aspect', 'elementPitch', 'elementHole', 'orphanPitch',
  'flowWeight', 'anchorWeight', 'anchorReach', 'domainIterations', 'capabilityIterations', 'relaxRounds', 'titleDropPx',
  'titleHalfPx', 'projectChannelPx', 'projectBlockAirPx', 'projectHeldPx',
];

export interface FlatLayoutWirePoint { x: number; y: number }

export interface FlatLayoutWireTitle { halfWidthPx: number; topPx: number; bottomPx: number }

export interface FlatLayoutWireFittedScales {
  worldPerPx: number;
  memberWorldPerPx: number;
  areaWidthPx: number | undefined;
  areaHeightPx: number | undefined;
}

export interface FlatLayoutWireFrame {
  areaPx: { width: number; height: number } | null;
  titles: ReadonlyMap<string, FlatLayoutWireTitle>;
  compactTitles?: ReadonlyMap<string, FlatLayoutWireTitle>;
  capDiscPx: number;
  hubPx: number;
}

export interface FlatLayoutWirePins {
  positions: ReadonlyMap<string, FlatLayoutWirePoint>;
  seeds: ReadonlyMap<string, FlatLayoutWirePoint>;
  compactTitles: boolean;
  fittedAt?: FlatLayoutWireFittedScales | null;
  /** The boxes of the names on the map beside its titles, which what is new stays off. */
  names: readonly { minX: number; minY: number; maxX: number; maxY: number }[];
}

/** How a Flat map is laid out, whatever its graph. */
export interface FlatLayoutSettings {
  tokens: FlatLayoutWireTokens;
  frame: FlatLayoutWireFrame | null;
  pins: FlatLayoutWirePins | null;
}

export interface FlatLayoutReplyItem {
  /** `null` for the domain's direct item. */
  id: string | null;
  x: number;
  y: number;
  elementIds: string[];
}

export interface FlatLayoutReplyCluster {
  domainId: string;
  footprint: number;
  items: FlatLayoutReplyItem[];
}

export interface FlatLayoutReply {
  requestNumber: number;
  /** `seeded`: the layout failed and every concept is at its starting place; never remembered as pins. */
  outcome: 'settled' | 'seeded';
  durationUs: number;
  compactTitles: boolean;
  fittedAt: FlatLayoutWireFittedScales | null;
  extent: { minX: number; minY: number; maxX: number; maxY: number };
  /** In the order the layout placed them. */
  positions: Map<string, FlatLayoutWirePoint>;
  clusters: FlatLayoutReplyCluster[];
  orphanIds: string[];
  /** The domains without room for what is new in them. */
  crowded: string[];
}

/** UTF-16 code-unit order, the order Rust writes map entries in (`by_id`). */
function sortedEntries<V>(map: ReadonlyMap<string, V>): [string, V][] {
  return [...map].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Writes a Flat request's own part. Map entries go in id order, so equal settings over the same
 * concepts give equal bytes. O(map entries · log).
 */
export function writeFlatSettings(conceptPlaces: ReadonlyMap<string, number>, { tokens, frame, pins }: FlatLayoutSettings): ViewPart {
  return writeViewPart(conceptPlaces, (out, place) => {
    const titles = (map: ReadonlyMap<string, FlatLayoutWireTitle>) => {
      const entries = sortedEntries(map);
      out.u32(entries.length);
      for (const [id, title] of entries) {
        out.u32(place(id));
        out.f64(title.halfWidthPx);
        out.f64(title.topPx);
        out.f64(title.bottomPx);
      }
    };
    const points = (map: ReadonlyMap<string, FlatLayoutWirePoint>) => {
      const entries = sortedEntries(map);
      out.u32(entries.length);
      for (const [id, point] of entries) {
        out.u32(place(id));
        out.f64(point.x);
        out.f64(point.y);
      }
    };
    for (const key of TOKEN_ORDER) out.f64(tokens[key]);
    out.flag(frame !== null);
    if (frame) {
      out.flag(frame.areaPx !== null);
      if (frame.areaPx) {
        out.f64(frame.areaPx.width);
        out.f64(frame.areaPx.height);
      }
      out.f64(frame.capDiscPx);
      out.f64(frame.hubPx);
      titles(frame.titles);
      out.flag(frame.compactTitles !== undefined);
      if (frame.compactTitles) titles(frame.compactTitles);
    }
    out.flag(pins !== null);
    if (pins) {
      points(pins.positions);
      points(pins.seeds);
      out.flag(pins.compactTitles);
      writeFitted(out, pins.fittedAt ?? null);
      out.u32(pins.names.length);
      for (const box of pins.names) for (const side of [box.minX, box.minY, box.maxX, box.maxY]) out.f64(side);
    }
  });
}

function writeFitted(out: RequestWriter, fitted: FlatLayoutWireFittedScales | null): void {
  out.flag(fitted !== null);
  if (!fitted) return;
  out.f64(fitted.worldPerPx);
  out.f64(fitted.memberWorldPerPx);
  for (const side of [fitted.areaWidthPx, fitted.areaHeightPx]) {
    out.flag(side !== undefined);
    if (side !== undefined) out.f64(side);
  }
}

const OUTCOMES = ['settled', 'seeded'] as const;

/**
 * Reads a reply against the request's ids, its concepts and then those its part names beside them;
 * throws on bytes that are not one. O(bytes).
 */
export function decodeFlatLayoutReply(bytes: Uint8Array, ids: readonly string[]): FlatLayoutReply {
  const read = new ReplyReader(bytes);
  const idAt = (position: number) => ids[position] ?? read.refuse('an id is outside the string table');
  const id = () => idAt(read.u32());
  const list = <Entry>(entryBytes: number, entry: () => Entry): Entry[] => Array.from({ length: read.count(entryBytes) }, entry);
  if (read.u8() !== FLAT_VIEW) read.refuse('another wire version');
  const requestNumber = read.u32();
  const outcome = OUTCOMES[read.u8()] ?? read.refuse('an outcome the format does not name');
  const durationUs = read.u32();
  const compactTitles = read.flag();
  let fittedAt: FlatLayoutWireFittedScales | null = null;
  if (read.flag()) {
    const worldPerPx = read.f64();
    const memberWorldPerPx = read.f64();
    const areaWidthPx = read.flag() ? read.f64() : undefined;
    const areaHeightPx = read.flag() ? read.f64() : undefined;
    fittedAt = { worldPerPx, memberWorldPerPx, areaWidthPx, areaHeightPx };
  }
  const extent = { minX: read.f64(), minY: read.f64(), maxX: read.f64(), maxY: read.f64() };
  const positions = new Map(list(12, () => [id(), { x: read.f32(), y: read.f32() }] as const));
  const clusters = list(16, (): FlatLayoutReplyCluster => ({
    domainId: id(),
    footprint: read.f64(),
    items: list(16, (): FlatLayoutReplyItem => {
      const position = read.u32();
      return { id: position === DIRECT_ITEM ? null : idAt(position), x: read.f32(), y: read.f32(), elementIds: list(4, id) };
    }),
  }));
  const orphanIds = list(4, id);
  const crowded = list(4, id);
  read.end();
  return { requestNumber, outcome, durationUs, compactTitles, fittedAt, extent, positions, clusters, orphanIds, crowded };
}
