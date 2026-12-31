import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { AgentStanding } from '@/shared/contract/task-asks';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { changesIn } from '../../../model/work/task-changes.fixture';
import { useLeftOfTasks } from './use-left-of-tasks';

const git = vi.hoisted(() => ({ readWorkStatus: vi.fn(), readWorktreeActivity: vi.fn() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async (original) => ({ ...(await original<object>()), ...git }));
// The page's one reader stops as the last screen that asks goes.
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

let count = 0;
const taskIn = (repository: string, name: string): StartedTask => ({ ...startedTask, id: `${name}-${(count += 1)}`, repository, folder: `${repository}-worktrees/${name}` });
type Of = Parameters<typeof useLeftOfTasks>[1];
const openProject: Of = { worktrees: [], activity: new Map(), baseBranch: 'main', visible: true, reading: false };
const row = { id: 'cart', branch: 'cart', missing: false, standing: 'ahead', ahead: 1, agentProcesses: [] as unknown[] };
const holds = (uncommitted: number | null, whole = true) => ({ kind: 'ok', value: { uncommitted, whole, onBase: false, inBase: false, commits: [{}], unpushed: 1 } });
const answers = (tasks: readonly StartedTask[], patch: Partial<typeof row> = {}) =>
  git.readWorkStatus.mockImplementation((repository: string) => Promise.resolve({ kind: 'ok', value: { baseBranch: 'develop', worktrees: tasks.filter((task) => task.repository === repository).map(({ folder }) => ({ ...row, path: folder, ...patch })) } }));
const read = (tasks: readonly StartedTask[], patch: { open?: StartedTask; changes?: TaskChangesRead; standings?: Record<string, AgentStanding> } = {}) => ({ tasks, open: patch.open ?? null, changes: patch.changes ?? null, standings: patch.standings ?? {} });

it('tells what each task of the other projects left, the project of the open one first', async () => {
  const [cart, pay] = [taskIn('/dev/shop', 'cart'), taskIn('/dev/bank', 'pay')];
  answers([cart, pay]);
  git.readWorktreeActivity.mockResolvedValue(holds(2));
  const { result } = renderHook(() => useLeftOfTasks(read([cart, pay], { open: pay }), openProject));
  await waitFor(() => expect(result.current(cart).trees[0]?.left).toEqual({ is: 'uncommitted', count: 2 }));
  expect(result.current(pay)).toMatchObject({ base: 'develop', trees: [{ left: { is: 'uncommitted' } }] });
  expect(result.current(cart).trees[0]!.id, 'the open project may have a worktree of that name').not.toBe('cart');
  expect(git.readWorkStatus.mock.calls).toEqual([['/dev/bank'], ['/dev/shop']]);
});

it('asks a project again only as a turn in it ends or the changes of its open task are read anew', async () => {
  const [cart, pay] = [taskIn('/dev/shop', 'cart'), taskIn('/dev/bank', 'pay')];
  answers([cart, pay]);
  git.readWorktreeActivity.mockResolvedValue(holds(0));
  const terminal = cart.terminals[0]!.id;
  const [before, after] = ['2026-12-31T09:00:00Z', '2026-12-31T09:05:00Z'].map((turnEndedAt) => ({ [terminal]: { task: cart.id, terminal, turnEndedAt } as unknown as AgentStanding }));
  const { result, rerender } = renderHook((props: ReturnType<typeof read>) => useLeftOfTasks(props, openProject), { initialProps: read([cart], { standings: before }) });
  await waitFor(() => expect(result.current(cart).trees[0]?.left).toEqual({ is: 'here', count: 1 }));
  rerender(read([cart], { standings: before }));
  // An answer that says only why it was not read is made anew on each look.
  rerender(read([cart], { standings: before, open: cart, changes: { kind: 'unread', why: 'failed' } }));
  expect(git.readWorkStatus).toHaveBeenCalledTimes(1);
  git.readWorktreeActivity.mockResolvedValue(holds(3));
  rerender(read([cart], { standings: after }));
  await waitFor(() => expect(result.current(cart).trees[0]?.left).toEqual({ is: 'uncommitted', count: 3 }));
  rerender(read([cart], { standings: after, open: cart, changes: changesIn([]) }));
  await waitFor(() => expect(git.readWorkStatus).toHaveBeenCalledTimes(3));
});

it('says nothing of a worktree where another agent than its own stands', async () => {
  const pay = { ...taskIn('/dev/bank', 'pay'), terminals: [] };
  answers([pay], { agentProcesses: [{}] });
  const { result } = renderHook(() => useLeftOfTasks(read([pay]), openProject));
  await waitFor(() => expect(git.readWorkStatus).toHaveBeenCalledTimes(1));
  expect(result.current(pay).trees).toEqual([]);
  expect(git.readWorktreeActivity).not.toHaveBeenCalled();
});

it('asks nothing itself for a task of the open project, and nothing while the window is hidden', () => {
  const [here, there] = [taskIn('/dev/atlas', 'cart'), taskIn('/dev/bank', 'pay')];
  const activity = new Map([['cart', holds(1).value]]) as unknown as Of['activity'];
  const { result } = renderHook(() => useLeftOfTasks(read([here]), { ...openProject, worktrees: [{ ...row, path: here.folder }] as unknown as Of['worktrees'], activity }));
  expect(result.current(here)).toMatchObject({ base: 'main', trees: [{ id: 'cart', left: { is: 'uncommitted', count: 1 } }] });
  renderHook(() => useLeftOfTasks(read([there]), { ...openProject, visible: false }));
  expect(git.readWorkStatus).not.toHaveBeenCalled();
});
