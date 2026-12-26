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
  worktrees: [{ id: 'a', path: '/repo', branch: 'main', head: 'abc', mainCheckout: true, missing: false, standing: 'ahead', ahead: 0, lastCommitAt: 1, lastCommitAuthor: null, lock: null, acpAgents: [], agentProcesses: [] }],
} as unknown as WorkStatusSnapshot;

let serial = 0;
const lists = (...pids: number[]) => native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: (serial += 1), rows: pids.map(pid => ({ worktreeId: 'a', pid, state: 'working' as const })) });
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = (root: string, isRead = true) => {
  const { result, rerender } = renderHook(({ read }) => useMonitor({ root, snapshot: read ? snapshot : null, vaultRoot: null, codeFolder: null, search: address.search }), { initialProps: { read: isRead } });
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
  arrivingSession.write({ process: 42, repository: null });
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
  act(() => arrivingSession.write({ process: 43, repository: null }));
  // Asked every two seconds: the first two lists after the press do not name it yet.
  await settle(5000);
  expect(address.search).toEqual({});
  lists(41, 43);
  await settle(2000);
  expect(selected(work)).toBe(43);
});

it('selects nothing for one that ended meanwhile, and nothing later either', async () => {
  lists(41);
  arrivingSession.write({ process: 44, repository: null });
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
  act(() => arrivingSession.write({ process: 45, repository: null }));
  act(() => work.result.current.go.select(work.result.current.sessions[0]!.key));
  work.again();
  lists(41, 45);
  await settle(8000);
  expect(selected(work)).toBe(41);
  expect(arrivingSession.read()).toBeNull();
});
