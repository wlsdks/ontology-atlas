import { renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  read: vi.fn(),
}));

vi.mock('@/shared/lib/project-source/tauri-harness-experiments', () => ({
  readHarnessExperiments: mocks.read,
  readHarnessExperimentText: vi.fn(),
}));
vi.mock('@/shared/lib/project-source/project-source-store', () => ({
  createVaultFileProjectSourceStore: (handle: FileSystemDirectoryHandle) => ({
    list: (slug: string) => mocks.list(handle, slug),
  }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { root?: string } | null) => handle?.root ?? null,
}));

import { codedFailure } from '@/shared/lib/failures/failure-code';
import type { ExperimentRecords } from '@/shared/lib/project-source/agent-file-scan-protocol';

import { useHarnessExperiments } from './use-harness-experiments';

const HANDLE = { root: '/vault' } as unknown as FileSystemDirectoryHandle;
const SLUGS = ['shop'];

const listOf = (...files: string[]): ExperimentRecords => ({
  records: files.map((file) => ({
    file,
    title: file,
    date: file.slice(0, 10),
    verdict: { kind: 'none' },
    subjects: [],
    metrics: [],
    links: [],
    followedUp: null,
    cites: [],
    citedBy: [],
  })),
  notRead: [],
  moreNotRead: 0, inTheCloud: 0,
});

beforeEach(() => {
  mocks.list.mockReset();
  mocks.read.mockReset();
  mocks.list.mockResolvedValue({ status: 'ok', bindings: [{ rootPath: '/repo' }] });
});

describe('useHarnessExperiments across reads', () => {
  it('keeps the first list through a failed read and replaces it with the next one that works', async () => {
    const first = listOf('2026-12-19-a.md');
    const third = listOf('2026-12-20-b.md', '2026-12-19-a.md');
    mocks.read
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(codedFailure('harness-read-failed', 'docs/experiments: Permission denied (os error 13)'))
      .mockResolvedValueOnce(third);

    const { result, rerender } = renderHook(({ nonce }) => useHarnessExperiments(HANDLE, SLUGS, nonce), { initialProps: { nonce: 0 } });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(result.current.state).toMatchObject({ status: 'ready', list: first });
    expect(mocks.read).toHaveBeenCalledWith('/vault', 'shop');

    rerender({ nonce: 1 });
    await waitFor(() => expect(result.current.state.status).toBe('failed'));
    const failed = result.current.state;
    if (failed.status !== 'failed') throw new Error('expected a failed read');
    expect(failed.reason).toContain('Permission denied');
    expect(failed.held?.list).toBe(first);
    expect(result.current.drawn).toBe(true);

    rerender({ nonce: 2 });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(result.current.state).toMatchObject({ status: 'ready', list: third });
    expect(mocks.read).toHaveBeenCalledTimes(3);
  });

  it('holds no list when the very first read fails', async () => {
    mocks.read.mockRejectedValueOnce(codedFailure('harness-read-failed', 'gone'));
    const { result } = renderHook(() => useHarnessExperiments(HANDLE, SLUGS, 0));
    await waitFor(() => expect(result.current.state.status).toBe('failed'));
    expect(result.current.state).toMatchObject({ status: 'failed', held: null });
    expect(result.current.drawn).toBe(false);
  });
});
