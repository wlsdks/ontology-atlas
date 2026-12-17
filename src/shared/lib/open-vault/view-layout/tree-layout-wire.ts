/** One tree request and its reply; the format is `src-tauri/crates/map-layout/src/wire/tree.rs`. */
import { encodeGraphRequest, ReplyReader, type EncodedRequest, type LayoutGraph } from './graph-wire';

const TREE_VIEW = 3;

export type TreeReplyNodeKind = 'project' | 'domain' | 'capability' | 'element' | 'fork';

/** Columns over the nodes in preorder; a place that names nothing is -1. */
export interface TreeLayoutReply {
  requestNumber: number;
  looseRoot: number;
  /** The sphere round the tree: the height of its centre on the trunk's axis, and its radius. */
  centreHeight: number;
  radius: number;
  kinds: TreeReplyNodeKind[];
  /** Places in the request's concepts. */
  concept: Int32Array;
  parent: Int32Array;
  subtreeEnd: Int32Array;
  concepts: Int32Array;
  capabilities: Int32Array;
  elements: Int32Array;
  needsStart: Int32Array;
  needs: Int32Array;
  usedByStart: Int32Array;
  usedBy: Int32Array;
  /** 3 a node. */
  position: Float32Array;
  /** 6 a node. */
  control: Float32Array;
  widthStart: Float32Array;
  widthEnd: Float32Array;
  /** 4 a node. */
  bound: Float32Array;
  childPitch: Float32Array;
  reach: Float32Array;
}

const NODE_KINDS: readonly TreeReplyNodeKind[] = ['project', 'domain', 'capability', 'element', 'fork'];

export function encodeTreeLayoutRequest(graph: LayoutGraph): EncodedRequest {
  return encodeGraphRequest(TREE_VIEW, graph);
}

/** Reads a reply; throws on bytes that are not one. O(bytes), one copy a column. */
export function decodeTreeLayoutReply(bytes: Uint8Array): TreeLayoutReply {
  const read = new ReplyReader(bytes);
  const requestNumber = read.head(TREE_VIEW);
  const count = read.u32();
  const looseRoot = read.i32();
  const relations = read.u32();
  const reply = {
    requestNumber,
    looseRoot,
    centreHeight: read.f64(),
    radius: read.f64(),
    concept: read.places(count),
    parent: read.places(count),
    subtreeEnd: read.places(count),
    concepts: read.places(count),
    capabilities: read.places(count),
    elements: read.places(count),
    needsStart: read.places(count + 1),
    needs: read.places(relations),
    usedByStart: read.places(count + 1),
    usedBy: read.places(relations),
    position: read.f32s(count * 3),
    control: read.f32s(count * 6),
    widthStart: read.f32s(count),
    widthEnd: read.f32s(count),
    bound: read.f32s(count * 4),
    childPitch: read.f32s(count),
    reach: read.f32s(count),
    kinds: Array.from({ length: count }, () => read.named(NODE_KINDS)),
  };
  read.end();
  return reply;
}
