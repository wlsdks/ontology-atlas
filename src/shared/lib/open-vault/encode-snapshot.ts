import { NODE_KINDS, SNAPSHOT_FORMAT_VERSION, type GraphSnapshot, type NodeKind } from './open-vault-protocol';

/**
 * Writes one revision's names as the bytes `name_match::wire` reads
 * (`src-tauri/crates/name-match/src/wire/snapshot.rs` states the format). One pass, O(bytes):
 * strings are encoded once, then copied into one buffer of the exact length. `openId` 0 asks Rust
 * for a new open.
 */
export function encodeOpenVaultSnapshot(openId: number, snapshot: GraphSnapshot): Uint8Array {
  const nodeCount = snapshot.nodeKinds.length;
  const documentCount = snapshot.documentSlugs.length;
  const encoder = new TextEncoder();
  const strings: Uint8Array[] = [];
  const text = (value: string) => {
    const bytes = encoder.encode(value);
    strings.push(bytes);
    return 4 + bytes.length;
  };
  const texts = (values: readonly string[]) => values.reduce((length, value) => length + text(value), 4);

  let length = 1 + 4 * 4 + nodeCount;
  for (const project of snapshot.projectIds) length += text(project);
  for (let node = 0; node < nodeCount; node += 1) {
    length += text(snapshot.nodeIds[node] ?? '');
    length += texts(snapshot.nodeNames[node] ?? []);
    length += text(snapshot.nodeSummaries[node] ?? '');
    length += 4 + 4 * (snapshot.nodeProjects[node]?.length ?? 0);
  }
  for (let document = 0; document < documentCount; document += 1) {
    length += text(snapshot.documentSlugs[document] ?? '');
    length += text(snapshot.documentPaths[document] ?? '');
    length += texts(snapshot.documentNames[document] ?? []);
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
  const stringList = (count: number) => {
    u32(count);
    for (let item = 0; item < count; item += 1) string();
  };

  u8(SNAPSHOT_FORMAT_VERSION);
  u32(openId);
  u32(nodeCount);
  u32(snapshot.projectIds.length);
  u32(documentCount);
  for (const kind of snapshot.nodeKinds) u8(kindByte(kind));
  for (let project = 0; project < snapshot.projectIds.length; project += 1) string();
  for (let node = 0; node < nodeCount; node += 1) {
    string();
    stringList(snapshot.nodeNames[node]?.length ?? 0);
    string();
    const projects = snapshot.nodeProjects[node] ?? [];
    u32(projects.length);
    for (const project of projects) u32(project);
  }
  for (let document = 0; document < documentCount; document += 1) {
    string();
    string();
    stringList(snapshot.documentNames[document]?.length ?? 0);
  }
  return bytes;
}

const NODE_KIND_BYTES = new Map<NodeKind, number>(NODE_KINDS.map((kind, byte) => [kind, byte]));

function kindByte(kind: NodeKind): number {
  const byte = NODE_KIND_BYTES.get(kind);
  if (byte === undefined) throw new Error(`open vault snapshot: unknown kind ${String(kind)}`);
  return byte;
}
