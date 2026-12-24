/**
 * What every view of the map is drawn from, as Rust makes it of the folder (`map-model`): which
 * domain holds each capability and element, the flows between domains and their order round the
 * circle. The format is `src-tauri/crates/map-model/src/wire/mod.rs`.
 */
import { codedFailure, failureCodeOf } from '@/shared/lib/failures/failure-code';

import { requestOpenVaultLayout } from '../tauri-open-vault';
import { heldMapGraph, renamedMapGraph, type HeldMapGraph, type MapGraph } from './map-graph';
import { conceptPlaces, MODEL_VIEW, ReplyReader, sameBytes, writeMapRequest } from './map-wire';

/** One relation a concept states itself: `broader` is `is_a`, `from` sitting under `to`. */
export interface MapStatedRelation {
  from: string;
  to: string;
  kind: 'depends' | 'broader' | 'relates';
}

/** The model a reply holds; what each list says is stated on `MapModel` in `map-model/src/model.rs`. */
export interface MapModelReply {
  project: string | null;
  domains: { id: string; capabilityCount: number; elementCount: number; dependents: number; ownLinks: number; capabilities: string[]; elements: string[] }[];
  capabilities: { id: string; domain: string; needsAcross: number; usedAcross: number; elements: string[] }[];
  flows: { a: string; b: string; ab: number; ba: number }[];
  dependencies: { from: string; to: string }[];
  related: { a: string; b: string }[];
  loose: string[];
  relations: MapStatedRelation[];
  order: string[];
  /** Every project of a folder that holds several, the fullest first; empty for one or none. */
  grounds: { project: string; domains: string[]; listed: string[] }[];
  firstLeads: boolean;
}

/** The graph one answer is about. A layout of it is asked with this and never with its relations. */
export interface MapAnswered {
  graph: MapGraph;
  places: ReadonlyMap<string, number>;
  /**
   * One object for every answer that says the same of the same concepts, so a layout kept for it
   * answers the folder after a save that changed no relation.
   */
  picture: object;
}

export interface MapModelAnswer {
  reply: MapModelReply;
  about: MapAnswered;
}

const RELATION_KINDS: readonly MapStatedRelation['kind'][] = ['depends', 'broader', 'relates'];

/** Reads a model's reply over the ids of the concepts it was asked about. O(bytes). */
export function decodeMapModelReply(bytes: Uint8Array, ids: readonly string[]): MapModelReply {
  const read = new ReplyReader(bytes);
  const id = () => ids[read.u32()] ?? read.refuse('a place outside the concepts');
  const list = <Entry>(entryBytes: number, entry: () => Entry): Entry[] => Array.from({ length: read.count(entryBytes) }, entry);
  const named = () => list(4, id);
  read.head(MODEL_VIEW);
  const reply: MapModelReply = {
    project: read.flag() ? id() : null,
    domains: list(28, () => ({ id: id(), capabilityCount: read.u32(), elementCount: read.u32(), dependents: read.u32(), ownLinks: read.u32(), capabilities: named(), elements: named() })),
    capabilities: list(20, () => ({ id: id(), domain: id(), needsAcross: read.u32(), usedAcross: read.u32(), elements: named() })),
    flows: list(16, () => ({ a: id(), b: id(), ab: read.u32(), ba: read.u32() })),
    dependencies: list(8, () => ({ from: id(), to: id() })),
    related: list(8, () => ({ a: id(), b: id() })),
    loose: named(),
    relations: list(9, () => ({ from: id(), to: id(), kind: read.named(RELATION_KINDS) })),
    order: named(),
    grounds: list(12, () => ({ project: id(), domains: named(), listed: named() })),
    firstLeads: read.flag(),
  };
  read.end();
  return reply;
}

/** How long a request waits for the page to name the revision Rust moved on to: a layout's own deadline. */
const REVISION_WAIT_MS = 10_000;

/**
 * Sends a request about `graph`, written by `write` for where the graph is. The folder can move on
 * before the request is answered: once the page names these concepts at the newer revision the
 * request is written and sent again, and one whose concepts were replaced rejects with `outdated`.
 * Rejects with Rust's code otherwise.
 */
