/**
 * Neural's cloud as Rust lays it out. The format is
 * `src-tauri/crates/map-model/src/wire/neural.rs`, and `tests/fixtures/map-wire-cases.json` holds
 * replies both sides read.
 */
import { NEURAL_VIEW, ReplyReader, writeViewPart, type ViewPart } from './map-wire';

/** One column each, in the order the request named its concepts. */
export interface NeuralLayoutReply {
  requestNumber: number;
  xs: Float32Array;
  /** Up is positive. */
  ys: Float32Array;
  zs: Float32Array;
  /** The place of the domain whose cluster holds each concept, its own for a domain, -1 for none. */
  clusters: Int32Array;
  /** How many `depends_on` relations each concept has an end in. */
  dependencies: Int32Array;
  /** The domains' places, by their ids. */
  domains: Int32Array;
}

/** Neural asks nothing beside the graph. */
export function writeNeuralSettings(conceptPlaces: ReadonlyMap<string, number>): ViewPart {
  return writeViewPart(conceptPlaces, () => undefined);
}

/** Reads a reply against the request's ids; throws on bytes that are not one. O(bytes). */
export function decodeNeuralLayoutReply(bytes: Uint8Array, ids: readonly string[]): NeuralLayoutReply {
  const read = new ReplyReader(bytes);
  const domainPlaces = (count: number, least: number): Int32Array => {
    const places = read.places(count);
    return places.every((place) => place >= least && place < ids.length) ? places : read.refuse('a place outside the concepts');
  };
  const requestNumber = read.head(NEURAL_VIEW);
  const count = read.u32();
  if (count !== ids.length) read.refuse('a cloud of other concepts');
  const reply: NeuralLayoutReply = {
    requestNumber,
    xs: read.f32s(count),
    ys: read.f32s(count),
    zs: read.f32s(count),
    clusters: domainPlaces(count, -1),
    dependencies: read.places(count),
    domains: domainPlaces(read.count(4), 0),
  };
  read.end();
  return reply;
}
