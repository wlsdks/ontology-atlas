import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { openAppDisk, type AppDisk } from '@/tests/helpers/app-disk';

import { readResetRun } from './reset-runs';
import { useOntologyReset, type ClearedConcepts } from './use-ontology-reset';

const session = vi.hoisted(() => ({ handle: null as unknown, manifest: null as unknown, refresh: async () => {}, marked: new Set<string>() }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVault: () => ({ status: 'loaded', handle: session.handle, manifest: session.manifest, refresh: session.refresh, markSelfWrite: (slug: string, { isEdit = true } = {}) => void session.marked.add(isEdit ? `edited ${slug}` : slug), unmarkSelfWrite: (slug: string) => void session.marked.delete(slug) }),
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
  session.marked.clear();
});
afterEach(() => vi.unstubAllGlobals());

const kept = () => disk.paths().filter((path) => path.endsWith('.md') && path.includes('/removed/'));

it('offers the whole clear after one that stopped partway was pressed again', async () => {
  vi.spyOn(Date.prototype, 'toISOString').mockReturnValueOnce('2026-12-01T10:00:00.000Z');
  const { result, rerender } = renderHook(() => useOntologyReset());
  disk.before(({ command, path }) => {
    if (command === 'write_vault_text_file' && path.endsWith('notes/b.md')) throw new Error('disk full');
  });
  await act(() => expect(result.current.clear(NOTES)).rejects.toThrow('disk full'));
  disk.before(null);
  rerender();

  let cleared: ClearedConcepts | undefined;
  await act(async () => { cleared = await result.current.clear(NOTES); });
  rerender();

  expect(cleared).toEqual({ stamp: '20261201-100000', moved: NOTES });
  await waitFor(() => expect(result.current.undoable).toEqual(cleared));
});

it('puts a clear back once when Undo is pressed twice, from two screens', async () => {
  const first = renderHook(() => useOntologyReset());
  const second = renderHook(() => useOntologyReset());
  let cleared: ClearedConcepts | undefined;
  await act(async () => { cleared = await first.result.current.clear(NOTES); });
  expect(kept()).toHaveLength(3);
  await act(async () => {
    const running = first.result.current.undo(cleared!);
    expect(second.result.current.undo(cleared!)).toBeNull();
    expect(await running).toMatchObject({ restored: NOTES, failed: [] });
  });
  expect(kept()).toEqual([]);
});

it('answers for each document before the folder can show it changed, and for none that did not', async () => {
  const { result } = renderHook(() => useOntologyReset());
  const seen: [string, boolean][] = [];
  // A read of the folder may land at any command; by then the change about to happen is the app's own.
  disk.before(({ command, path }) => {
    if (path.includes('/removed/') || !['remove_vault_entry', 'write_vault_text_file'].includes(command)) return;
    const slug = path.replace(/\.md$/, '');
    if (slug.startsWith('notes/')) seen.push([slug, session.marked.has(slug)]);
    if (command === 'write_vault_text_file' && slug === 'notes/b') throw new Error('locked');
  });
  let cleared: ClearedConcepts | undefined;
  await act(async () => { cleared = await result.current.clear(NOTES); });
  session.marked.clear();
  await act(async () => { await result.current.undo(cleared!); });
  expect(seen).toEqual([...NOTES, ...NOTES].map((path) => [path.replace('.md', ''), true]));
  expect([...session.marked]).toEqual(['notes/a', 'notes/c']);
});

it('says how far a run is, and reads the copies again only at its end', async () => {
  const { result, rerender } = renderHook(() => useOntologyReset());
  let cleared: ClearedConcepts | undefined;
  await act(async () => { cleared = await result.current.clear(NOTES); });
  expect(result.current.run).toBeNull();
  await act(() => new Promise((done) => setTimeout(done)));
  disk.calls.length = 0;
  const said: unknown[] = [];
  disk.before(({ command, path }) => {
    if (command !== 'write_vault_text_file' || path.includes('/removed/')) return;
    said.push(readResetRun(disk.folder));
    // The folder is read again in the middle, as the watcher does.
    readFolder();
    rerender();
  });
  await act(async () => { await result.current.undo(cleared!); });
  expect(said).toEqual([0, 1, 2].map((done) => ({ act: 'undo', done, total: 3 })));
  expect(disk.calls.filter(({ command, path }) => command.startsWith('read') && path.includes('/removed/') && path.endsWith('.md'))).toHaveLength(3);
});

it('keeps the count standing until the folder has been read again', async () => {
  const said: unknown[] = [];
  session.refresh = async () => { said.push(readResetRun(disk.folder)); readFolder(); };
  const { result } = renderHook(() => useOntologyReset());
  let cleared: ClearedConcepts | undefined;
  await act(async () => { cleared = await result.current.clear(NOTES); });
  await act(async () => { await result.current.undo(cleared!); });
  expect(said).toEqual(['clear', 'undo'].map((ran) => ({ act: ran, done: 3, total: 3 })));
});

it('leaves a concept that was written after the person was asked', async () => {
  const { result, rerender } = renderHook(() => useOntologyReset());
  const asked = result.current.conceptPaths;
  disk.write('notes/d.md', note('notes/d.md'));
  readFolder();
  rerender();
  let cleared: ClearedConcepts | undefined;
  await act(async () => { cleared = await result.current.clear(asked); });
  expect(cleared!.moved).toEqual(NOTES);
  expect(disk.text('notes/d.md')).toBe(note('notes/d.md'));
});

it('clears the rest when a concept left the folder after the person was asked', async () => {
  const { result } = renderHook(() => useOntologyReset());
  let cleared: ClearedConcepts | undefined;
  await act(async () => { cleared = await result.current.clear(['notes/gone.md', ...NOTES]); });
  expect(cleared!.moved).toEqual(NOTES);
});
