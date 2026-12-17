import type { VaultDoc, VaultManifest } from '@/entities/docs-vault';
import { tauriVaultFileHandleAt } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import type { FolderFailure, FolderMessage, OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { resyncOpenVault, startOpenVault } from '@/shared/lib/open-vault/tauri-open-vault';
import { createMirrorMemory, mirrorOf, type FolderMirror } from './folder-mirror';
import { FolderStream } from './folder-stream';
import type { HeldLists } from './held-lists';

/** One revision of the open folder as the session holds it: the mirror and the files it names. */
export interface HeldFolderState extends FolderMirror {
  /** `null` for rows of a first read still going on. */
  identity: OpenVaultIdentity | null;
  /** Per note slug, its file. */
  fileHandles: Map<string, FileSystemFileHandle>;
  /** Per image path. */
  imageHandles: Map<string, FileSystemFileHandle>;
  /** Per raw source path; opened only on a person's request. */
  sourceHandles: Map<string, FileSystemFileHandle>;
}

const heldByManifest = new WeakMap<VaultManifest, HeldFolderState>();

/**
 * The held folder a manifest was made from, so a screen reads its concepts, relations and projects
 * beside it; `null` for a manifest no open made (a test's or a fixture's).
 */
export function heldFolderOf(manifest: VaultManifest | null | undefined): HeldFolderState | null {
  return manifest ? heldByManifest.get(manifest) ?? null : null;
}

/**
 * What an open reads: a granted folder on disk, or files sent whole that have no folder (the
 * bundled example). `name` is the tree's root name; `fileAt` the file a held path opens.
 */
export interface HeldSource {
  readonly name: string;
  start(onMessage: (message: FolderMessage) => void): Promise<OpenVaultIdentity>;
  fileAt(path: string): FileSystemFileHandle | null;
}

/** The granted folder `root` at `rootPath`, read and watched by Rust. */
export function folderOnDisk(root: FileSystemDirectoryHandle, rootPath: string): HeldSource & { root: FileSystemDirectoryHandle; rootPath: string } {
  return {
    root,
    rootPath,
    name: root.name,
    start: (onMessage) => startOpenVault(rootPath, onMessage),
    fileAt: (path) => tauriVaultFileHandleAt(root, path),
  };
}

export interface HeldOpenListener {
  progress(progress: { read: number; total: number }): void;
  arriving(held: HeldFolderState): void;
  settled(held: HeldFolderState): void;
  failed(error: FolderFailure): void;
}

function sameDocumentPaths(a: readonly VaultDoc[], b: readonly VaultDoc[]): boolean {
  if (a.length !== b.length) return false;
  for (let at = 0; at < a.length; at += 1) {
    if (a[at]!.slug !== b[at]!.slug || a[at]!.path !== b[at]!.path) return false;
  }
  return true;
}

/** Made outside the open's methods, so the channel's function shares no scope that holds the open. */
function forwarderOf(relay: { to: ((message: FolderMessage) => void) | null }): (message: FolderMessage) => void {
  return (message) => relay.to?.(message);
}

/**
 * One open of a granted folder in this window: Rust reads it and tells each change, and this keeps
 * the mirror of what it told. A file handle is made once per path, so a save started from one keeps
 * the version it read across revisions.
 */
export class HeldOpen {
  private readonly stream: FolderStream;
  private readonly memory = createMirrorMemory();
  private readonly handles = new Map<string, FileSystemFileHandle>();
  private latest: HeldFolderState | null = null;
  /** The first read's state, made from its whole rows before `ready` named them. */
  private made: HeldFolderState | null = null;
  private waiting: Array<() => void> = [];
  /**
   * What the open's channel calls. The channel outlives a closed open until Rust drops its end, so it
   * holds only this, emptied on close, and never the open's rows.
   */
  private readonly relay: { to: ((message: FolderMessage) => void) | null } = { to: null };

  private readonly source: HeldSource;

  constructor(source: HeldSource, listener: HeldOpenListener) {
    this.source = source;
    this.stream = new FolderStream(
      {
        progress: (progress) => listener.progress(progress),
        arriving: (lists) => listener.arriving(this.stateOf(lists, null)),
        whole: (lists) => {
          this.made = this.stateOf(lists, null);
        },
        settled: (lists, identity) => {
          const made = this.made;
          this.made = null;
          const held = made?.lists === lists ? this.named(made, identity) : this.stateOf(lists, identity);
          this.latest = held;
          listener.settled(held);
          const waiting = this.waiting;
          this.waiting = [];
          for (const resolve of waiting) resolve();
        },
        failed: (error) => listener.failed(error),
      },
      (openId) => void resyncOpenVault(openId).catch(() => undefined),
    );
  }

  /** Asks Rust to open the folder; resolves once it named the open. */
  async start(): Promise<OpenVaultIdentity> {
    const relay = this.relay;
    relay.to = (message) => this.stream.take(message);
    const identity = await this.source.start(forwarderOf(relay));
    this.stream.identify(identity.openId);
    return identity;
  }

  /** The newest whole revision, `null` before the first read ends. */
  held(): HeldFolderState | null {
    return this.latest;
  }

  /** Resolves at the next whole revision, or after `timeoutMs` when none comes. */
  nextRevision(timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, timeoutMs);
      function done() {
        clearTimeout(timer);
        resolve();
      }
      this.waiting.push(done);
    });
  }

  close(): void {
    this.relay.to = null;
    this.made = null;
    this.stream.close();
    const waiting = this.waiting;
    this.waiting = [];
    for (const resolve of waiting) resolve();
  }

  private handleAt(path: string): FileSystemFileHandle | null {
    let handle = this.handles.get(path);
    if (!handle) {
      const made = this.source.fileAt(path);
      if (!made) return null;
      this.handles.set(path, (handle = made));
    }
    return handle;
  }

  private handlesOf<Item>(items: readonly Item[], pathOf: (item: Item) => string, keyOf: (item: Item) => string) {
    const map = new Map<string, FileSystemFileHandle>();
    for (const item of items) {
      const handle = this.handleAt(pathOf(item));
      if (handle) map.set(keyOf(item), handle);
    }
    return map;
  }

  /** `held`, made before Rust named its revision, under `identity`. */
  private named(held: HeldFolderState, identity: OpenVaultIdentity): HeldFolderState {
    const named = { ...held, identity };
    heldByManifest.set(named.manifest, named);
    return named;
  }

  private stateOf(lists: HeldLists, identity: OpenVaultIdentity | null): HeldFolderState {
    const before = this.memory.previous;
    const mirror = mirrorOf(lists, this.source.name, this.memory);
    const previous = this.latest;
    const docs = mirror.manifest.docs;
    const fileHandles =
      previous && before && sameDocumentPaths(previous.manifest.docs, docs)
        ? previous.fileHandles
        : this.handlesOf(docs, (doc) => doc.path, (doc) => doc.slug);
    const imageHandles =
      previous && previous.lists.images === lists.images
        ? previous.imageHandles
        : this.handlesOf(lists.images, (path) => path, (path) => path);
    const sourceHandles =
      previous && previous.lists.sources === lists.sources
        ? previous.sourceHandles
        : this.handlesOf(lists.sources, (source) => source.path, (source) => source.path);
    // A revision that changed no document still gets its own manifest, so a screen keyed by it
    // reads the new identity.
    const manifest =
      identity && previous?.identity && previous.manifest === mirror.manifest && previous.identity.revision !== identity.revision
        ? { ...mirror.manifest }
        : mirror.manifest;
    const held: HeldFolderState = { ...mirror, manifest, identity, fileHandles, imageHandles, sourceHandles };
    heldByManifest.set(manifest, held);
    return held;
  }
}
