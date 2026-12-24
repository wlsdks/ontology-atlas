import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyLibraryCollections, LibraryCollectionsConflictError, type LibraryCollections, type LibraryCollectionsSnapshot } from '@/entities/library-collection';
import { restoreConstellation, useSavedConstellations } from './use-saved-constellations';

const mocks = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn() }));
vi.mock('@/entities/library-collection', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/entities/library-collection')>();
  return { ...original, loadLibraryCollections: mocks.load, saveLibraryCollections: mocks.save };
});

const handle = (name: string) => ({ kind: 'directory', name }) as FileSystemDirectoryHandle;
const snapshot = (): LibraryCollectionsSnapshot => ({
  parsed: { status: 'ready', value: emptyLibraryCollections() },
  expectedContent: null,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => { resolve = resolvePromise; reject = rejectPromise; });
  return { promise, resolve, reject };
}

describe('useSavedConstellations vault scope', () => {
  beforeEach(() => { mocks.load.mockReset(); mocks.save.mockReset(); });

  it('ignores an older same-name vault load after a newer handle settles', async () => {
    const first = deferred<LibraryCollectionsSnapshot>();
    const second = snapshot();
    mocks.load.mockReturnValueOnce(first.promise).mockResolvedValueOnce(second);
    const firstHandle = handle('same-name');
    const secondHandle = handle('same-name');
    const { result, rerender } = renderHook(({ current }) => useSavedConstellations(current), {
      initialProps: { current: firstHandle as FileSystemDirectoryHandle | null },
    });
    rerender({ current: secondHandle });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    first.resolve({ parsed: { status: 'corrupt', raw: '{bad', reason: 'old vault' }, expectedContent: '{bad' });
    await act(async () => { await first.promise; });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });

  it('does not apply a failed save from the previous vault after switching', async () => {
    const save = deferred<LibraryCollectionsSnapshot>();
    const secondLoad = deferred<LibraryCollectionsSnapshot>();
    mocks.load.mockResolvedValueOnce(snapshot()).mockReturnValueOnce(secondLoad.promise);
    mocks.save.mockReturnValueOnce(save.promise);
    const firstHandle = handle('first');
    const secondHandle = handle('second');
    const { result, rerender } = renderHook(({ current }) => useSavedConstellations(current), {
      initialProps: { current: firstHandle as FileSystemDirectoryHandle | null },
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    let pending!: Promise<string>;
    act(() => {
      pending = result.current.saveConstellation({
        name: 'Review', purpose: '', members: [{ uid: '11111111-1111-4111-8111-111111111111', lastKnownPath: 'capabilities/review', label: 'Review' }],
      });
    });
    rerender({ current: secondHandle });
    expect(result.current.status).toBe('loading');
    save.reject(new Error('old save failed'));
    await act(async () => { await expect(pending).rejects.toThrow('old save failed'); });
    expect(result.current.status, 'the old folder ended the wait for the new one').toBe('loading');
    await act(async () => secondLoad.resolve(snapshot()));
    expect(result.current.status).toBe('ready');
  });

  it('keeps the list readable when a save fails, so the popover never reports a read failure for it', async () => {
    mocks.load.mockResolvedValue(snapshot());
    mocks.save.mockRejectedValueOnce(new Error('disk full'));
    const only = handle('only');
    const { result } = renderHook(() => useSavedConstellations(only));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await expect(result.current.saveConstellation({
        name: 'Review', purpose: '', members: [{ uid: '11111111-1111-4111-8111-111111111111', lastKnownPath: 'capabilities/review', label: 'Review' }],
      })).rejects.toThrow('disk full');
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });
});

const instant = '2026-09-15T00:00:00.000Z';
const set = (id: string, name: string, order: number) => ({
  id, name, parentId: null, order, presentation: 'constellation' as const, createdAt: instant, updatedAt: instant,
});
const FIRST = '11111111-1111-4111-8111-111111111111';
const SECOND = '22222222-2222-4222-8222-222222222222';

describe('useSavedConstellations deletion', () => {
  /** The file on disk, compared before it is replaced, as the app's writer does. */
  let disk: LibraryCollections;
  beforeEach(() => {
    disk = { ...emptyLibraryCollections(), folders: [set(FIRST, 'First', 0), set(SECOND, 'Second', 1)] };
    mocks.load.mockReset().mockImplementation(async () => ({ parsed: { status: 'ready', value: disk }, expectedContent: JSON.stringify(disk) }));
    mocks.save.mockReset().mockImplementation(async (_handle, read: LibraryCollectionsSnapshot, value: LibraryCollections) => {
      if (read.expectedContent !== JSON.stringify(disk)) throw new LibraryCollectionsConflictError(JSON.stringify(disk));
      disk = value;
      return { parsed: { status: 'ready', value }, expectedContent: JSON.stringify(value) };
    });
  });
  const names = (state: { constellations: readonly { folder: { name: string } }[] }) => state.constellations.map(({ folder }) => folder.name);

  it('is put back beside what changed since, and every open screen shows it', async () => {
    const before = JSON.stringify(disk);
    const folder = handle('vault');
    const map = renderHook(() => useSavedConstellations(folder));
    const page = renderHook(() => useSavedConstellations(folder));
    await waitFor(() => expect([map.result.current.status, page.result.current.status]).toEqual(['ready', 'ready']));

    for (const round of [1, 2]) {
      let removed!: Awaited<ReturnType<typeof page.result.current.deleteConstellation>>;
      await act(async () => { removed = await page.result.current.deleteConstellation(FIRST); });
      expect([names(map.result.current), names(page.result.current)], `round ${round}`).toEqual([['Second'], ['Second']]);
      await act(async () => { await restoreConstellation(folder, removed!); });
      expect(JSON.stringify(disk), `round ${round}`).toBe(before);
      expect([names(map.result.current), names(page.result.current)]).toEqual([['First', 'Second'], ['First', 'Second']]);
    }

    let removed!: Awaited<ReturnType<typeof page.result.current.deleteConstellation>>;
    await act(async () => { removed = await page.result.current.deleteConstellation(FIRST); });
    disk = { ...disk, folders: [set(SECOND, 'Renamed since', 1)] };
    await act(async () => { await restoreConstellation(folder, removed!); });
    expect(names(page.result.current)).toEqual(['First', 'Renamed since']);
  });

  it('keeps the fields it does not know when a set is saved again', async () => {
    const uid = '33333333-3333-4333-8333-333333333333';
    const saved = { id: '44444444-4444-4444-8444-444444444444', folderId: FIRST, order: 0, label: 'Review', pinned: true, target: { kind: 'ontology' as const, uid, lastKnownPath: 'capabilities/review', line: 3 } };
    disk = { ...disk, note: 'kept', folders: [{ ...set(FIRST, 'First', 0), ...{ colour: 'red' } }], items: [saved] } as LibraryCollections;
    const folder = handle('vault');
    const { result } = renderHook(() => useSavedConstellations(folder));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.saveConstellation({ id: FIRST, name: 'Renamed', purpose: '', members: [{ uid, lastKnownPath: 'capabilities/moved', label: 'Moved' }] });
    });
    expect(disk).toMatchObject({
      note: 'kept',
      folders: [{ name: 'Renamed', colour: 'red' }],
      items: [{ id: saved.id, label: 'Moved', pinned: true, target: { lastKnownPath: 'capabilities/moved', line: 3 } }],
    });
  });

  it('deletes from the latest file when it changed outside, and says nothing left when the set is already gone', async () => {
    const folder = handle('vault');
    const { result } = renderHook(() => useSavedConstellations(folder));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    disk = { ...disk, folders: [set(FIRST, 'First', 0), set(SECOND, 'Renamed outside', 1)] };
    await act(async () => { await result.current.deleteConstellation(FIRST); });
    expect(disk.folders.map((folder) => folder.name)).toEqual(['Renamed outside']);
    await act(async () => { expect(await result.current.deleteConstellation(FIRST)).toBeNull(); });
  });
});
