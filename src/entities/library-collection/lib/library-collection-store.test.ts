import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openAppDisk } from '../../../../tests/helpers/app-disk';
import { emptyLibraryCollections } from '../model/library-collection';
import { LibraryCollectionsConflictError, LibraryCollectionsStaleCompletionError, loadLibraryCollections, saveLibraryCollections } from './library-collection-store';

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

  it.each([
    ['damaged', '{broken'],
    ['unsupported', '{"schema":"other"}'],
    ['newer', readFileSync('src-tauri/tests/fixtures/format-plus-one/library-collections.json', 'utf8')],
    ['damaged', 'x'.repeat(1024 * 1024 + 1)],
  ])('tells a file that is %s and offers nothing to save over', async (status, raw) => {
    expect(await loadLibraryCollections(openAppDisk({ [FILE]: raw }).folder)).toEqual({ parsed: { status }, expectedContent: null });
  });

  it.each(['vault-record-unreadable', 'deadline-passed', 'vault-root-not-granted'])('says why the file was not read instead of pretending the vault is empty: %s', async (code) => {
    const disk = openAppDisk();
    disk.before(() => {
      throw { code, class: 'outside', retry: { kind: 'ask' } };
    });
    await expect(loadLibraryCollections(disk.folder)).rejects.toMatchObject({ code });
  });
});

const FIXTURE = readFileSync('tests/contract/fixtures/library-collections/constellations-v1.json', 'utf8');

describe('a file as the page holds it', () => {
  const NOW = () => true;

  it('is what the file says, each entry in its own shape', async () => {
    const { parsed } = await loadLibraryCollections(openAppDisk({ [FILE]: FIXTURE }).folder);
    expect(parsed).toEqual({ status: 'ready', value: JSON.parse(FIXTURE) });
  });

  it('is saved with the fields another build wrote', async () => {
    const held = JSON.parse(FIXTURE) as { [part: string]: unknown; folders: object[]; items: { target: object }[] };
    held.note = 'kept';
    held.folders = held.folders.map((folder) => ({ ...folder, colour: { of: 'red' } }));
    held.items = held.items.map((item) => ({ ...item, pinned: true, target: { ...item.target, line: 3 } }));
    const disk = openAppDisk({ [FILE]: JSON.stringify(held) });
    const snapshot = await loadLibraryCollections(disk.folder);
    if (!('value' in snapshot.parsed)) throw new Error('the file was read');
    await saveLibraryCollections(disk.folder, snapshot, snapshot.parsed.value, NOW);
    expect(JSON.parse(disk.text(FILE)!)).toEqual(held);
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
