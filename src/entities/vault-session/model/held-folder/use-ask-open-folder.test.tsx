import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { codedFailure } from '@/shared/lib/failures/failure-code';

let identity: { revision: number } | null = { revision: 1 };
vi.mock('../vault-provider/use-open-folder-manifest', () => ({ useOpenFolderManifest: () => identity }));
vi.mock('./held-open', () => ({ heldFolderOf: (held: unknown) => (held ? { identity: held } : null) }));

const { useAskOpenFolder } = await import('./use-ask-open-folder');

describe('useAskOpenFolder', () => {
  it('asks again the moment the page commits the revision a save passed, not on a later poll', async () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = renderHook(() => useAskOpenFolder());
      const asked: number[] = [];
      const answer = result.current(async (at) => {
        const { revision } = at as unknown as { revision: number };
        asked.push(revision);
        if (revision === 1) throw codedFailure('stale-revision');
        return 'answered';
      });
      await act(async () => {});
      expect(asked).toEqual([1]);
      identity = { revision: 2 };
      await act(async () => rerender());
      await expect(answer).resolves.toBe('answered');
      expect(asked).toEqual([1, 2]);
    } finally {
      vi.useRealTimers();
      identity = { revision: 1 };
    }
  });

  it('gives the refusal back when no newer revision comes within the wait', async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useAskOpenFolder());
      const answer = result.current(async () => {
        throw codedFailure('stale-revision');
      });
      const settled = expect(answer).rejects.toMatchObject({ code: 'stale-revision' });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });
});
