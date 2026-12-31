import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { lateAfter, type ReadOf } from '@/tests/helpers/late-read';
import { boardAnswer, worktreeAnswer } from '@/tests/helpers/work-status-answers';
import type { AgentSessionsRead } from '@/shared/contract/work-status';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import { useWholeCommands } from '@/shared/lib/work-status/use-whole-commands';
import type { ForYouAskRow } from './for-you-row';
import { agentsFolderOf, useSessionRows } from './use-for-you-sources';

const native = vi.hoisted(() => ({ readWorkStatus: vi.fn<ReadOf<'work_status_read'>>(), readAgentSessions: vi.fn<ReadOf<'work_status_agent_sessions'>>(), setAgentSessionsRead: vi.fn(), setSessionNamesRead: vi.fn(), readCommandLine: vi.fn<ReadOf<'work_status_command_line'>>() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

const listTasks = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/started-work/tauri-started-work-link', async (original) => ({ ...(await original<object>()), startedWorkLink: { list: listTasks } }));

const BOARD = boardAnswer({ worktrees: [worktreeAnswer('feat-a')] });
const WAITING: AgentSessionsRead = { status: 'read', readSerial: 1, rows: [{ worktreeId: 'feat-a', pid: 41, state: 'waitingApproval' }] };
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  listTasks.mockReset().mockResolvedValue({ is: 'done', value: [] });
  native.readWorkStatus.mockReset().mockResolvedValue(BOARD);
  native.readAgentSessions.mockReset().mockResolvedValue(WAITING);
  native.setAgentSessionsRead.mockReset().mockResolvedValue(undefined);
  native.setSessionNamesRead.mockReset().mockResolvedValue(undefined);
  native.readCommandLine.mockReset().mockResolvedValue({ line: { words: ['git', 'push'], full: 'git push', description: null, scriptLines: null, kind: null }, push: null, whole: true });
});
afterEach(() => vi.useRealTimers());

it('says the sessions were not read while the board is late, and shows who waits once it is read', async () => {
  native.readWorkStatus.mockImplementationOnce(lateAfter(30_000));
  const { result } = renderHook(() => useSessionRows('/repo'));
  await settle(30_000);
  expect(result.current).toEqual({ read: { status: 'failed' }, working: null });
  await settle(61_000);
  expect(result.current.read).toMatchObject({ status: 'ready', rows: [{ kind: 'session', worktree: expect.anything() }] });
});

it('calls a session by the name of the task Atlas started in its folder, and by its folder where the tasks cannot be read', async () => {
  const path = BOARD.worktrees[0]!.path;
  listTasks.mockResolvedValue({ is: 'done', value: [{ ...startedTask, folder: path, name: 'Refund mail' }] });
  const named = renderHook(() => useSessionRows('/repo'));
  await settle(0);
  expect(named.result.current.read).toMatchObject({ status: 'ready', rows: [{ task: { id: startedTask.id, name: 'Refund mail' } }] });
  named.unmount();
  listTasks.mockRejectedValue(new Error('atlas-defect'));
  const { result } = renderHook(() => useSessionRows('/repo'));
  await settle(0);
  expect(result.current.read).toMatchObject({ status: 'ready', rows: [{ task: null }] });
});

it('asks for the agents of the code folder, else of the open one, and of none before that is known', () => {
  const bound = (root: string | null, settled = true) => ({ root, settled });
  expect(agentsFolderOf('/map', bound('/shop'))).toBe('/shop');
  expect(agentsFolderOf('/map', bound(null))).toBe('/map');
  expect(agentsFolderOf('/map', bound(null, false))).toBeNull();
  expect(agentsFolderOf(null, bound(null))).toBeNull();
});

it('lists who waits in the code folder where the open one is of another repository', async () => {
  native.readWorkStatus.mockResolvedValue({ ...BOARD, root: '/shop' });
  const { result } = renderHook(() => useSessionRows('/shop', '/map'));
  await settle(0);
  expect(result.current.read).toMatchObject({ status: 'ready', rows: [{ kind: 'session', worktreeId: 'feat-a' }] });
  expect(native.readWorkStatus.mock.calls.map(([folder]) => folder)).toEqual(['/shop']);
  expect(new Set(native.readAgentSessions.mock.calls.map(([folder]) => folder))).toEqual(new Set(['/shop']));
});

it('says the sessions were not read where the connected code folder is not granted on this computer', async () => {
  native.readWorkStatus.mockResolvedValue(boardAnswer({ status: 'ungranted' }));
  const connected = renderHook(({ grants }) => useSessionRows('/shop', '/map', grants), { initialProps: { grants: 0 } });
  const open = renderHook(() => useSessionRows('/map', '/map'));
  await settle(0);
  expect(connected.result.current.read).toEqual({ status: 'failed', why: 'folder' });
  expect(open.result.current.read, 'the open folder needs no grant to hold a map').toEqual({ status: 'ready', rows: [] });
  native.readWorkStatus.mockResolvedValue({ ...BOARD, root: '/shop' });
  connected.rerender({ grants: 1 });
  await settle(0);
  expect(connected.result.current.read, 'once allowed').toMatchObject({ status: 'ready', rows: [{ worktreeId: 'feat-a' }] });
});

it.each([
  ['the read failed', () => native.readWorkStatus.mockRejectedValue(new Error('atlas-defect'))],
  ['the folder is unreadable', () => native.readWorkStatus.mockResolvedValue(boardAnswer({ status: 'unreadable' }))],
  ['Git refused the folder', () => native.readWorkStatus.mockResolvedValue(boardAnswer({ status: 'git-refused' }))],
])('says the sessions were not read, not that none waits, when %s', async (_why, answer) => {
  answer();
  const { result } = renderHook(() => useSessionRows('/repo'));
  await settle(0);
  expect(result.current).toEqual({ read: { status: 'failed' }, working: null });
});

it('says the sessions were not read, not that none waits, while the system refuses its processes', async () => {
  native.readWorkStatus.mockResolvedValue({ ...BOARD, agentProcessesRead: { kind: 'unknown', why: 'refused' } });
  native.readAgentSessions.mockResolvedValueOnce({ status: 'refused', readSerial: 0 });
  const { result } = renderHook(() => useSessionRows('/repo'));
  await settle(0);
  expect(result.current).toEqual({ read: { status: 'failed', why: 'programs' }, working: null });
  await settle(2000);
  expect(result.current.read).toMatchObject({ status: 'ready', rows: [{ kind: 'session' }] });
});

it('keeps the sessions it shows when a later list is late, and says that list was not read', async () => {
  const { result } = renderHook(() => useSessionRows('/repo'));
  await settle(0);
  const shown = result.current.read;
  expect(shown).toMatchObject({ status: 'ready', rows: [{}], isLate: false });
  native.readAgentSessions.mockImplementation(lateAfter(15_000));
  await settle(20_000);
  expect(result.current.read).toEqual({ ...shown, isLate: true });
});

it('shows who waits by a word that still stands though the list was not read, and once none stands says it was not', async () => {
  const [waiting] = WAITING.rows!;
  native.readAgentSessions.mockResolvedValue({ status: 'timedOut', readSerial: 2, rows: [waiting] });
  const { result } = renderHook(() => useSessionRows('/repo'));
  await settle(0);
  expect(result.current.read).toMatchObject({ status: 'ready', rows: [{ state: 'approval' }], isLate: true });
  native.readAgentSessions.mockResolvedValue({ status: 'timedOut', readSerial: 3, rows: [{ ...waiting, state: null }] });
  await settle(3000);
  expect(result.current).toEqual({ read: { status: 'failed' }, working: null });
});

it('keeps the sessions it shows when a later list is refused, and says why that list was not read', async () => {
  const { result } = renderHook(() => useSessionRows('/repo'));
  await settle(0);
  const shown = result.current.read;
  native.readAgentSessions.mockResolvedValue({ status: 'refused', readSerial: 0 });
  await settle(3000);
  expect(result.current.read).toEqual({ ...shown, isLate: true, why: 'programs' });
  native.readAgentSessions.mockResolvedValue(WAITING);
  await settle(3000);
  expect(result.current.read).toEqual(shown);
});

it('still reads a command whose first read was late, and never sends the person elsewhere for it', async () => {
  native.readCommandLine.mockImplementationOnce(lateAfter(5000, 1000));
  const rows = [{ command: 'git push' }] as unknown as ForYouAskRow[];
  const { result } = renderHook(() => useWholeCommands(rows));
  await settle(5000);
  expect(result.current.get('git push')).toBeUndefined();
  await settle(5000);
  expect(result.current.get('git push')).toBe(true);
});

it('stops asking about a command that no longer waits', async () => {
  native.readCommandLine.mockImplementation(lateAfter(5000, 1000));
  const rows = [{ command: 'git push' }] as unknown as ForYouAskRow[];
  const { rerender } = renderHook((shown: ForYouAskRow[]) => useWholeCommands(shown), { initialProps: rows });
  await settle(5000);
  rerender([]);
  native.readCommandLine.mockClear();
  await settle(60_000);
  expect(native.readCommandLine).not.toHaveBeenCalled();
});

it('asks nothing while the page is hidden, and again once it shows', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  native.readWorkStatus.mockImplementation(lateAfter(30_000));
  renderHook(() => useSessionRows('/repo'));
  await settle(10 * 60_000);
  expect(native.readWorkStatus).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue('visible');
  await settle(60_000);
  expect(native.readWorkStatus).toHaveBeenCalledTimes(2);
  visibility.mockRestore();
});
