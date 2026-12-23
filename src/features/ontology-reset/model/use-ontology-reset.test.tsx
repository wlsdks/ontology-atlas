import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { openAppDisk, type AppDisk } from '@/tests/helpers/app-disk';

import { useOntologyReset, type ClearedConcepts } from './use-ontology-reset';

const session = vi.hoisted(() => ({ handle: null as unknown, manifest: null as unknown, refresh: async () => {} }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVault: () => ({ status: 'loaded', handle: session.handle, manifest: session.manifest, refresh: session.refresh, markSelfWrite: () => {} }),
}));
vi.mock('@/entities/local-fs-handle', () => ({ verifyHandlePermission: async () => 'granted' }));

const NOTES = ['notes/a.md', 'notes/b.md', 'notes/c.md'];
const note = (path: string) => `---\nkind: element\ntitle: ${path}\n---\n`;
let disk: AppDisk;

const readFolder = () => {
  session.manifest = { docs: disk.paths().filter((path) => path.startsWith('notes/')).map((path) => ({ path, frontmatter: { kind: 'element' } })) };
};

beforeEach(() => {
  disk = openAppDisk(Object.fromEntries(NOTES.map((path) => [path, note(path)])));
  session.handle = disk.folder;
  session.refresh = async () => readFolder();
  readFolder();
});
afterEach(() => vi.unstubAllGlobals());

const kept = () => disk.paths().filter((path) => path.endsWith('.md') && path.includes('/removed/'));

it('offers the whole clear after one that stopped partway was pressed again', async () => {
  vi.spyOn(Date.prototype, 'toISOString').mockReturnValueOnce('2026-12-01T10:00:00.000Z');
  const { result, rerender } = renderHook(() => useOntologyReset());
  disk.before(({ command, path }) => {
    if (command === 'write_vault_text_file' && path.endsWith('notes/b.md')) throw new Error('disk full');
  });
  await act(() => expect(result.current.clear()).rejects.toThrow('disk full'));
  disk.before(null);
  rerender();

  let cleared: ClearedConcepts | undefined;
  await act(async () => { cleared = await result.current.clear(); });
  rerender();

  expect(cleared).toEqual({ stamp: '20261201-100000', moved: NOTES });
  await waitFor(() => expect(result.current.undoable).toEqual(cleared));
});

it('puts a clear back once when Undo is pressed twice, from two screens', async () => {
  const first = renderHook(() => useOntologyReset());
  const second = renderHook(() => useOntologyReset());
  let cleared: ClearedConcepts | undefined;
  await act(async () => { cleared = await first.result.current.clear(); });
  expect(kept()).toHaveLength(3);
  await act(async () => {
    const running = first.result.current.undo(cleared!);
    expect(second.result.current.undo(cleared!)).toBeNull();
    expect(await running).toMatchObject({ restored: NOTES, failed: [] });
  });
  expect(kept()).toEqual([]);
});
