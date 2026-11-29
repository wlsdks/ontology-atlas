export interface WalkEntry {
  handle: FileSystemFileHandle;
  relativePath: string;
  kind: 'md' | 'image' | 'source';
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

/**
 * Top-level raw-source folder: listed by name, format, size and mtime, never read. Mirrored in
 * `vault::walk` (`vault-walk-rules.contract.test.ts`); if the walks diverge the fingerprint counts
 * a different file set.
 */
export const VAULT_SOURCES_DIR = 'sources';

export function isVaultSourcePath(relativePath: string): boolean {
  return relativePath.startsWith(`${VAULT_SOURCES_DIR}/`);
}

/**
 * Source-code extensions, counted but never read, so first run can tell a repository from a
 * documents folder.
 */
const SOURCE_EXT =
  /\.(m?[jt]sx?|vue|svelte|dart|py|go|rs|java|kt|swift|rb|php|cs|c|cc|cpp|h|hpp|scala|ex|exs|sh)$/i;

/**
 * Folders no vault walk enters besides hidden ones: what a package manager or a build writes. The
 * app's walk, the agent's program and undo keep the same list in `confined-files`
 * (`vault_walk.rs`), so a note one of them lists is a note every one of them lists
 * (`vault-walk-rules.contract.test.ts`).
 */
const PRUNE_BY_NAME = new Set(['node_modules', 'out', 'build', 'dist']);

/**
 * The pruned folders a build writes. Someone may still keep notes in one, so the walk looks inside
 * for a `.md` file and names the folder when it finds one (`skippedNoteDirs`): a note is never left
 * out without the person being told. Same list as `VAULT_BUILD_OUTPUT_FOLDERS` in `vault_walk.rs`.
 */
export const BUILD_OUTPUT_DIRS = new Set(['out', 'build', 'dist']);
/** Names one walk reads, across every build output folder, looking for a note; a folder still
 * unanswered when they run out is named. Same value as `VAULT_SKIPPED_PROBE_MAX_ENTRIES`. */
export const VAULT_SKIPPED_PROBE_MAX_ENTRIES = 2000;

export function isPrunedDirName(name: string): boolean {
  return PRUNE_BY_NAME.has(name);
}

/** Whether a vault walk leaves the folder named `name` unentered: hidden, or pruned by name. */
export function vaultWalkSkipsFolder(name: string): boolean {
  return name.startsWith('.') || PRUNE_BY_NAME.has(name);
}

/** A directory that declares itself a cache (bford.info/cachedir) is pruned whole. */
export const CACHE_DIR_TAG = 'CACHEDIR.TAG';

/** Far above any document folder; past it the walk stops and the manifest says it is truncated. */
export const VAULT_WALK_MAX_ENTRIES = 100000;
/**
 * Folders below the root a walk enters. A deeper folder is skipped and the manifest says it is
 * truncated; the rest of the vault is still walked.
 */
export const VAULT_WALK_MAX_DEPTH = 12;

export interface WalkResult {
  entries: WalkEntry[];
  truncated: boolean;
  prunedDirs: string[];
  /** Build output folders left unentered that hold a note, or might (the look ran out). */
  skippedNoteDirs: string[];
  sourceFileCount: number;
}

/** Whether a build output folder holds a `.md` file below it, hidden names skipped; `true` once
 * the shared budget is spent. Iterative, as the native walk is. */
async function holdsANote(directory: FileSystemDirectoryHandle, budget: { left: number }): Promise<boolean> {
  const pending = [directory];
  for (let next = pending.pop(); next; next = pending.pop()) {
    let children: DirectoryListing;
    try {
      children = await listDirectory(next);
    } catch {
      continue;
    }
    for (const [name, handle] of children) {
      if (budget.left <= 0) return true;
      budget.left -= 1;
      if (name.startsWith('.')) continue;
      if (handle.kind === 'directory') pending.push(handle as FileSystemDirectoryHandle);
      else if (name.endsWith('.md')) return true;
    }
  }
  return false;
}

type DirectoryListing = Array<[string, FileSystemHandle]>;

const VAULT_LIST_CONCURRENCY = 8;

async function listDirectory(directory: FileSystemDirectoryHandle): Promise<DirectoryListing> {
  const children: DirectoryListing = [];
  for await (const entry of directory.entries()) children.push(entry);
  return children;
}

export function walkedKind(relative: string, name: string): WalkEntry['kind'] | 'code' | null {
  if (isVaultSourcePath(relative)) return 'source';
  if (name.endsWith('.md')) return 'md';
  if (IMAGE_EXT.test(name)) return 'image';
  if (SOURCE_EXT.test(name)) return 'code';
  return null;
}

function prefetchListings(
  root: FileSystemDirectoryHandle,
): Promise<Map<FileSystemDirectoryHandle, DirectoryListing>> {
  const listings = new Map<FileSystemDirectoryHandle, DirectoryListing>();
  const queue: Array<{ handle: FileSystemDirectoryHandle; prefix: string; depth: number }> = [
    { handle: root, prefix: '', depth: 0 },
  ];
  let head = 0;
  let active = 0;
  let walked = 0;
  const enqueue = (directory: (typeof queue)[number], children: DirectoryListing) => {
    listings.set(directory.handle, children);
    if (children.some(([name]) => name === CACHE_DIR_TAG)) return;
    for (const [name, handle] of children) {
      if (name.startsWith('.')) continue;
      const relative = directory.prefix ? `${directory.prefix}/${name.normalize('NFC')}` : name.normalize('NFC');
      if (handle.kind !== 'directory') {
        const kind = walkedKind(relative, name);
        if (kind && kind !== 'code') walked += 1;
      } else if (!PRUNE_BY_NAME.has(name) && directory.depth < VAULT_WALK_MAX_DEPTH) {
        queue.push({ handle: handle as FileSystemDirectoryHandle, prefix: relative, depth: directory.depth + 1 });
      }
    }
  };
  return new Promise((resolve) => {
    const pump = () => {
      while (active < VAULT_LIST_CONCURRENCY && head < queue.length && walked < VAULT_WALK_MAX_ENTRIES) {
        const directory = queue[head];
        head += 1;
        active += 1;
        void listDirectory(directory.handle)
          .then((children) => enqueue(directory, children), () => undefined)
          .finally(() => {
            active -= 1;
            pump();
          });
      }
      if (active === 0) resolve(listings);
    };
    pump();
  });
}

async function walkInto(
  directory: FileSystemDirectoryHandle,
  prefix: string,
  depth: number,
  acc: WalkResult,
  listings: Map<FileSystemDirectoryHandle, DirectoryListing>,
  probe: { left: number },
): Promise<void> {
  if (acc.entries.length >= VAULT_WALK_MAX_ENTRIES) return;
  if (depth > VAULT_WALK_MAX_DEPTH) {
    acc.truncated = true;
    return;
  }
  const children = listings.get(directory) ?? (await listDirectory(directory));
  if (children.some(([name]) => name === CACHE_DIR_TAG)) {
    acc.prunedDirs.push(prefix || '.');
    return;
  }
  for (const [name, handle] of children) {
    if (acc.entries.length >= VAULT_WALK_MAX_ENTRIES) {
      acc.truncated = true;
      return;
    }
    if (name.startsWith('.')) continue;
    const relative = prefix ? `${prefix}/${name.normalize('NFC')}` : name.normalize('NFC');
    if (handle.kind === 'directory') {
      if (PRUNE_BY_NAME.has(name)) {
        if (BUILD_OUTPUT_DIRS.has(name) && (await holdsANote(handle as FileSystemDirectoryHandle, probe))) {
          acc.skippedNoteDirs.push(relative);
        }
        acc.prunedDirs.push(relative);
        continue;
      }
      await walkInto(handle as FileSystemDirectoryHandle, relative, depth + 1, acc, listings, probe);
      continue;
    }
    const kind = walkedKind(relative, name);
    if (kind === 'code') acc.sourceFileCount += 1;
    else if (kind) acc.entries.push({ handle: handle as FileSystemFileHandle, relativePath: relative, kind });
  }
}

export async function walkVault(root: FileSystemDirectoryHandle): Promise<WalkResult> {
  const acc: WalkResult = { entries: [], truncated: false, prunedDirs: [], skippedNoteDirs: [], sourceFileCount: 0 };
  await walkInto(root, '', 0, acc, await prefetchListings(root), { left: VAULT_SKIPPED_PROBE_MAX_ENTRIES });
  return acc;
}
