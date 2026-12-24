import type { VaultDoc, VaultManifest } from '@/entities/docs-vault';
import { tauriVaultFileHandleAt } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import type { FolderFailure, FolderMessage, OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { checkOpenVault, resyncOpenVault, startOpenVault } from '@/shared/lib/open-vault/tauri-open-vault';
import { createMirrorMemory, mirrorOf, type FolderMirror } from './folder-mirror';
import { FolderStream } from './folder-stream';
import type { HeldLists } from './held-lists';
import { deadline } from '@/shared/lib/scheduling/delays';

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

/** The granted folder `root` at `rootPath`, read and watched by Rust; `picked` as `startOpenVault` takes it. */
export function folderOnDisk(root: FileSystemDirectoryHandle, rootPath: string, picked: string | null = null): HeldSource & { root: FileSystemDirectoryHandle; rootPath: string } {
  return {
    root,
    rootPath,
    name: root.name,
    start: (onMessage) => startOpenVault(rootPath, onMessage, picked),
    fileAt: (path) => tauriVaultFileHandleAt(root, path),
  };
}

export interface HeldOpenListener {
  progress(progress: { read: number; total: number }): void;
  arriving(held: HeldFolderState): void;
  /** `ownWrites` are the slugs whose new version is a save of the app's own. */
  settled(held: HeldFolderState, ownWrites: readonly string[]): void;
  failed(error: FolderFailure): void;
}

function sameDocumentPaths(a: readonly VaultDoc[], b: readonly VaultDoc[]): boolean {
  if (a.length !== b.length) return false;
  for (let at = 0; at < a.length; at += 1) {
    if (a[at]!.slug !== b[at]!.slug || a[at]!.path !== b[at]!.path) return false;
  }
  return true;
}

const NO_HANDLES: ReadonlyMap<string, FileSystemFileHandle> = new Map();

/** The document handles of `held` by path, for the next state to keep; dropped once that is made. */
function handlesByPath(held: HeldFolderState): ReadonlyMap<string, FileSystemFileHandle> {
  const byPath = new Map<string, FileSystemFileHandle>();
  for (const doc of held.manifest.docs) {
    const handle = held.fileHandles.get(doc.slug);
    if (handle) byPath.set(doc.path, handle);
  }
  return byPath;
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
  private latest: HeldFolderState | null = null;
  /** The last state made, of a read still arriving too: the handles the next one keeps. */
  private shown: HeldFolderState | null = null;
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
        settled: (lists, identity, ownWrites) => {
          const made = this.made;
          this.made = null;
          const held = made?.lists === lists ? this.named(made, identity) : this.stateOf(lists, identity);
          this.latest = held;
          listener.settled(held, ownWrites);
          const waiting = this.waiting;
          this.waiting = [];
          for (const resolve of waiting) resolve();
        },
        failed: (error) => listener.failed(error),
      },
      // Unsent, the open would wait for a resync forever and show the folder as it was.
      (openId) => {
        resyncOpenVault(openId).catch(() => listener.failed('read-failed'));
      },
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

  /**
   * Resolves once a revision after `before` is held, at once when it already is, or after
   * `timeoutMs` when none comes. `null` is before the first.
   */
  pastRevision(before: OpenVaultIdentity | null, timeoutMs: number): Promise<void> {
    const now = this.latest?.identity;
    if (now && (!before || now.openId !== before.openId || now.revision > before.revision)) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = deadline(done, timeoutMs);
      function done() {
        timer();
        resolve();
      }
      this.waiting.push(done);
    });
  }

  /**
   * Has Rust compare the folder with the disk and resolves once this holds what it found, or after
   * `timeoutMs`. Rejects when Rust let this open go.
   */
  async check(timeoutMs: number): Promise<void> {
    const openId = this.latest?.identity?.openId;
    if (openId === undefined) return;
    const revision = await checkOpenVault(openId);
    await this.pastRevision({ openId, revision: revision - 1 }, timeoutMs);
  }

  /** Has Rust read the folder again after a failure, and resolves like `check`. */
  async readAgain(timeoutMs: number): Promise<void> {
    const before = this.latest?.identity;
    if (!before) return;
    await resyncOpenVault(before.openId);
    await this.pastRevision(before, timeoutMs);
  }

  close(): void {
    this.relay.to = null;
    this.made = null;
    this.shown = null;
    this.stream.close();
    const waiting = this.waiting;
    this.waiting = [];
    for (const resolve of waiting) resolve();
  }

  /**
   * A handle per item, kept from the last state shown where its path is the same, so a save started
   * from one keeps the version it read across revisions. Nothing else holds a handle.
   */
  private handlesOf<Item>(
    items: readonly Item[],
    pathOf: (item: Item) => string,
    keyOf: (item: Item) => string,
    kept: ReadonlyMap<string, FileSystemFileHandle>,
  ) {
    const map = new Map<string, FileSystemFileHandle>();
    for (const item of items) {
      const path = pathOf(item);
      const handle = kept.get(path) ?? this.source.fileAt(path);
      if (handle) map.set(keyOf(item), handle);
    }
    return map;
  }

  /** `held`, made before Rust named its revision, under `identity`. */
  private named(held: HeldFolderState, identity: OpenVaultIdentity): HeldFolderState {
    const named = { ...held, identity };
    heldByManifest.set(named.manifest, named);
    this.shown = named;
    return named;
  }

  private stateOf(lists: HeldLists, identity: OpenVaultIdentity | null): HeldFolderState {
    const mirror = mirrorOf(lists, this.source.name, this.memory);
    const previous = this.latest;
    const shown = this.shown;
    const docs = mirror.manifest.docs;
    const fileHandles =
      shown && sameDocumentPaths(shown.manifest.docs, docs)
        ? shown.fileHandles
        : this.handlesOf(docs, (doc) => doc.path, (doc) => doc.slug, shown ? handlesByPath(shown) : NO_HANDLES);
    const imageHandles =
      shown && shown.lists.images === lists.images
        ? shown.imageHandles
        : this.handlesOf(lists.images, (path) => path, (path) => path, shown?.imageHandles ?? NO_HANDLES);
    const sourceHandles =
      shown && shown.lists.sources === lists.sources
        ? shown.sourceHandles
        : this.handlesOf(lists.sources, (source) => source.path, (source) => source.path, shown?.sourceHandles ?? NO_HANDLES);
    // A revision that changed no document still gets its own manifest, so a screen keyed by it
    // reads the new identity.
    const manifest =
      identity && previous?.identity && previous.manifest === mirror.manifest && previous.identity.revision !== identity.revision
        ? { ...mirror.manifest }
        : mirror.manifest;
    const held: HeldFolderState = { ...mirror, manifest, identity, fileHandles, imageHandles, sourceHandles };
    heldByManifest.set(manifest, held);
    this.shown = held;
    return held;
  }
}
