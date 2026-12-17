import { kindByte, projectLists, projectTexts } from './encode-snapshot';
import type { Splice } from './list-splices';
import { SNAPSHOT_CHANGE_VERSION, type NodeKind, type OpenVaultIdentity, type ProjectCard } from './open-vault-protocol';

/** One concept as a change carries it. */
export interface ConceptRow {
  kind: NodeKind;
  id: string;
  /** Every name search matches, the title first. */
  names: readonly string[];
  summary: string;
  /** Positions among the project ids sent since the last whole snapshot, then the change's own. */
  projects: readonly number[];
}

export interface DocumentRow {
  kind: NodeKind;
  slug: string;
  path: string;
  /** The title first, then every `display_<locale>` value. */
  names: readonly string[];
  /** What the documents palette ranks besides the names. */
  summary: string;
  tags: readonly string[];
}

/** What one revision changes of the one before it. */
export interface GraphSnapshotChange {
  /** The project ids its concepts name that Rust was not sent yet. */
  projectIds: readonly string[];
  concepts: readonly Splice<ConceptRow>[];
  documents: readonly Splice<DocumentRow>[];
  projects: readonly Splice<ProjectCard>[];
}

/**
 * Writes the revision after `base` as the bytes `name_match::wire` reads as a change
 * (`src-tauri/crates/name-match/src/wire/change.rs` states the format). O(bytes of the change).
 */
export function encodeOpenVaultChange(base: OpenVaultIdentity, change: GraphSnapshotChange): Uint8Array {
  const writer = new ByteWriter();
  writer.u8(SNAPSHOT_CHANGE_VERSION);
  writer.u32(base.openId);
  writer.u32(base.revision);
  writer.u32(change.projectIds.length);
  for (const splices of [change.concepts, change.documents, change.projects]) {
    writer.u32(splices.length);
    for (const { position, removed, rows } of splices) {
      writer.u32(position);
      writer.u32(removed);
      writer.u32(rows.length);
    }
  }
  for (const id of change.projectIds) writer.text(id);
  for (const { rows } of change.concepts) {
    for (const row of rows) {
      writer.u8(kindByte(row.kind));
      writer.text(row.id);
      writer.texts(row.names);
      writer.text(row.summary);
      writer.u32(row.projects.length);
      for (const project of row.projects) writer.u32(project);
    }
  }
  for (const { rows } of change.documents) {
    for (const row of rows) {
      writer.u8(kindByte(row.kind));
      writer.text(row.slug);
      writer.text(row.path);
      writer.texts(row.names);
      writer.text(row.summary);
      writer.texts(row.tags);
    }
  }
  for (const { rows } of change.projects) {
    for (const project of rows) {
      projectTexts(project).forEach((text) => writer.text(text));
      projectLists(project).forEach((texts) => writer.texts(texts));
      writer.f64(project.updatedAtMs ?? Number.NaN);
      writer.u8(project.isHub ? 1 : 0);
    }
  }
  return writer.written();
}

/** Little-endian bytes that grow as they are written: a change's length is not known ahead. */
class ByteWriter {
  private readonly encoder = new TextEncoder();
  private bytes = new Uint8Array(1024);
  private view = new DataView(this.bytes.buffer);
  private length = 0;

  u8(value: number): void {
    const at = this.next(1);
    this.view.setUint8(at, value);
  }

  u32(value: number): void {
    const at = this.next(4);
    this.view.setUint32(at, value, true);
  }

  f64(value: number): void {
    const at = this.next(8);
    this.view.setFloat64(at, value, true);
  }

  text(value: string): void {
    const encoded = this.encoder.encode(value);
    this.u32(encoded.length);
    const at = this.next(encoded.length);
    this.bytes.set(encoded, at);
  }

  texts(values: readonly string[]): void {
    this.u32(values.length);
    for (const value of values) this.text(value);
  }

  written(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }

  /** Where the next `count` bytes go, with room for them: `bytes` and `view` may be new ones after it. */
  private next(count: number): number {
    const at = this.length;
    this.length += count;
    if (this.length > this.bytes.length) {
      const grown = new Uint8Array(Math.max(this.length, 2 * this.bytes.length));
      grown.set(this.bytes);
      this.bytes = grown;
      this.view = new DataView(grown.buffer);
    }
    return at;
  }
}
