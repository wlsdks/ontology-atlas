import { describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { readFolderContents } from '@/shared/lib/vault-folder/map-summary/folder-contents';
import { summarizeVaultMap } from '@/shared/lib/vault-folder/map-summary/map-summary';
import type { FolderPictureRead } from './read-folder-picture';
import { readListedFolderPictures, type ListedFolderPictureRun } from './read-listed-folder-pictures';

const WORK = { nativeCalls: 1, documents: 0, bytes: 0 };
const CONTENTS = readFolderContents([{ slug: 'project', frontmatter: { kind: 'project' } }]);

function folder(path: string, lastAccessedAt: number, extra: Partial<LocalFsHandleRecord> = {}): LocalFsHandleRecord {
  const name = path.split('/').pop() ?? path;
  return { id: 'current', handle: { kind: 'directory', name } as unknown as FileSystemDirectoryHandle, desktopRootPath: path, name, createdAt: 1, lastAccessedAt, ...extra };
}

/** A run over `listed`, where every write lands on the listed record as the store would. */
function runOver(listed: LocalFsHandleRecord[], overrides: Partial<ListedFolderPictureRun> = {}) {
  const read: string[] = [];
  const written: string[] = [];
  const run: ListedFolderPictureRun = {
    listed: () => listed,
    readable: () => true,
    first: () => null,
    settled: new Set(),
    stopped: () => false,
    waitForIdle: async () => {},
    readFolder: async (rootPath): Promise<FolderPictureRead> => {
      read.push(rootPath);
      return { outcome: 'read', contents: CONTENTS, work: WORK };
    },
    record: async (record, contents) => {
      written.push(record.desktopRootPath!);
      const at = listed.findIndex((item) => item.desktopRootPath === record.desktopRootPath);
      if (at >= 0) listed[at] = { ...listed[at], mapSummary: contents.mapSummary };
    },
    refresh: async () => {},
    ...overrides,
  };
  return { run, read, written };
}

describe('readListedFolderPictures', () => {
  it('reads the folder on the stage first, then the rest from the most recently used, one at a time', async () => {
    const listed = [folder('/a', 1), folder('/b', 3), folder('/c', 2)];
    let inFlight = 0;
    let most = 0;
    const { run, read, written } = runOver(listed, { first: () => '/c' });
    const readOne = run.readFolder;
    run.readFolder = async (rootPath, options) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      const answer = await readOne(rootPath, options);
      inFlight -= 1;
      return answer;
    };

    await readListedFolderPictures(run);

    expect(read).toEqual(['/c', '/b', '/a']);
    expect(written).toEqual(['/c', '/b', '/a']);
    expect(most).toBe(1);
  });

  it('skips a folder that already has a picture and one whose row is not readable', async () => {
    const pictured = folder('/pictured', 3, { mapSummary: summarizeVaultMap([{ slug: 'p', frontmatter: { kind: 'project' } }]) });
    const { run, read } = runOver([pictured, folder('/ungranted', 2), folder('/plain', 1)], {
      readable: (record) => record.desktopRootPath !== '/ungranted',
    });

    await readListedFolderPictures(run);

    expect(read).toEqual(['/plain']);
  });

  it('never asks a browser folder for permission and never reads it', async () => {
    const queryPermission = vi.fn(async () => 'prompt' as const);
    const requestPermission = vi.fn(async () => 'granted' as const);
    const browserFolder: LocalFsHandleRecord = {
      id: 'current',
      handle: { kind: 'directory', name: 'notes', queryPermission, requestPermission } as unknown as FileSystemDirectoryHandle,
      name: 'notes',
      createdAt: 1,
      lastAccessedAt: 5,
    };
    const { run, read } = runOver([browserFolder]);

    await readListedFolderPictures(run);

    expect(read).toEqual([]);
    expect(queryPermission).not.toHaveBeenCalled();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('does not try a folder over the cap again in the same session', async () => {
    const settled = new Set<string>();
    const { run, read } = runOver([folder('/huge', 1)], {
      settled,
      readFolder: async (rootPath) => {
        read.push(rootPath);
        return { outcome: 'over-cap', work: WORK };
      },
    });

    await readListedFolderPictures(run);
    await readListedFolderPictures(run);

    expect(read).toEqual(['/huge']);
  });

  it('stops when the person acts mid-read, writing nothing and leaving the folder for the next visit', async () => {
    let acted = false;
    const settled = new Set<string>();
    const { run, read, written } = runOver([folder('/a', 2), folder('/b', 1)], {
      settled,
      stopped: () => acted,
      readFolder: async (rootPath) => {
        read.push(rootPath);
        acted = true;
        return { outcome: 'read', contents: CONTENTS, work: WORK };
      },
    });

    await readListedFolderPictures(run);

    expect(read).toEqual(['/a']);
    expect(written).toEqual([]);
    expect(settled.has('/a')).toBe(false);
  });

  it('reads nothing when stopped before the page is idle', async () => {
    let acted = false;
    const { run, read } = runOver([folder('/a', 1)], {
      stopped: () => acted,
      waitForIdle: async () => {
        acted = true;
      },
    });

    await readListedFolderPictures(run);

    expect(read).toEqual([]);
  });
});
