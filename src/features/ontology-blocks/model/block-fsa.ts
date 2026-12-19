import { BLOCK_MANIFEST_FILENAME } from './block-manifest';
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
  createWritable?(): Promise<{
    write(content: string): Promise<void>;
    close(): Promise<void>;
  }>;
}

export type BlockDirEntryLike = BlockFileHandleLike | BlockDirectoryHandleLike;

export interface BlockDirectoryHandleLike {
  kind: 'directory';
  name: string;
  values(): AsyncIterableIterator<BlockDirEntryLike> | AsyncIterable<BlockDirEntryLike>;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<BlockDirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<BlockFileHandleLike>;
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

async function writeFileAtPath(
  root: BlockDirectoryHandleLike,
  relPath: string,
  content: string,
): Promise<void> {
  const parts = relPath.split('/').filter(Boolean);
  const fileName = parts.pop();
  if (!fileName) throw new Error(`Invalid block file path: "${relPath}"`);
  let parent = root;
  for (const part of parts) {
    parent = await parent.getDirectoryHandle(part, { create: true });
  }
  const fh = await parent.getFileHandle(fileName, { create: true });
  if (!fh.createWritable) throw new Error('Target directory is not writable');
  const writable = await fh.createWritable();
  await writable.write(content);
  await writable.close();
}

export async function writeBlockToDirectory(
  target: BlockDirectoryHandleLike,
  docs: readonly { slug: string; content: string }[],
  manifestJson: string,
): Promise<void> {
  for (const doc of docs) {
    await writeFileAtPath(target, `${doc.slug}.md`, doc.content);
  }
  await writeFileAtPath(target, BLOCK_MANIFEST_FILENAME, manifestJson);
}
