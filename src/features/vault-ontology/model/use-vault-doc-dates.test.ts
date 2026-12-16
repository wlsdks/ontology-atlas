import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { createFakeGitDates, pathsAskedToDate, type FakeGitDates } from '@/tests/helpers/fake-git-dates';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { VaultDoc, VaultManifest } from '@/entities/docs-vault';
import type { GitChangeEntry, GitDatesSince, GitDiffResult, GitPathLastChange } from '@/shared/lib/git/tauri-git';

const mocks = vi.hoisted(() => ({
  vault: {
    status: 'loaded',
    manifest: null as VaultManifest | null,
    handle: { rootPath: '/vaults/atlas' } as unknown,
  },
  datesSince: vi.fn(),
  diff: vi.fn(),
}));

vi.mock('@/entities/vault-session/model/vault-provider/LocalVaultProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/LocalVaultProvider')>()),
  useLocalVault: () => mocks.vault,
  useLocalVaultState: () => mocks.vault,
  useLocalVaultActions: () => mocks.vault,
}));
vi.mock('@/shared/lib/git/tauri-git', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/git/tauri-git')>()),
  gitDatesSince: (...args: unknown[]) => mocks.datesSince(...args),
  gitDiff: (...args: unknown[]) => mocks.diff(...args),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: (handle: { rootPath?: string }) => handle.rootPath,
}));

import { useVaultDocDates } from './use-vault-doc-freshness';

/** Every file was written a moment ago — a clone, a checkout, a restored backup. */
const LANDED = '2026-09-26T00:30:00.000Z';

function doc(slug: string, updatedAt = LANDED): VaultDoc {
  return {
    path: `${slug}.md`,
    slug,
    title: slug,
    tags: [],
    frontmatter: { slug, kind: slug.split('/')[0]!.replace(/s$/, '') },
    updatedAt,
    linksOut: [],
  };
}

function manifest(docs: VaultDoc[]): VaultManifest {
  return { version: '1', generatedAt: LANDED, docs, backlinkSources: {}, tags: {}, tree: { name: 'root', path: '', type: 'dir', children: [] } };
}

