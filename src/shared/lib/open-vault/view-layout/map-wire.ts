/**
 * What every map request begins with, and the reader of every reply. Rust states the format in
 * `src-tauri/crates/map-model/src/wire/mod.rs`; `tests/fixtures/map-wire-cases.json` holds cases
 * both sides write and read byte for byte. Little-endian; a column is copied whole, so reading one
 * needs a little-endian machine, as every one the app runs on is.
 */
import type { HeldMapGraph, MapConceptKind, MapGraph } from './map-graph';

export const FLAT_VIEW = 12;
export const HEX_VIEW = 5;
export const MODEL_VIEW = 10;
export const NEURAL_VIEW = 7;
export const BRANCH_VIEW = 11;

const HELD = 0;
const CARRIED = 1;

/** Bytes 1 to 4 of a request hold its number, which the client writes as it sends. */
const NUMBER_AT = 1;

const KIND_BYTE: Readonly<Record<MapConceptKind, number>> = { project: 0, domain: 1, capability: 2, element: 3 };

const CONTAINS = 0;
const DESCRIBES = 2;
const RELATION_BYTE: Readonly<Partial<Record<string, number>>> = { contains: CONTAINS, depends_on: 1, describes: DESCRIBES, related_to: 3, is_a: 4 };
/** A containment whose concept another one holds. */
const LISTS = 5;

/** A little-endian writer that grows by doubling. O(bytes) amortised. */
export class RequestWriter {
  private bytes = new Uint8Array(1024);
  private view = new DataView(this.bytes.buffer);
  private at = 0;
  private readonly encoder = new TextEncoder();

  /** Where the next `length` bytes go. It may replace the buffer, so it is called before `view` is read. */
  private room(length: number): number {
    const from = this.at;
    this.at += length;
    if (this.at > this.bytes.length) {
      let size = this.bytes.length * 2;
      while (size < this.at) size *= 2;
      const grown = new Uint8Array(size);
      grown.set(this.bytes.subarray(0, from));
      this.bytes = grown;
      this.view = new DataView(grown.buffer);
    }
    return from;
  }

  u8(value: number): void {
    const at = this.room(1);
    this.view.setUint8(at, value);
  }

  flag(value: boolean): void {
    this.u8(value ? 1 : 0);
  }

  u32(value: number): void {
    const at = this.room(4);
    this.view.setUint32(at, value, true);
  }

  i32(value: number): void {
    const at = this.room(4);
    this.view.setInt32(at, value, true);
  }

  f64(value: number): void {
    const at = this.room(8);
    this.view.setFloat64(at, value, true);
  }

  raw(value: Uint8Array): void {
    const at = this.room(value.length);
    this.bytes.set(value, at);
  }

  /** Throws on a lone surrogate: UTF-8 cannot carry it, and two such ids could reach Rust as one. */
  string(value: string): void {
    if (!value.isWellFormed()) throw new Error('map request: a string holds a lone surrogate, which UTF-8 cannot carry');
    const encoded = this.encoder.encode(value);
    this.u32(encoded.length);
    this.raw(encoded);
  }

  done(): Uint8Array<ArrayBuffer> {
    return this.bytes.slice(0, this.at);
  }
}

/** A view's own part of a request: its bytes, and the ids it names beside the concepts, after them. */
export interface ViewPart {
  bytes: Uint8Array;
  beside: readonly string[];
}

/**
 * Writes a view's part over the places of `conceptPlaces`: `place` gives a concept's, and an id that
 * is none the next one after them. O(part).
 */
export function writeViewPart(
  conceptPlaces: ReadonlyMap<string, number>,
  write: (out: RequestWriter, place: (id: string) => number) => void,
): ViewPart {
  const out = new RequestWriter();
  const beside = new Map<string, number>();
  write(out, (id) => {
    const known = conceptPlaces.get(id) ?? beside.get(id);
    if (known !== undefined) return known;
    const next = conceptPlaces.size + beside.size;
    beside.set(id, next);
    return next;
  });
  return { bytes: out.done(), beside: [...beside.keys()] };
}

/**
 * A request about `graph`: the folder at `held`, or with `null` the graph itself. `only` are the
 * places of the concepts the model is made of, every one when `null`; the model's request has no
 * part. A relation with an end the map does not draw is left out. O(request bytes).
 */
export function writeMapRequest(
  view: number,
  graph: MapGraph,
  held: HeldMapGraph | null,
  only: readonly number[] | null,
  part: ViewPart | null,
): Uint8Array<ArrayBuffer> {
  const out = new RequestWriter();
  out.u8(view);
  out.u32(0);
  if (held) {
    out.u8(HELD);
    out.u32(held.openId);
    out.u32(held.revision);
    out.string(held.language);
    out.u32(graph.nodes.length);
  } else {
    out.u8(CARRIED);
    writeGraph(out, graph);
  }
  out.flag(only !== null);
  if (only) {
    out.u32(only.length);
    for (const place of only) out.u32(place);
  }
  if (part) {
    out.u32(part.beside.length);
    for (const id of part.beside) out.string(id);
    out.raw(part.bytes);
  }
  return out.done();
}

