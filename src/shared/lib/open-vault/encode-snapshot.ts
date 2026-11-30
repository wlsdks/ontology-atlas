import {
  NODE_KINDS,
  RELATION_KINDS,
  SNAPSHOT_FORMAT_VERSION,
  type GraphSnapshot,
  type NodeKind,
  type RelationKind,
} from './open-vault-protocol';

/**
 * Writes one revision's graph as the bytes `src-tauri/src/open_vault/snapshot.rs` reads; that
 * file states the format. One pass, O(bytes): strings are encoded once, then copied into one
 * buffer of the exact length. `openId` 0 asks Rust for a new open.
 */
export function encodeOpenVaultSnapshot(openId: number, snapshot: GraphSnapshot): Uint8Array {
  const nodeCount = snapshot.nodeKinds.length;
  const relationCount = snapshot.relationKinds.length;
  const encoder = new TextEncoder();
  const strings: Uint8Array[] = [];
  const text = (value: string) => {
    const bytes = encoder.encode(value);
    strings.push(bytes);
    return 4 + bytes.length;
  };

  let length = 1 + 4 * 4 + nodeCount + relationCount + relationCount * 8;
  for (const project of snapshot.projectIds) length += text(project);
  for (let node = 0; node < nodeCount; node += 1) {
    length += text(snapshot.nodeIds[node] ?? '');
    const names = snapshot.nodeNames[node] ?? [];
    length += 4;
    for (const name of names) length += text(name);
    length += text(snapshot.nodeSummaries[node] ?? '');
    length += 4 + 4 * (snapshot.nodeProjects[node]?.length ?? 0);
  }

  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  let at = 0;
  const u8 = (value: number) => {
    view.setUint8(at, value);
    at += 1;
  };
  const u32 = (value: number) => {
    view.setUint32(at, value, true);
    at += 4;
  };
  let nextString = 0;
  const string = () => {
    const encoded = strings[nextString] ?? new Uint8Array();
    nextString += 1;
    u32(encoded.length);
    bytes.set(encoded, at);
    at += encoded.length;
  };

  u8(SNAPSHOT_FORMAT_VERSION);
  u32(openId);
  u32(nodeCount);
  u32(relationCount);
  u32(snapshot.projectIds.length);
  for (const kind of snapshot.nodeKinds) u8(kindByte(NODE_KIND_BYTES, kind));
  for (const kind of snapshot.relationKinds) u8(kindByte(RELATION_KIND_BYTES, kind));
  for (let relation = 0; relation < relationCount; relation += 1) {
    u32(snapshot.relationFrom[relation] ?? 0);
    u32(snapshot.relationTo[relation] ?? 0);
  }
  for (let project = 0; project < snapshot.projectIds.length; project += 1) string();
  for (let node = 0; node < nodeCount; node += 1) {
    string();
    const names = snapshot.nodeNames[node] ?? [];
    u32(names.length);
    for (let name = 0; name < names.length; name += 1) string();
    string();
    const projects = snapshot.nodeProjects[node] ?? [];
    u32(projects.length);
    for (const project of projects) u32(project);
  }
  return bytes;
}

const NODE_KIND_BYTES = new Map<NodeKind, number>(NODE_KINDS.map((kind, byte) => [kind, byte]));
const RELATION_KIND_BYTES = new Map<RelationKind, number>(RELATION_KINDS.map((kind, byte) => [kind, byte]));

function kindByte<K>(bytes: ReadonlyMap<K, number>, kind: K): number {
  const byte = bytes.get(kind);
  if (byte === undefined) throw new Error(`open vault snapshot: unknown kind ${String(kind)}`);
  return byte;
}
