import { renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { buildRecheck } from './recheck';
import { useRecheckBoard } from './use-recheck-board';

const git = vi.hoisted(() => ({ causes: vi.fn() }));

vi.mock('use-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => ({ handle: { rootPath: '/vault' }, manifest: { docs: [] } }),
  useVaultSessionIdentityScope: () => 'vault',
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { rootPath: string }) => handle.rootPath,
}));
vi.mock('@/shared/lib/navigation/route-arrival-memory', () => ({
  useArrivalMemory: <T,>(_key: string | null, fallback: T) => useState(fallback),
}));
vi.mock('@/shared/lib/git/tauri-recheck', () => ({
  gitRecheckCauses: git.causes,
  gitRecheckCommit: vi.fn(),
  gitRecheckState: vi.fn(async () => null),
  gitRecheckUndo: vi.fn(),
}));

const SHA = 'a'.repeat(40);
const recheck = buildRecheck({
  locale: 'en',
  nodes: [{ id: 'capability:parser', title: 'Parser', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/parser'] }] as never,
  reviewRows: [],
  stalePaths: new Map([['capability:parser', { path: 'src/parse.rs', gone: false, commit: SHA, changedAt: '2026-12-16T05:02:00Z' }]]),
});

const reviews = { busy: false, marks: {}, confirm: vi.fn(), release: vi.fn(), undo: vi.fn(), undoable: () => false };

describe('useRecheckBoard', () => {
  it('says the commits behind the rows could not be read, instead of rows that simply have none', async () => {
    git.causes.mockRejectedValue(new Error('git refused'));
    const { result } = renderHook(() => useRecheckBoard(recheck, reviews));
    await waitFor(() => expect(result.current.readingCauses).toBe(false));
    expect(result.current.causesUnread).toBe(true);
  });

  it('reads as known once Git answers', async () => {
    git.causes.mockResolvedValue([{ commit: SHA, subject: 'feat: parse', committedAt: '2026-12-16T05:02:00Z' }]);
    const { result } = renderHook(() => useRecheckBoard(recheck, reviews));
    await waitFor(() => expect(result.current.readingCauses).toBe(false));
    expect(result.current.causesUnread).toBe(false);
  });
});
