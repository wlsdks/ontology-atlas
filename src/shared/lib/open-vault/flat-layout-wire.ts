/**
 * The bytes one Flat layout request and its reply cross in. Rust's codec and the format it states
 * are `src-tauri/crates/map-layout/src/wire/`; `tests/fixtures/flat-layout-wire-cases.json` holds
 * cases both sides must write and read byte for byte. The WebView writes requests and reads
 * replies; ids cross as positions in the request's string table, so a reply is read against it.
 */

export const FLAT_LAYOUT_WIRE_VERSION = 1;

/** The id a reply writes for a domain's item holding its elements outside any capability. */
const DIRECT_ITEM = 0xffff_ffff;

/** The 16 layout tokens, written as `f64` in this order. */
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
}

const TOKEN_ORDER: readonly (keyof FlatLayoutWireTokens)[] = [
  'capSpacing', 'domainClearance', 'clusterGap', 'hubClearance', 'aspect', 'elementPitch', 'elementHole', 'orphanPitch',
  'flowWeight', 'anchorWeight', 'anchorReach', 'domainIterations', 'capabilityIterations', 'relaxRounds', 'titleDropPx',
  'titleHalfPx',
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

export interface FlatLayoutWireModel {
  projectId: string | null;
  domains: readonly { id: string; capabilityIds: readonly string[]; directElementIds: readonly string[] }[];
  capabilities: readonly { id: string; elementIds: readonly string[] }[];
  flows: readonly { a: string; b: string; total: number }[];
  capabilityDependencies: readonly { from: string; to: string; fromDomain: string; toDomain: string }[];
  orphanIds: readonly string[];
}

export interface FlatLayoutWirePins {
  positions: ReadonlyMap<string, FlatLayoutWirePoint>;
  seeds: ReadonlyMap<string, FlatLayoutWirePoint>;
  compactTitles: boolean;
  fittedAt?: FlatLayoutWireFittedScales | null;
}

export interface FlatLayoutRequest {
  requestNumber: number;
  tokens: FlatLayoutWireTokens;
  frame: FlatLayoutWireFrame | null;
  model: FlatLayoutWireModel;
  order: readonly string[];
  pins: FlatLayoutWirePins | null;
}

/** A request's bytes and the string table they carry, which its reply is read against. */
export interface EncodedFlatLayoutRequest {
  bytes: Uint8Array;
  ids: readonly string[];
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
}

/** Bytes 0 to 4: the version and the request number, the only bytes a newer request for the same picture changes. */
const KEY_FROM = 5;

/**
 * What decides a request's picture: its bytes after the version and number. Two requests with equal keys get the
 * same layout, so a kept reply can answer the second. A view of the bytes, not a copy. O(1).
 */
export function flatLayoutRequestKey(bytes: Uint8Array): Uint8Array {
  return bytes.subarray(KEY_FROM);
}

/** UTF-16 code-unit order, the order Rust writes map entries in (`by_id`). */
function sortedEntries<V>(map: ReadonlyMap<string, V>): [string, V][] {
  return [...map].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** A little-endian writer that grows by doubling. O(bytes) amortised. */
function createWriter() {
  let bytes = new Uint8Array(1024);
  let view = new DataView(bytes.buffer);
  let at = 0;
  const room = (length: number) => {
    if (at + length <= bytes.length) return;
    let size = bytes.length * 2;
    while (size < at + length) size *= 2;
    const grown = new Uint8Array(size);
    grown.set(bytes.subarray(0, at));
    bytes = grown;
    view = new DataView(bytes.buffer);
  };
  return {
    u8(value: number) {
      room(1);
      view.setUint8(at, value);
      at += 1;
    },
    u32(value: number) {
      room(4);
      view.setUint32(at, value, true);
      at += 4;
    },
    f64(value: number) {
      room(8);
      view.setFloat64(at, value, true);
      at += 8;
    },
    raw(value: Uint8Array) {
      room(value.length);
      bytes.set(value, at);
      at += value.length;
    },
    done: () => bytes.slice(0, at),
  };
}

/**
 * Writes a request. Ids are numbered in the order first written and map entries go in id order,
 * so equal requests give equal bytes. Throws on an id holding a lone surrogate: UTF-8 cannot carry
 * it, and two such ids could reach Rust as one. O(bytes + map entries · log).
 */
export function encodeFlatLayoutRequest(request: FlatLayoutRequest): EncodedFlatLayoutRequest {
  const ids: string[] = [];
  const index = new Map<string, number>();
  const body = createWriter();
  const id = (value: string) => {
    let position = index.get(value);
    if (position === undefined) {
      if (!value.isWellFormed()) throw new Error('flat layout request: an id holds a lone surrogate, which UTF-8 cannot carry');
      position = ids.length;
      ids.push(value);
      index.set(value, position);
    }
    body.u32(position);
  };
  const idList = (list: readonly string[]) => {
    body.u32(list.length);
    for (const value of list) id(value);
  };
  const flag = (value: boolean) => body.u8(value ? 1 : 0);
  const titles = (map: ReadonlyMap<string, FlatLayoutWireTitle>) => {
    const entries = sortedEntries(map);
    body.u32(entries.length);
    for (const [key, title] of entries) {
      id(key);
      body.f64(title.halfWidthPx);
      body.f64(title.topPx);
      body.f64(title.bottomPx);
    }
  };
  const points = (map: ReadonlyMap<string, FlatLayoutWirePoint>) => {
    const entries = sortedEntries(map);
    body.u32(entries.length);
    for (const [key, point] of entries) {
      id(key);
      body.f64(point.x);
      body.f64(point.y);
    }
  };

  const { model, frame, pins } = request;
  flag(model.projectId !== null);
  if (model.projectId !== null) id(model.projectId);
  body.u32(model.domains.length);
  for (const domain of model.domains) {
    id(domain.id);
    idList(domain.capabilityIds);
    idList(domain.directElementIds);
  }
  body.u32(model.capabilities.length);
  for (const capability of model.capabilities) {
    id(capability.id);
    idList(capability.elementIds);
  }
  idList(request.order);
  body.u32(model.flows.length);
  for (const flow of model.flows) {
    id(flow.a);
    id(flow.b);
    body.f64(flow.total);
  }
  body.u32(model.capabilityDependencies.length);
  for (const dependency of model.capabilityDependencies) {
    id(dependency.from);
    id(dependency.to);
    id(dependency.fromDomain);
    id(dependency.toDomain);
  }
  idList(model.orphanIds);
  if (frame) {
    titles(frame.titles);
    flag(frame.compactTitles !== undefined);
    if (frame.compactTitles) titles(frame.compactTitles);
  }
  flag(pins !== null);
  if (pins) {
    points(pins.positions);
    points(pins.seeds);
    flag(pins.compactTitles);
    writeFitted(body, pins.fittedAt ?? null);
  }

  const out = createWriter();
  out.u8(FLAT_LAYOUT_WIRE_VERSION);
  out.u32(request.requestNumber);
  for (const key of TOKEN_ORDER) out.f64(request.tokens[key]);
  out.u8(frame ? 1 : 0);
  if (frame) {
    out.u8(frame.areaPx ? 1 : 0);
    if (frame.areaPx) {
      out.f64(frame.areaPx.width);
      out.f64(frame.areaPx.height);
    }
    out.f64(frame.capDiscPx);
    out.f64(frame.hubPx);
  }
  const encoder = new TextEncoder();
  out.u32(ids.length);
  for (const value of ids) {
    const encoded = encoder.encode(value);
    out.u32(encoded.length);
    out.raw(encoded);
  }
  out.raw(body.done());
  return { bytes: out.done(), ids };
}

function writeFitted(out: ReturnType<typeof createWriter>, fitted: FlatLayoutWireFittedScales | null) {
  out.u8(fitted ? 1 : 0);
  if (!fitted) return;
  out.f64(fitted.worldPerPx);
  out.f64(fitted.memberWorldPerPx);
  for (const side of [fitted.areaWidthPx, fitted.areaHeightPx]) {
    out.u8(side === undefined ? 0 : 1);
    if (side !== undefined) out.f64(side);
  }
}

/** Reads a reply against the string table of the request it answers; throws on bytes that are not one. O(bytes). */
export function decodeFlatLayoutReply(bytes: Uint8Array, ids: readonly string[]): FlatLayoutReply {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const refuse = (reason: string): never => {
    throw new Error(`flat layout reply: ${reason} at byte ${at}`);
  };
  const take = (length: number) => {
    if (at + length > bytes.length) refuse('the body ends early');
    const from = at;
    at += length;
    return from;
  };
  const u8 = () => view.getUint8(take(1));
  const u32 = () => view.getUint32(take(4), true);
  const flag = () => {
    const value = u8();
    if (value > 1) refuse('a flag is neither 0 nor 1');
    return value === 1;
  };
  const finite = (value: number) => (Number.isFinite(value) ? value : refuse('a number is not finite'));
  const f64 = () => finite(view.getFloat64(take(8), true));
  const f32 = () => finite(view.getFloat32(take(4), true));
  const count = (entryBytes: number) => {
    const value = u32();
    if (value * entryBytes > bytes.length - at) refuse('a count is larger than the bytes left');
    return value;
  };
  const idAt = (position: number) => (position < ids.length ? ids[position]! : refuse('an id is outside the string table'));
  const id = () => idAt(u32());
  const idList = () => {
    const length = count(4);
    const list: string[] = [];
    for (let k = 0; k < length; k += 1) list.push(id());
    return list;
  };

  if (u8() !== FLAT_LAYOUT_WIRE_VERSION) refuse('another wire version');
  const requestNumber = u32();
  const outcomeByte = u8();
  if (outcomeByte > 1) refuse('an outcome the format does not name');
  const outcome = outcomeByte === 0 ? 'settled' : 'seeded';
  const durationUs = u32();
  const compactTitles = flag();
  let fittedAt: FlatLayoutWireFittedScales | null = null;
  if (flag()) {
    const worldPerPx = f64();
    const memberWorldPerPx = f64();
    const areaWidthPx = flag() ? f64() : undefined;
    const areaHeightPx = flag() ? f64() : undefined;
    fittedAt = { worldPerPx, memberWorldPerPx, areaWidthPx, areaHeightPx };
  }
  const extent = { minX: f64(), minY: f64(), maxX: f64(), maxY: f64() };
  const positionCount = count(12);
  const positions = new Map<string, FlatLayoutWirePoint>();
  for (let k = 0; k < positionCount; k += 1) {
    const key = id();
    positions.set(key, { x: f32(), y: f32() });
  }
  const clusterCount = count(16);
  const clusters: FlatLayoutReplyCluster[] = [];
  for (let c = 0; c < clusterCount; c += 1) {
    const domainId = id();
    const footprint = f64();
    const itemCount = count(16);
    const items: FlatLayoutReplyItem[] = [];
    for (let k = 0; k < itemCount; k += 1) {
      const position = u32();
      const itemId = position === DIRECT_ITEM ? null : idAt(position);
      items.push({ id: itemId, x: f32(), y: f32(), elementIds: idList() });
    }
    clusters.push({ domainId, footprint, items });
  }
  const orphanIds = idList();
  if (at !== bytes.length) refuse('bytes follow the end');
  return { requestNumber, outcome, durationUs, compactTitles, fittedAt, extent, positions, clusters, orphanIds };
}
