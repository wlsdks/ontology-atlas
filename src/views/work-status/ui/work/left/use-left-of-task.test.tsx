import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { useLeftOfTask } from './use-left-of-task';

const git = vi.hoisted(() => ({ readWorkStatus: vi.fn(), readWorktreeActivity: vi.fn() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async (original) => ({ ...(await original<object>()), ...git }));
afterEach(() => vi.clearAllMocks());

const ofShop = { ...startedTask, repository: '/dev/shop', folder: '/dev/shop-worktrees/cart' };
type Of = Parameters<typeof useLeftOfTask>[2];
const openProject: Of = { worktrees: [], activity: new Map(), baseBranch: 'main', visible: true, reading: false };
const row = { id: 'cart', path: ofShop.folder, branch: 'cart', missing: false, standing: 'ahead', ahead: 1, agentProcesses: [] as unknown[] };
const answers = (patch: Partial<typeof row> = {}) => git.readWorkStatus.mockResolvedValue({ kind: 'ok', value: { baseBranch: 'develop', worktrees: [{ ...row, ...patch }] } });
const holds = (uncommitted: number | null, whole = true) => ({ kind: 'ok', value: { uncommitted, whole, onBase: false, inBase: false, commits: [{}], unpushed: 1 } });

it('tells what a task of another project left, by the base branch of that project, and asks again as its changes are read anew', async () => {
  answers();
  git.readWorktreeActivity.mockResolvedValue(holds(2));
  const { result, rerender } = renderHook(({ changes }) => useLeftOfTask(ofShop, changes, openProject), { initialProps: { changes: {} } });
  await waitFor(() => expect(result.current.trees[0]?.left).toEqual({ is: 'uncommitted', count: 2 }));
  expect(result.current.base).toBe('develop');
  expect(git.readWorktreeActivity).toHaveBeenCalledWith('/dev/shop', 'cart', 'develop');
  expect(result.current.trees[0]!.id, 'the open project may have a worktree of that name').not.toBe('cart');
  git.readWorktreeActivity.mockResolvedValue(holds(0));
  rerender({ changes: {} });
  await waitFor(() => expect(result.current.trees[0]?.left).toEqual({ is: 'here', count: 1 }));
});

it('advises no step while another agent stands in the worktree, and keeps none of the task before', async () => {
  answers();
  git.readWorktreeActivity.mockResolvedValue(holds(2));
  const { result, rerender } = renderHook(({ task }) => useLeftOfTask(task, 'read', openProject), { initialProps: { task: ofShop as StartedTask } });
  await waitFor(() => expect(result.current.trees).toHaveLength(1));
  // Its own agent has ended, so the one there is another's.
  answers({ path: '/dev/shop-worktrees/pay', agentProcesses: [{}] });
  rerender({ task: { ...ofShop, id: 'pay', folder: '/dev/shop-worktrees/pay', terminals: [] } });
  expect(result.current.trees).toEqual([]);
  await waitFor(() => expect(git.readWorkStatus).toHaveBeenCalledTimes(2));
  expect(git.readWorktreeActivity).toHaveBeenCalledTimes(1);
});

it('asks nothing itself for a task of the open project, and nothing before its changes were read', () => {
  const activity = new Map([['cart', holds(1).value]]) as unknown as Of['activity'];
  const { result, rerender } = renderHook(({ monitor, changes }) => useLeftOfTask(ofShop, changes, monitor), { initialProps: { monitor: { ...openProject, worktrees: [row] as unknown as Of['worktrees'], activity }, changes: 'read' as string | null } });
  expect(result.current).toMatchObject({ base: 'main', trees: [{ id: 'cart', left: { is: 'uncommitted', count: 1 } }] });
  rerender({ monitor: openProject, changes: null });
  expect(git.readWorkStatus).not.toHaveBeenCalled();
});
