import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { RowChanges } from './recheck-changes';
import { useRecheckLines } from './use-recheck-lines';

const git = vi.hoisted(() => ({ diffs: vi.fn(), questions: [] as ({ ask: () => Promise<unknown> } | null)[] }));
vi.mock('@/shared/lib/git/tauri-recheck', () => ({ gitRecheckDiffs: git.diffs }));
vi.mock('@/features/vault-ontology', () => ({
  useOpenFolderRoot: () => '/vault',
  useGitAnswer: (question: { ask: () => Promise<unknown> } | null) => {
    git.questions.push(question);
    return { value: null, status: 'reading' };
  },
}));

const changes: RowChanges = { commits: [], areCommitsRead: true, files: [{ path: 'src/new.ts', earlierNames: ['src/old.ts'] }], areFilesRead: true, comparedFrom: 'a'.repeat(40), source: '/code', key: 'one' };
const askOf = (asked: RowChanges) => {
  renderHook(() => useRecheckLines(asked));
  return git.questions.at(-1)!.ask();
};

beforeEach(() => {
  clearArrivalMemory();
  git.diffs.mockReset();
  git.questions.length = 0;
});

it('reads each file under every name it had, once until it changes again', async () => {
  const read = [{ path: 'src/new.ts', refused: false, diff: 'x' }];
  git.diffs.mockResolvedValue(read);
  expect(await askOf(changes)).toEqual({ value: read });
  expect(git.diffs).toHaveBeenCalledWith('/vault', [{ commit: 'a'.repeat(40), path: 'src/new.ts', earlierNames: ['src/old.ts'], source: '/code' }], 1000);
  await askOf(changes);
  expect(git.diffs).toHaveBeenCalledTimes(1);
  await askOf({ ...changes, key: 'two' });
  expect(git.diffs).toHaveBeenCalledTimes(2);
});

it('asks again for a file Git could not read, and nothing where there is no commit to compare from', async () => {
  git.diffs.mockResolvedValue([{ path: 'src/new.ts', refused: false, diff: null }]);
  await askOf(changes);
  await askOf(changes);
  expect(git.diffs).toHaveBeenCalledTimes(2);
  const { result } = renderHook(() => useRecheckLines({ ...changes, comparedFrom: null }));
  expect(git.questions.at(-1)).toBeNull();
  expect(result.current).toEqual({ lines: null, isRead: true });
  expect(renderHook(() => useRecheckLines({ ...changes, comparedFrom: null, areFilesRead: false })).result.current.isRead).toBe(false);
});
