import { afterEach, describe, expect, it, vi } from 'vitest';

import { openAppDisk } from '../../../../tests/helpers/app-disk';
import {
  BlockTargetHoldsOtherTextError,
  readBlockDirectory,
  writeBlockToDirectory,
  type BlockDirectoryHandleLike,
  type BlockDirEntryLike,
} from './block-fsa';
import { BLOCK_MANIFEST_SCHEMA_VERSION } from './block-manifest';

afterEach(() => vi.unstubAllGlobals());

/** An in-memory fake implementing only the structural minimum of an FSA DirectoryHandle. */
interface FakeDir {
  kind: 'directory';
  name: string;
  children: Map<string, FakeDir | FakeFile>;
}
interface FakeFile {
  kind: 'file';
  name: string;
  content: string;
}

function dirHandle(directory: FakeDir): BlockDirectoryHandleLike {
  return {
    kind: 'directory',
    name: directory.name,
    async *values(): AsyncIterableIterator<BlockDirEntryLike> {
      for (const child of directory.children.values()) {
        if (child.kind === 'directory') yield dirHandle(child);
        else
          yield {
            kind: 'file',
            name: child.name,
            getFile: async () => ({ text: async () => child.content }),
          };
      }
    },
  };
}

function makeDir(name = 'root'): { fake: FakeDir; handle: BlockDirectoryHandleLike } {
  const fake: FakeDir = { kind: 'directory', name, children: new Map() };
  return { fake, handle: dirHandle(fake) };
}

describe('readBlockDirectory', () => {
  it('walks nested folders, returns .md files with relative paths + the root manifest raw', async () => {
    const { fake, handle } = makeDir('block');
    fake.children.set('block-manifest.json', {
      kind: 'file',
      name: 'block-manifest.json',
      content: '{"blockName":"b"}',
    });
    const caps: FakeDir = { kind: 'directory', name: 'capabilities', children: new Map() };
    caps.children.set('login.md', { kind: 'file', name: 'login.md', content: 'LOGIN' });
    fake.children.set('capabilities', caps);
    fake.children.set('notes.txt', { kind: 'file', name: 'notes.txt', content: 'x' });

    const result = await readBlockDirectory(handle);
    expect(result.files).toEqual([{ path: 'capabilities/login.md', raw: 'LOGIN' }]);
    expect(result.manifestRaw).toBe('{"blockName":"b"}');
  });

  it('skips dotfiles and node_modules', async () => {
    const { fake, handle } = makeDir('block');
    const hidden: FakeDir = { kind: 'directory', name: '.git', children: new Map() };
    hidden.children.set('a.md', { kind: 'file', name: 'a.md', content: 'A' });
    fake.children.set('.git', hidden);
    const nm: FakeDir = { kind: 'directory', name: 'node_modules', children: new Map() };
    nm.children.set('b.md', { kind: 'file', name: 'b.md', content: 'B' });
    fake.children.set('node_modules', nm);

    const result = await readBlockDirectory(handle);
    expect(result.files).toEqual([]);
    expect(result.manifestRaw).toBeNull();
  });
});

describe('writeBlockToDirectory', () => {
  const docs = [{ slug: 'capabilities/login', content: 'LOGIN' }, { slug: 'top', content: 'TOP' }];
  const manifest = (exportedAt: string) =>
    JSON.stringify({ schemaVersion: BLOCK_MANIFEST_SCHEMA_VERSION, blockName: 'b', sourceProject: 'p', exportedAt, census: {}, nodes: [] });

  it('writes each doc under its slug path (creating folders) plus the manifest json', async () => {
    const disk = openAppDisk();
    await writeBlockToDirectory(disk.folder, docs, manifest('first'));
    expect(disk.text('capabilities/login.md')).toBe('LOGIN');
    expect(disk.text('top.md')).toBe('TOP');
    expect(disk.text('block-manifest.json')).toBe(manifest('first'));
  });

  it('writes nothing and names the files when the picked folder holds other text under an exported name', async () => {
    const disk = openAppDisk({ 'top.md': 'Notes of another vault.\n' });
    const refusal = await writeBlockToDirectory(disk.folder, docs, manifest('first')).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(BlockTargetHoldsOtherTextError);
    expect(refusal).toMatchObject({ paths: ['top.md'] });
    expect(disk.paths()).toEqual(['top.md']);
    expect(disk.text('top.md')).toBe('Notes of another vault.\n');
  });

  it('exports again into the folder of an earlier export nobody edited, renewing the app\'s own manifest', async () => {
    const disk = openAppDisk();
    await writeBlockToDirectory(disk.folder, docs.slice(0, 1), manifest('first'));
    await writeBlockToDirectory(disk.folder, docs, manifest('second'));
    expect(disk.text('block-manifest.json')).toBe(manifest('second'));
    expect(disk.text('top.md')).toBe('TOP');

    disk.write('block-manifest.json', '{"mine": true}');
    await expect(writeBlockToDirectory(disk.folder, docs, manifest('third'))).rejects.toMatchObject({ paths: ['block-manifest.json'] });
  });
});
