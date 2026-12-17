/**
 * What the hex board's and the tree's requests share, and the reader of both replies. Rust states
 * the format in `src-tauri/crates/map-layout/src/wire/graph.rs`. Ids cross as places in a string
 * table and a reply names a concept by its place in the concept list. A column is copied whole, so
 * it needs a little-endian machine, as every one the app runs on is.
 */

export type LayoutConceptKind = 'project' | 'domain' | 'capability' | 'element';

export interface LayoutConcept {
  id: string;
  kind: LayoutConceptKind;
}

export interface LayoutRelation {
  source: string;
  target: string;
  /** `belongs_to` states containment from the child's side. */
  kind: 'contains' | 'depends';
  relationType: string;
}

export interface LayoutGraph {
  concepts: readonly LayoutConcept[];
  relations: readonly LayoutRelation[];
}

/** Bytes 0 to 4 of a request: the view and the number, the only ones two askings of one picture differ in. */
const KEY_FROM = 5;
const NUMBER_AT = 1;

/** A request without its number, which the client writes as it sends. */
export interface EncodedRequest {
  bytes: Uint8Array<ArrayBuffer>;
  ids: readonly string[];
}

export function numberRequest({ bytes }: EncodedRequest, number: number): void {
  new DataView(bytes.buffer).setUint32(NUMBER_AT, number, true);
}

/** What decides a request's picture: two requests with equal keys get the same layout. O(1). */
export function requestKey({ bytes }: EncodedRequest): Uint8Array {
  return bytes.subarray(KEY_FROM);
}

const KIND_BYTE: Readonly<Record<LayoutConceptKind, number>> = { project: 0, domain: 1, capability: 2, element: 3 };

const CONTAINS = 0;
const BELONGS_TO = 1;
const DEPENDS_ON = 2;

/** The relation's byte, or `null` for one no layout reads. */
function relationByte({ kind, relationType }: LayoutRelation): number | null {
  if (kind === 'contains') return relationType === 'belongs_to' ? BELONGS_TO : CONTAINS;
  return relationType === 'depends_on' ? DEPENDS_ON : null;
}

/** What one view writes after the shared part: its length, and the ids it names beyond the concepts'. */
export interface RequestTail {
  byteLength: number;
  ids: readonly string[];
  write: (view: DataView, at: number, placeOf: (id: string) => number) => void;
}

/**
 * Writes one view's request. A relation with an end that is no concept is left out: no layout reads
 * it. Throws on an id holding a lone surrogate, which UTF-8 cannot carry. O(bytes).
 */
export function encodeGraphRequest(view: number, { concepts, relations }: LayoutGraph, tail?: RequestTail): EncodedRequest {
  const places = new Map<string, number>();
  const ids: string[] = [];
  const name = (id: string) => {
    if (places.has(id)) return;
    if (!id.isWellFormed()) throw new Error('layout request: an id holds a lone surrogate, which UTF-8 cannot carry');
    places.set(id, ids.length);
    ids.push(id);
  };
  for (const { id } of concepts) name(id);
  const conceptIds = ids.length;
  for (const id of tail?.ids ?? []) name(id);

  const crossing: [source: number, target: number, relation: number][] = [];
  for (const relation of relations) {
    const byte = relationByte(relation);
    const source = places.get(relation.source) ?? conceptIds;
    const target = places.get(relation.target) ?? conceptIds;
    if (byte !== null && source < conceptIds && target < conceptIds) crossing.push([source, target, byte]);
  }

  const encoder = new TextEncoder();
  const texts = ids.map((id) => encoder.encode(id));
  const textBytes = texts.reduce((sum, text) => sum + 4 + text.length, 0);
  const bytes = new Uint8Array(KEY_FROM + 4 + textBytes + 4 + concepts.length * 5 + 4 + crossing.length * 9 + (tail?.byteLength ?? 0));
  const out = new DataView(bytes.buffer);
  let at = 0;
  const u8 = (value: number) => {
    out.setUint8(at, value);
    at += 1;
  };
  const u32 = (value: number) => {
    out.setUint32(at, value, true);
    at += 4;
  };
  u8(view);
  at = KEY_FROM;
  u32(texts.length);
  for (const text of texts) {
    u32(text.length);
    bytes.set(text, at);
    at += text.length;
  }
  u32(concepts.length);
  for (const { id, kind } of concepts) {
    u32(places.get(id)!);
    u8(KIND_BYTE[kind]);
  }
  u32(crossing.length);
  for (const [source, target, relation] of crossing) {
    u32(source);
    u32(target);
    u8(relation);
  }
  tail?.write(out, at, (id) => places.get(id)!);
  return { bytes, ids };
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

  f32s(length: number): Float32Array {
    return new Float32Array(this.column(length, 4));
  }

  f64s(length: number): Float64Array {
    return new Float64Array(this.column(length, 8));
  }

  /** The head both replies begin with; the number it answers. */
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
