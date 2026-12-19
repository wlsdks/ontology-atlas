import { createFile, openToChange, type FileToChange } from '@/shared/lib/vault-folder/checked-save';
import { isNotFoundError } from '@/shared/lib/vault-folder/not-found';

import { BLOCK_MANIFEST_FILENAME, parseBlockManifest } from './block-manifest';
import type { BlockImportFile } from './merge-plan';
import { compareText } from '@/shared/lib/locale-text/text-order';

type BlockFile = Pick<BlockImportFile, 'path' | 'raw'>;

interface BlockFileLike {
  text(): Promise<string>;
}

interface BlockFileHandleLike {
  kind: 'file';
  name: string;
  getFile(): Promise<BlockFileLike>;
}

export type BlockDirEntryLike = BlockFileHandleLike | BlockDirectoryHandleLike;

export interface BlockDirectoryHandleLike {
  kind: 'directory';
  name: string;
  values(): AsyncIterableIterator<BlockDirEntryLike> | AsyncIterable<BlockDirEntryLike>;
}

export interface BlockDirectoryReadResult {
  files: BlockFile[];
  manifestRaw: string | null;
}

/** Recursive walk. Dotfile directories and files, and node_modules, are skipped. */
export async function readBlockDirectory(
  directory: BlockDirectoryHandleLike,
): Promise<BlockDirectoryReadResult> {
  const files: BlockFile[] = [];
  let manifestRaw: string | null = null;

  async function walk(current: BlockDirectoryHandleLike, prefix: string): Promise<void> {
    for await (const entry of current.values()) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      if (entry.kind === 'directory') {
        await walk(entry, `${prefix}${entry.name}/`);
        continue;
      }
      if (prefix === '' && entry.name === BLOCK_MANIFEST_FILENAME) {
        manifestRaw = await (await entry.getFile()).text();
        continue;
      }
      if (!entry.name.endsWith('.md')) continue;
      files.push({ path: `${prefix}${entry.name}`, raw: await (await entry.getFile()).text() });
    }
  }

  await walk(directory, '');
  files.sort((a, b) => compareText(a.path, b.path));
  return { files, manifestRaw };
}

/** The folder already holds a file of an exported name with other text in it; nothing was written. */
export class BlockTargetHoldsOtherTextError extends Error {
  readonly paths: readonly string[];
  constructor(paths: readonly string[]) {
    super(`The folder holds other text in ${paths.join(', ')}`);
    this.name = 'BlockTargetHoldsOtherTextError';
    this.paths = paths;
  }
}

async function folderBelow(root: FileSystemDirectoryHandle, folders: readonly string[], create: boolean): Promise<FileSystemDirectoryHandle> {
  let folder = root;
  for (const name of folders) folder = await folder.getDirectoryHandle(name, { create });
  return folder;
}

async function fileAt(root: FileSystemDirectoryHandle, folders: readonly string[], name: string): Promise<FileToChange> {
  try {
    return await openToChange(await folderBelow(root, folders, false), name);
  } catch (error) {
    // The folder itself is not there yet.
    if (isNotFoundError(error)) return { text: null, write: async (text) => createFile(await folderBelow(root, folders, true), name, text) };
    throw error;
  }
}

/**
 * Writes a block into a folder the person picked, which may be another vault or hold an earlier
 * export somebody edited since. A file there with the exported name and other text is never
 * replaced: the whole export stops before its first write and names those files. One that already
 * holds the exported text stays as it is.
 */
export async function writeBlockToDirectory(
  target: FileSystemDirectoryHandle,
  docs: readonly { slug: string; content: string }[],
  manifestJson: string,
): Promise<void> {
  const files = [
    ...docs.map((doc) => ({ path: `${doc.slug}.md`, content: doc.content })),
    { path: BLOCK_MANIFEST_FILENAME, content: manifestJson },
  ].map(({ path, content }) => {
    const folders = path.split('/').filter(Boolean);
    const name = folders.pop();
    if (!name) throw new Error(`Invalid block file path: "${path}"`);
    return { path, folders, name, content };
  });
  const writes: (() => Promise<void>)[] = [];
  const taken: string[] = [];
  for (const { path, folders, name, content } of files) {
    const there = await fileAt(target, folders, name);
    const write = () => there.write(content);
    if (there.text === null) writes.push(write);
    // The app's own record of an earlier export, which names the time it was made.
    else if (path === BLOCK_MANIFEST_FILENAME && parseBlockManifest(there.text)) writes.push(write);
    else if (there.text !== content) taken.push(path);
  }
  if (taken.length > 0) throw new BlockTargetHoldsOtherTextError(taken);
  for (const write of writes) await write();
}