export async function sendAboutMap(
  graph: MapGraph,
  write: (held: HeldMapGraph | null) => Uint8Array,
  send: (body: Uint8Array) => Promise<Uint8Array> = requestOpenVaultLayout,
): Promise<Uint8Array> {
  for (;;) {
    const held = heldMapGraph(graph.nodes);
    let body: Uint8Array;
    try {
      body = write(held);
    } catch (error) {
      if (failureCodeOf(error) !== null) throw error;
      throw codedFailure('layout-malformed', error instanceof Error ? error.message : null);
    }
    try {
      return await (held === null ? requestOpenVaultLayout(body) : send(body));
    } catch (error) {
      const code = failureCodeOf(error);
      if (held === null || (code !== 'stale-revision' && code !== 'stale-open')) throw error;
      if (!(await renamedMapGraph(graph.nodes, held, REVISION_WAIT_MS))) throw codedFailure('outdated');
    }
  }
}

let lastHeld: { body: Uint8Array; answer: Promise<Uint8Array> } | null = null;

/**
 * Sends a model's request about the folder held, or gives the answer already asked with the same
 * bytes, which name the revision: one save hands the map several lists of the same concepts, and
 * each starts a build that asks. A refusal is forgotten, so the next ask is sent.
 */
function sendHeldModel(body: Uint8Array): Promise<Uint8Array> {
  if (lastHeld && sameBytes(lastHeld.body, body)) return lastHeld.answer;
  const asked = { body, answer: requestOpenVaultLayout(body) };
  lastHeld = asked;
  asked.answer.catch(() => {
    if (lastHeld === asked) lastHeld = null;
  });
  return asked.answer;
}

/** Where a reply's own bytes begin, after the head that names its number and its duration. */
const REPLY_HEAD_BYTES = 10;
/** Answers kept to find the one that says the same: the settled map's, a save's and a switch's. */
const KEPT_PICTURES = 4;
const pictures: KeptPicture[] = [];

interface KeptPicture {
  ids: readonly string[];
  bytes: Uint8Array;
  picture: object;
  reply: MapModelReply;
}

/** The answer kept that says the same of the same concepts, else this one, read. */
function pictureOf(ids: readonly string[], answer: Uint8Array): KeptPicture {
  const bytes = answer.subarray(REPLY_HEAD_BYTES);
  const at = pictures.findIndex((kept) => sameBytes(kept.bytes, bytes) && kept.ids.length === ids.length && kept.ids.every((id, k) => id === ids[k]));
  const kept = at < 0 ? { ids, bytes, picture: {}, reply: decodeMapModelReply(answer, ids) } : pictures.splice(at, 1)[0]!;
  pictures.push(kept);
  if (pictures.length > KEPT_PICTURES) pictures.shift();
  return kept;
}

/** Reads a model's reply as the answer about `graph`. */
export function answeredMapModel(graph: MapGraph, places: ReadonlyMap<string, number>, bytes: Uint8Array): MapModelAnswer {
  const ids = graph.nodes.map((node) => node.id);
  try {
    const { reply, picture } = pictureOf(ids, bytes);
    return { reply, about: { graph, places, picture } };
  } catch {
    throw codedFailure('layout-malformed', 'the reply is not a map model');
  }
}

/**
 * Asks Rust for the model of `graph`, or of the concepts `only` names and what joins them. Rejects
 * with Rust's code, `layout-malformed` for a reply it cannot read, `outdated` once the folder draws
 * other concepts, or `no-runtime` outside the app. O(concepts + relations) to write while the folder
 * is read, O(1) after.
 */
export async function askMapModel(graph: MapGraph, only: readonly string[] | null = null): Promise<MapModelAnswer> {
  const places = conceptPlaces(graph.nodes);
  const scope = only && only.flatMap((id) => places.get(id) ?? []);
  const bytes = await sendAboutMap(graph, (held) => writeMapRequest(MODEL_VIEW, graph, held, scope, null), sendHeldModel);
  return answeredMapModel(graph, places, bytes);
}
