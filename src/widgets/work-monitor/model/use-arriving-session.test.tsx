/** Work selects the session pressed in the menu bar by its process, once a list names it. */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { arrivingSession } from '@/shared/lib/navigation/session-arrival';
import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import type { WorkStatusSnapshot } from '@/shared/lib/work-status/tauri-work-status';
import type { ReadOf } from '@/tests/helpers/late-read';

import { useMonitor } from './use-monitor';

const native = vi.hoisted(() => ({ readAgentSessions: vi.fn<ReadOf<'work_status_agent_sessions'>>() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async original => ({
  ...(await original<object>()),
  ...(await import('@/tests/helpers/late-read')).asReplies(native),
  setAgentSessionsRead: async () => undefined,
  setSessionNamesRead: async () => undefined,
}));
vi.mock('@tanstack/react-router', async original => ({ ...(await original<object>()), useNavigate: () => () => undefined }));
const address = vi.hoisted(() => ({ search: {} as MonitorSearch }));
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({
  useReplaceSearch: () => (next: (previous: MonitorSearch) => MonitorSearch) => void (address.search = next(address.search)),
}));

const snapshot = {
  root: '/repo', repository: 'repo', baseBranch: 'main', loadRead: { kind: 'known' }, agentProcessesRead: { kind: 'known' },
  worktrees: [{ id: 'a', path: '/repo', branch: 'main', head: 'abc', mainCheckout: true, missing: false, standing: 'ahead', ahead: 0, lastCommitAt: 1, lastCommitAuthor: null, lock: null, agentProcesses: [] }],
} as unknown as WorkStatusSnapshot;

const STARTED = 1_795_299_000_000;
const pressed = (process: number) => ({ process, startedAtMs: STARTED, repository: '/repo', isOfOpenFolder: true });
/** The snapshot once its processes are read too: this one runs since `startedAt`, in seconds. */
const withProgram = (pid: number, startedAt: number) => ({ ...snapshot, worktrees: [{ ...snapshot.worktrees[0], agentProcesses: [{ pid, tool: 'claudeCode', startedAt, standsHere: true, terminal: null }] }] }) as unknown as WorkStatusSnapshot;

let serial = 0;
const lists = (...pids: number[]) => native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: (serial += 1), rows: pids.map(pid => ({ worktreeId: 'a', pid, state: 'working' as const })) });
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = (root: string, isRead = true, shown = snapshot) => {
  const { result, rerender } = renderHook(({ read }) => useMonitor({ root, snapshot: read ? shown : null, vaultRoot: null, codeFolder: null, search: address.search }), { initialProps: { read: isRead } });
  return { result, again: () => rerender({ read: true }) };
};
/** The process of the session the address names. */
const selected = ({ result }: ReturnType<typeof open>) => result.current.sessions.find(({ key }) => key === address.search.session)?.agent.pid ?? null;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_795_300_000_000 });
  address.search = {};
});
afterEach(() => {
  arrivingSession.write(null);
  vi.useRealTimers();
});

it('keeps the session until the first list is read, and then selects the one of that process', async () => {
  lists(41, 42);
  arrivingSession.write(pressed(42));
  const work = open('/first', false);
  await settle(10_000);
  expect(address.search).toEqual({});
  work.again();
  await settle(0);
  expect(selected(work)).toBe(42);
  expect(address.search.session, 'its number on the page, never the process').toMatch(/^k\d+$/);
  expect(arrivingSession.read()).toBeNull();
});

it('finds one that began after the list Work still held', async () => {
  lists(41);
  const work = open('/later');
  await settle(0);
  act(() => arrivingSession.write(pressed(43)));
  // Asked every two seconds: the first two lists after the press do not name it yet.
  await settle(5000);
  expect(address.search).toEqual({});
  lists(41, 43);
  await settle(2000);
  expect(selected(work)).toBe(43);
});

it('selects nothing for one that ended meanwhile, and nothing later either', async () => {
  lists(41);
  arrivingSession.write(pressed(44));
  open('/ended');
  await settle(8000);
  expect(arrivingSession.read()).toBeNull();
  lists(41, 44);
  await settle(8000);
  expect(address.search).toEqual({});
});

it('leaves the session the person chose while the pressed one was looked for', async () => {
  lists(41);
  const work = open('/chosen');
  await settle(0);
  act(() => arrivingSession.write(pressed(45)));
  act(() => work.result.current.go.select(work.result.current.sessions[0]!.key));
  work.again();
  lists(41, 45);
  await settle(8000);
  expect(selected(work)).toBe(41);
  expect(arrivingSession.read()).toBeNull();
});

it.each([
  ['the program of the session, which began a moment before it', STARTED / 1000 - 1, 46],
  ['no later program that got its number', STARTED / 1000 + 60, null],
])('selects %s', async (_which, startedAt, process) => {
  lists(46);
  arrivingSession.write(pressed(46));
  const work = open(`/number-${process}`, true, withProgram(46, startedAt));
  await settle(8000);
  expect(work.result.current.sessions).toHaveLength(1);
  expect(selected(work)).toBe(process);
  expect(arrivingSession.read()).toBeNull();
});

it('selects the one that waits in a worktree pressed on Git, and among several waits for the lists to tell it', async () => {
  const inA = (states: Record<number, 'working' | 'waitingApproval'>) =>
    native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: (serial += 1), rows: Object.entries(states).map(([pid, state]) => ({ worktreeId: 'a', pid: Number(pid), state })) });
  inA({ 41: 'working', 42: 'working' });
  const work = open('/worktree');
  await settle(0);
  act(() => arrivingSession.write({ worktree: 'a', repository: '/repo', isOfOpenFolder: true }));
  await settle(2000);
  expect(address.search).toEqual({});
  inA({ 41: 'working', 42: 'waitingApproval' });
  await settle(2000);
  expect(selected(work)).toBe(42);
  expect(arrivingSession.read()).toBeNull();
});

it('selects the session in a worktree pressed by its path, whichever program runs there', async () => {
  native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: (serial += 1), rows: [] });
  const codex = { ...snapshot, worktrees: [{ ...snapshot.worktrees[0], agentProcesses: [{ pid: 51, tool: 'codex', startedAt: STARTED / 1000, standsHere: true, terminal: null }] }] } as unknown as WorkStatusSnapshot;
  const work = open('/by-path', true, codex);
  await settle(0);
  act(() => arrivingSession.write({ worktreePath: '/elsewhere', repository: '/repo', isOfOpenFolder: true }));
  await settle(8000);
  expect(address.search, 'a folder Work does not list').toEqual({});
  act(() => arrivingSession.write({ worktreePath: '/repo', repository: '/repo', isOfOpenFolder: true }));
  await settle(2000);
  expect(selected(work)).toBe(51);
});

it.each<[string, [pid: number, standsHere: boolean][], number]>([
  ['the one at work there that was started in another folder', [[61, false]], 61],
  ['the one started there before one that only works there', [[62, false], [63, true]], 63],
])('selects in a worktree pressed by its path %s', async (_which, agents, found) => {
  native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: (serial += 1), rows: [] });
  const agentProcesses = agents.map(([pid, standsHere]) => ({ pid, tool: 'claudeCode', startedAt: STARTED / 1000, standsHere, terminal: null }));
  const work = open(`/visited-${found}`, true, { ...snapshot, worktrees: [{ ...snapshot.worktrees[0], agentProcesses }] } as unknown as WorkStatusSnapshot);
  await settle(0);
  act(() => arrivingSession.write({ worktreePath: '/repo', repository: '/repo', isOfOpenFolder: true }));
  await settle(2000);
  expect(selected(work)).toBe(found);
});
