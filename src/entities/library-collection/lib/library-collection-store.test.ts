import { afterEach, describe, expect, it, vi } from 'vitest';
import { openAppDisk } from '../../../../tests/helpers/app-disk';
import { emptyLibraryCollections } from '../model/library-collection';
import { isMissingLibraryCollectionsError, LibraryCollectionsConflictError, LibraryCollectionsStaleCompletionError, loadLibraryCollections, saveLibraryCollections } from './library-collection-store';

const FILE = '.ontology-atlas/library-collections.json';

afterEach(() => { vi.unstubAllGlobals(); });

describe('reading a vault that has no saved collections', () => {
  it('reads an absent file as the empty state', async () => {
    const snapshot = await loadLibraryCollections(openAppDisk().folder);
    expect(snapshot.parsed).toEqual({ status: 'missing', value: emptyLibraryCollections() });
    expect(snapshot.expectedContent).toBeNull();
  });

  it('reads an empty or whitespace-only file as the empty state and keeps its bytes for compare-before-save', async () => {
    for (const raw of ['', '\n', '  \n\t']) {
      const snapshot = await loadLibraryCollections(openAppDisk({ [FILE]: raw }).folder);
      expect(snapshot.parsed).toEqual({ status: 'missing', value: emptyLibraryCollections() });
      expect(snapshot.expectedContent).toBe(raw);
    }
  });

  it('still refuses a malformed or foreign file, without touching it', async () => {
    expect((await loadLibraryCollections(openAppDisk({ [FILE]: '{broken' }).folder)).parsed.status).toBe('corrupt');
    expect((await loadLibraryCollections(openAppDisk({ [FILE]: '{"schema":"other"}' }).folder)).parsed.status).toBe('unsupported');
  });

  it('classifies the native not-found string as absent and any other failure as a real error', () => {
    expect(isMissingLibraryCollectionsError('No such file or directory (os error 2)')).toBe(true);
    expect(isMissingLibraryCollectionsError('collection preferences target is not a regular file')).toBe(false);
    expect(isMissingLibraryCollectionsError(new DOMException('denied', 'NotAllowedError'))).toBe(false);
  });

  it('surfaces a real read failure instead of pretending the vault is empty', async () => {
    const disk = openAppDisk({ [FILE]: 'x'.repeat(1024 * 1024 + 1) });
    await expect(loadLibraryCollections(disk.folder)).rejects.toThrow('1 MiB');
  });
});

describe('library collection store', () => {
  it('saves what the snapshot was read from', async () => {
    const disk = openAppDisk();
    const snapshot = await loadLibraryCollections(disk.folder);
    await saveLibraryCollections(disk.folder, snapshot, emptyLibraryCollections(), () => true);
    expect(disk.text(FILE)).toContain('ontology-atlas/library-collections/v1');
  });

  it('refuses stale content and preserves the newer bytes', async () => {
    const disk = openAppDisk();
    const snapshot = await loadLibraryCollections(disk.folder);
    disk.write(FILE, '{"newer":true}\n');
    await expect(saveLibraryCollections(disk.folder, snapshot, emptyLibraryCollections(), () => true)).rejects.toBeInstanceOf(LibraryCollectionsConflictError);
    expect(disk.text(FILE)).toBe('{"newer":true}\n');
  });

  it('does not overwrite corrupt bytes', async () => {
    const disk = openAppDisk({ [FILE]: '{broken' });
    const corrupt = await loadLibraryCollections(disk.folder);
    await expect(saveLibraryCollections(disk.folder, corrupt, emptyLibraryCollections(), () => true)).rejects.toThrow(/repair/);
    expect(disk.text(FILE)).toBe('{broken');
  });

  it('does not commit after a vault switch', async () => {
    const disk = openAppDisk();
    const snapshot = await loadLibraryCollections(disk.folder);
    await expect(saveLibraryCollections(disk.folder, snapshot, emptyLibraryCollections(), () => false)).rejects.toThrow(/selected vault changed/);
    expect(disk.text(FILE)).toBeUndefined();
  });

  it('rejects a completion when selection changes after the captured-vault write starts', async () => {
    const disk = openAppDisk();
    const snapshot = await loadLibraryCollections(disk.folder);
    let checks = 0;
    await expect(saveLibraryCollections(disk.folder, snapshot, emptyLibraryCollections(), () => ++checks === 1)).rejects.toBeInstanceOf(LibraryCollectionsStaleCompletionError);
    expect(disk.text(FILE)).toContain('ontology-atlas/library-collections/v1');
  });
});