let git: FakeGitDates;
function commit(path: string, lastChangedAt: string): void {
  git.documents.set(path, { path, exists: true, isDir: false, lastChangedAt } satisfies GitPathLastChange);
}
const change = (path: string): GitChangeEntry => ({ path, status: 'modified', kind: null, slug: path.replace(/\.md$/, ''), renamedFrom: null });
const diff = (paths: string[]): GitDiffResult => ({
  count: paths.length,
  files: paths.map(change),
  diff: '',
  tooLarge: false,
  summary: '',
  counts: { added: 0, modified: paths.length, deleted: 0, renamed: 0, total: paths.length },
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

let folder = 0;
beforeEach(() => {
  git = createFakeGitDates();
  mocks.datesSince.mockReset();
  mocks.datesSince.mockImplementation(git.since);
  mocks.diff.mockReset();
  // The settled walk is shared page-wide, so each test opens its own folder.
  folder += 1;
  mocks.vault = { ...mocks.vault, handle: { rootPath: `/vaults/atlas-${folder}` } };
});

describe('useVaultDocDates', () => {
  it('claims no date while Git is first asked, then dates each document by Git', async () => {
    mocks.vault = { ...mocks.vault, manifest: manifest([doc('capabilities/git-history'), doc('capabilities/library')]) };
    commit('capabilities/git-history.md', '2026-09-22T10:05:00+09:00');
    commit('capabilities/library.md', '2026-09-22T10:05:00+09:00');
    const answer = deferred<void>();
    mocks.datesSince.mockImplementation((root, ask) => answer.promise.then(() => git.since(root, ask)));
    mocks.diff.mockResolvedValue(diff(['capabilities/library.md']));

    const { result } = renderHook(() => useVaultDocDates());
    // Before Git answers, the files' own dates (all "just now") are not handed out as change dates.
    expect(result.current.reading).toBe(true);
    expect(result.current.index.size).toBe(0);

    await act(async () => answer.resolve());
    await waitFor(() => expect(result.current.reading).toBe(false));
    expect(result.current.index.get('capabilities/git-history')).toBe('2026-09-22T10:05:00+09:00');
    // Edited since its last commit: the edit is the change.
    expect(result.current.index.get('capabilities/library')).toBe(LANDED);
    expect(git.asks).toEqual([
      { root: `/vaults/atlas-${folder}`, history: null, vaultPaths: ['capabilities/git-history.md', 'capabilities/library.md'], repoPaths: [], seenRepoPaths: [] },
    ]);
    expect(mocks.diff).toHaveBeenCalledWith(`/vaults/atlas-${folder}`, { includePatch: false });
  });

  it('keeps the last answer across a re-read of the same folder, dating only a rewritten file by its file', async () => {
    mocks.vault = { ...mocks.vault, manifest: manifest([doc('capabilities/git-history'), doc('capabilities/library')]) };
    commit('capabilities/git-history.md', '2026-09-22T10:05:00+09:00');
    commit('capabilities/library.md', '2026-09-23T10:05:00+09:00');
    mocks.diff.mockResolvedValue(diff([]));
    const { result, rerender } = renderHook(() => useVaultDocDates());
    await waitFor(() => expect(result.current.reading).toBe(false));

    // The watcher re-reads the folder after one document is written; Git has not answered again.
    const rewritten = '2026-09-26T01:00:00.000Z';
    mocks.datesSince.mockReturnValue(new Promise<GitDatesSince>(() => {}));
    mocks.vault = { ...mocks.vault, manifest: manifest([doc('capabilities/git-history'), doc('capabilities/library', rewritten)]) };
    rerender();

    expect(result.current.reading).toBe(false);
    expect(result.current.index.get('capabilities/git-history')).toBe('2026-09-22T10:05:00+09:00');
    expect(result.current.index.get('capabilities/library')).toBe(rewritten);
  });

  it('asks Git to date no path after a save, and one path after one new document', async () => {
    const docs = [doc('capabilities/git-history'), doc('capabilities/library')];
    mocks.vault = { ...mocks.vault, manifest: manifest(docs) };
    for (const { path } of docs) commit(path, '2026-09-22T10:05:00+09:00');
    mocks.diff.mockResolvedValue(diff([]));
    const { result, rerender } = renderHook(() => useVaultDocDates());
    await waitFor(() => expect(result.current.reading).toBe(false));

    git.asks.length = 0;
    const rewritten = '2026-09-26T01:00:00.000Z';
    mocks.diff.mockResolvedValue(diff(['capabilities/library.md']));
    mocks.vault = { ...mocks.vault, manifest: manifest([docs[0]!, doc('capabilities/library', rewritten)]) };
    rerender();
    await waitFor(() => expect(git.asks).toHaveLength(1));
    expect(pathsAskedToDate(git)).toEqual([]);
    expect(result.current.index.get('capabilities/library')).toBe(rewritten);

    mocks.vault = { ...mocks.vault, manifest: manifest([...docs, doc('capabilities/agents')]) };
    rerender();
    await waitFor(() => expect(pathsAskedToDate(git)).toEqual(['capabilities/agents.md']));
  });

  it('dates every document again once a commit made outside Atlas is noticed on the way back to the window', async () => {
    mocks.vault = { ...mocks.vault, manifest: manifest([doc('capabilities/library')]) };
    commit('capabilities/library.md', '2026-09-22T10:05:00+09:00');
    mocks.diff.mockResolvedValue(diff(['capabilities/library.md']));
    const { result } = renderHook(() => useVaultDocDates());
    await waitFor(() => expect(result.current.index.get('capabilities/library')).toBe(LANDED));

    git.history = 'h2';
    commit('capabilities/library.md', '2026-09-26T09:00:00+09:00');
    mocks.diff.mockResolvedValue(diff([]));
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.index.get('capabilities/library')).toBe('2026-09-26T09:00:00+09:00'));
  });

  it('keeps the dates on screen while history keeps moving, and asks again once it stands', async () => {
    mocks.vault = { ...mocks.vault, manifest: manifest([doc('capabilities/library')]) };
    commit('capabilities/library.md', '2026-09-22T10:05:00+09:00');
    mocks.diff.mockResolvedValue(diff([]));
    const { result, rerender } = renderHook(() => useVaultDocDates());
    await waitFor(() => expect(result.current.index.get('capabilities/library')).toBe('2026-09-22T10:05:00+09:00'));

    mocks.datesSince.mockResolvedValue({ history: null, reset: true, rows: [] } satisfies GitDatesSince);
    mocks.datesSince.mockClear();
    mocks.vault = { ...mocks.vault, manifest: manifest([doc('capabilities/library')]) };
    rerender();
    await waitFor(() => expect(mocks.datesSince).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current.index.get('capabilities/library'), 'never the file date of a checkout').toBe('2026-09-22T10:05:00+09:00');

    git.history = 'h2';
    commit('capabilities/library.md', '2026-09-26T09:00:00+09:00');
    mocks.datesSince.mockImplementation(git.since);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.index.get('capabilities/library')).toBe('2026-09-26T09:00:00+09:00'));
  });

  it('starts a reader mounted after Git answered from that answer, asking Git nothing more', async () => {
    mocks.vault = { ...mocks.vault, manifest: manifest([doc('capabilities/git-history')]) };
    commit('capabilities/git-history.md', '2026-09-22T10:05:00+09:00');
    mocks.diff.mockResolvedValue(diff([]));
    const first = renderHook(() => useVaultDocDates());
    await waitFor(() => expect(first.result.current.reading).toBe(false));

    // Back to the map, or on to Analysis: a new reader of the same folder read.
    const second = renderHook(() => useVaultDocDates());
    expect(second.result.current.reading).toBe(false);
    expect(second.result.current.index.get('capabilities/git-history')).toBe('2026-09-22T10:05:00+09:00');
    expect(git.asks).toHaveLength(1);
  });

  it('keeps the files’ dates for a folder Git cannot read', async () => {
    mocks.vault = { ...mocks.vault, manifest: manifest([doc('capabilities/git-history')]) };
    mocks.datesSince.mockRejectedValue('git-repo-missing: ');
    mocks.diff.mockRejectedValue('git-repo-missing: ');
    const { result } = renderHook(() => useVaultDocDates());

    await waitFor(() => expect(result.current.reading).toBe(false));
    expect(result.current.index.get('capabilities/git-history')).toBe(LANDED);
  });

  it('reads the manifest at once when the folder has no path to ask Git about', () => {
    mocks.vault = { ...mocks.vault, handle: {}, manifest: manifest([doc('capabilities/git-history')]) };
    const { result } = renderHook(() => useVaultDocDates());

    expect(result.current.reading).toBe(false);
    expect(result.current.index.get('capabilities/git-history')).toBe(LANDED);
    expect(mocks.datesSince).not.toHaveBeenCalled();
  });
});