function writeGraph(out: RequestWriter, { nodes, edges }: MapGraph): void {
  const places = conceptPlaces(nodes);
  out.u32(nodes.length);
  for (const { id, label, kind } of nodes) {
    out.string(id);
    out.string(label);
    out.u8(KIND_BYTE[kind]);
  }
  const crossing: [from: number, to: number, relation: number][] = [];
  for (const { source, target, relationType, listedOnly } of edges) {
    const from = places.get(source);
    const to = places.get(target);
    if (from === undefined || to === undefined) continue;
    // `belongs_to` states containment from the child's side, which Rust reads from the parent's.
    if (relationType === 'belongs_to') crossing.push([to, from, CONTAINS]);
    else if (listedOnly) crossing.push([from, to, LISTS]);
    // A type the map has no reading for is drawn as a stated dependency, as `describes` is.
    else crossing.push([from, to, RELATION_BYTE[relationType] ?? DESCRIBES]);
  }
  out.u32(crossing.length);
  for (const [from, to, relation] of crossing) {
    out.u32(from);
    out.u32(to);
    out.u8(relation);
  }
}

/** Each concept's place by its id. O(concepts). */
export function conceptPlaces(nodes: MapGraph['nodes']): ReadonlyMap<string, number> {
  return new Map(nodes.map((node, place) => [node.id, place] as const));
}

export function numberRequest(bytes: Uint8Array, number: number): void {
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(NUMBER_AT, number, true);
}

/** Equal bytes, compared from the length down. O(bytes) at worst. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let at = 0; at < a.length; at += 1) if (a[at] !== b[at]) return false;
  return true;
}

/**
 * Reads a reply front to back; every read throws past the end, and a count past the bytes left. A
 * place that names nothing (`NONE` in Rust) reads as -1.
 */
export class ReplyReader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private at = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  refuse(reason: string): never {
    throw new Error(`layout reply: ${reason} at byte ${this.at}`);
  }

  private take(length: number): number {
    if (this.at + length > this.bytes.length) this.refuse('the body ends early');
    const from = this.at;
    this.at += length;
    return from;
  }

  u8(): number {
    return this.view.getUint8(this.take(1));
  }

  u32(): number {
    return this.view.getUint32(this.take(4), true);
  }

  i32(): number {
    return this.view.getInt32(this.take(4), true);
  }

  f32(): number {
    const value = this.view.getFloat32(this.take(4), true);
    return Number.isFinite(value) ? value : this.refuse('a number is not finite');
  }

  f64(): number {
    const value = this.view.getFloat64(this.take(8), true);
    return Number.isFinite(value) ? value : this.refuse('a number is not finite');
  }

  flag(): boolean {
    const value = this.u8();
    return value > 1 ? this.refuse('a flag is neither 0 nor 1') : value === 1;
  }

  count(entryBytes: number): number {
    const value = this.u32();
    return value * entryBytes > this.bytes.length - this.at ? this.refuse('a count is larger than the bytes left') : value;
  }

  /** One of `names`, by its byte. */
  named<Name>(names: readonly Name[]): Name {
    return names[this.u8()] ?? this.refuse('a byte the format does not name');
  }

  bytesOf(length: number): Uint8Array {
    const from = this.take(length);
    return this.bytes.slice(from, from + length);
  }

  private column(length: number, entryBytes: number): ArrayBuffer {
    const from = this.take(length * entryBytes);
    return this.bytes.slice(from, from + length * entryBytes).buffer as ArrayBuffer;
  }

  /** `u32` entries; `NONE` reads as -1. */
  places(length: number): Int32Array {
    return new Int32Array(this.column(length, 4));
  }

  f64s(length: number): Float64Array {
    return new Float64Array(this.column(length, 8));
  }

  f32s(length: number): Float32Array {
    const values = new Float32Array(this.column(length, 4));
    return values.every(Number.isFinite) ? values : this.refuse('a number is not finite');
  }

  /** The head of every reply but the Flat one, whose sixth byte is its outcome; the number it answers. */
  head(view: number): number {
    if (this.u8() !== view) this.refuse('another view');
    const number = this.u32();
    if (this.u8() !== 0) this.refuse('an outcome the format does not name');
    this.take(4);
    return number;
  }

  end(): void {
    if (this.at !== this.bytes.length) this.refuse('bytes follow the end');
  }
}
