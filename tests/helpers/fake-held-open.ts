import { vi } from 'vitest';

import type { VaultManifest } from '@/entities/docs-vault';
import { EMPTY_HELD_LISTS } from '@/entities/vault-session/model/held-folder/held-lists';
import type { HeldFolderState, HeldOpenListener, HeldSource } from '@/entities/vault-session/model/held-folder/held-open';
import type { FolderFailure, OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';

/** What a faked open reads of a folder: the manifest and the files it names. */
export interface FakeFolderRead {
  manifest: VaultManifest;
  fileHandles?: Map<string, FileSystemFileHandle>;
  imageHandles?: Map<string, FileSystemFileHandle>;
  sourceHandles?: Map<string, FileSystemFileHandle>;
}

/**
 * Steers every faked open of a test file. `read` answers each read of the folder, as Rust's open
 * would; `check` is Rust's comparison with the disk, which tells the open what it finds.
 */
export const heldOpens = {
  /** `open` lets a read report progress or rows still arriving before it resolves. */
  read: vi.fn<(root: FileSystemDirectoryHandle, rootPath: string, open: FakeHeldOpen) => Promise<FakeFolderRead>>(),
  /** Answers an open of files sent whole, which have no folder (the bundled example). */
  readSent: vi.fn<(source: HeldSource) => Promise<FakeFolderRead>>(),
  check: vi.fn<(open: FakeHeldOpen) => Promise<void>>(async () => undefined),
  opens: [] as FakeHeldOpen[],
  reset() {
    heldOpens.read.mockReset();
    heldOpens.readSent.mockReset();
    heldOpens.check.mockReset();
    heldOpens.check.mockImplementation(async () => undefined);
    heldOpens.opens.length = 0;
  },
};

let nextOpenId = 1;

/**
 * `HeldOpen` without Rust: `start` reads the folder through `heldOpens.read`, and `tell` hands the
 * open the folder as the watcher, or a save made in Rust, would after a change. `pastRevision`
 * answers at once when a later revision is held; else it reads the folder again and tells it when
 * its manifest is another object, which is what the watcher would have sent; else it waits its
 * whole time out, as the real one does when no revision comes.
 */
export class FakeHeldOpen {
  readonly source: HeldSource;
  /** `null` for files sent whole. */
  readonly root: FileSystemDirectoryHandle | null;
  readonly rootPath: string | null;
  readonly openId = nextOpenId++;
  closed = false;
  private readonly listener: HeldOpenListener;
  private latest: HeldFolderState | null = null;
  private waiting: Array<() => void> = [];

  constructor(source: HeldSource & { root?: FileSystemDirectoryHandle; rootPath?: string }, listener: HeldOpenListener) {
    this.source = source;
    this.root = source.root ?? null;
    this.rootPath = source.rootPath ?? null;
    this.listener = listener;
    heldOpens.opens.push(this);
  }

  async start() {
    const read = await this.readFolder();
    if (!this.closed) this.settle(read);
    return { openId: this.openId, revision: 1 };
  }

  private readFolder(): Promise<FakeFolderRead> {
    return this.root && this.rootPath !== null ? heldOpens.read(this.root, this.rootPath, this) : heldOpens.readSent(this.source);
  }

  held(): HeldFolderState | null {
    return this.latest;
  }

  async pastRevision(before: HeldFolderState['identity'], timeoutMs: number): Promise<void> {
    const isPast = () => this.closed || (this.latest?.identity?.revision ?? 0) > (before?.revision ?? 0);
    if (isPast()) return;
    const read = await this.readFolder();
    if (!this.closed && read.manifest !== this.latest?.manifest) this.settle(read);
    if (isPast()) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      this.waiting.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  check(): Promise<void> {
    return heldOpens.check(this);
  }

  /** Rust reads the folder again and sends it whole. */
  async readAgain(): Promise<void> {
    const read = await this.readFolder();
    if (!this.closed) this.settle(read);
  }

  close(): void {
    this.closed = true;
    this.wake();
  }

  /** The next revision; `ownWrites` are the notes a save made in Rust wrote. */
  tell(read: FakeFolderRead, ownWrites: readonly string[] = []): void {
    this.settle(read, ownWrites);
  }

  progress(progress: { read: number; total: number }): void {
    this.listener.progress(progress);
  }

  /** A whole folder whose rows are still arriving. */
  arrive(read: FakeFolderRead): void {
    this.listener.arriving(this.stateOf(read, null));
  }

  fail(error: FolderFailure): void {
    this.listener.failed(error);
  }

  private wake(): void {
    const waiting = this.waiting;
    this.waiting = [];
    for (const resolve of waiting) resolve();
  }

  private settle(read: FakeFolderRead, ownWrites: readonly string[] = []): void {
    const revision = (this.latest?.identity?.revision ?? 0) + 1;
    this.latest = this.stateOf(read, { openId: this.openId, revision });
    this.listener.settled(this.latest, ownWrites);
    this.wake();
  }

  private stateOf(read: FakeFolderRead, identity: HeldFolderState['identity']): HeldFolderState {
    return {
      lists: EMPTY_HELD_LISTS,
      manifest: read.manifest,
      ontology: { nodes: [], edges: [], sourceConceptCount: 0, sourceKindCounts: {}, warnings: [] },
      projects: [],
      identity,
      fileHandles: read.fileHandles ?? new Map(),
      imageHandles: read.imageHandles ?? new Map(),
      sourceHandles: read.sourceHandles ?? new Map(),
    };
  }
}

/** The folder questions with the map summary of what a faked open reads, packed by Rust, for `vi.mock`. */
export async function fakedMapSummaryModule(importOriginal: () => Promise<unknown>) {
  const { mapSummaryOf } = await import('./ontology-through-rust');
  return {
    ...(await importOriginal() as object),
    mapSummaryOfOpenVault: ({ openId }: OpenVaultIdentity) =>
      mapSummaryOf(heldOpens.opens.find((open) => open.openId === openId)?.held()?.manifest.docs ?? []),
  };
}

/** The held-folder module with `HeldOpen` faked, for `vi.mock`. */
export async function fakedHeldOpenModule(importOriginal: () => Promise<unknown>) {
  return { ...(await importOriginal() as object), HeldOpen: FakeHeldOpen };
}
