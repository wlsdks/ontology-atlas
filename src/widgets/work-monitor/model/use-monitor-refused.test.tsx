import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import type { AgentSessionsRead, AgentStep, WorkStatusSnapshot } from '@/shared/lib/work-status/tauri-work-status';

import { useMonitor } from './use-monitor';
import type { ReadOf } from '@/tests/helpers/late-read';

const NOW = 1_795_300_000_000;
const MINUTE = 60_000;
const native = vi.hoisted(() => ({ readAgentSessions: vi.fn<ReadOf<'work_status_agent_sessions'>>() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async original => ({
  ...(await original<object>()),
  ...(await import('@/tests/helpers/late-read')).asReplies(native),
  setAgentSessionsRead: async () => undefined,
  setSessionNamesRead: async () => undefined,
}));
vi.mock('@tanstack/react-router', async original => ({ ...(await original<object>()), useNavigate: () => () => undefined }));
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({ useReplaceSearch: () => () => undefined }));

const boardOf = (root: string, pids: { agents?: number[] }, refused = false) => ({
  root, repository: 'repo', baseBranch: 'main', loadRead: { kind: 'known' },
  agentProcessesRead: refused ? { kind: 'unknown', why: 'refused' } : { kind: 'known' },
  worktrees: [{
    id: 'a', path: root, branch: 'main', head: 'abc', mainCheckout: true, missing: false, standing: 'ahead', ahead: 0, lastCommitAt: 1, lastCommitAuthor: null, lock: null,
    agentProcesses: (pids.agents ?? []).map(pid => ({ pid, tool: 'claudeCode', startedAt: (NOW - 30 * MINUTE) / 1000, standsHere: true, terminal: null })),
  }],
}) as unknown as WorkStatusSnapshot;
const open = (root: string, snapshot: WorkStatusSnapshot, heldSinceMs: number | null = null) =>
  renderHook((props: { snapshot: WorkStatusSnapshot; heldSinceMs: number | null }) => useMonitor({ root, vaultRoot: null, codeFolder: null, search: {}, ...props }), { initialProps: { snapshot, heldSinceMs } });
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  native.readAgentSessions.mockReset();
});
afterEach(() => {
  chatWaits.reset();
  vi.useRealTimers();
});

it('draws an Atlas conversation, which Atlas knows itself, while the first list of processes is refused', async () => {
  native.readAgentSessions.mockResolvedValue({ status: 'refused', readSerial: 0 });
  chatWaits.open('s:1', { agent: 'Claude Code', folderName: 'atlas', since: NOW, folderRoot: '/atlas' });
  const { result } = open('/atlas', boardOf('/atlas', {}, true));
  await settle(0);
  expect(result.current.sessions.map(session => session.agent.key)).toEqual(['chat:s']);
  expect(result.current.processesUnread).toBe('refused');
});

it('does not say again, on a refused list, that a session of the last visit waits, and gives it its number back', async () => {
  const waiting: AgentSessionsRead = { status: 'read', readSerial: 1, rows: [{ worktreeId: 'a', pid: 42, state: 'waitingApproval' }] };
  native.readAgentSessions.mockResolvedValue(waiting);
  const first = open('/waits', boardOf('/waits', { agents: [41, 42] }));
  await settle(0);
  expect(first.result.current.waits).toHaveLength(1);
  const [, waited] = first.result.current.sessions;
  first.unmount();

  native.readAgentSessions.mockResolvedValue({ status: 'refused', readSerial: 0 });
  const later = open('/waits', boardOf('/waits', {}, true));
  await settle(20 * MINUTE);
  expect(later.result.current.waits).toEqual([]);
  expect(later.result.current.sessions).toEqual([]);

  native.readAgentSessions.mockResolvedValue(waiting);
  later.rerender({ snapshot: boardOf('/waits', { agents: [42] }), heldSinceMs: null });
  await settle(3000);
  expect(later.result.current.sessions.filter(session => session.endedAtMs === null)).toMatchObject([{ key: waited!.key, number: waited!.number }]);
});

it('lets no agent of a held board turn quiet by the clock alone', async () => {
  const step: AgentStep = { tool: 'Edit', startedAtMs: NOW - 2 * MINUTE, endedAtMs: NOW - MINUTE, failed: false, line: { words: [], full: null, description: null, scriptLines: null, kind: null } };
  native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 1, rows: [{ worktreeId: 'a', pid: 42, state: 'working', steps: { recent: [step], background: [], question: null, contextTokens: null } }] });
  const board = boardOf('/held', { agents: [42] });
  const { result, rerender } = open('/held', board);
  await settle(0);
  expect(result.current.sessions).toMatchObject([{ agent: { state: 'working' } }]);
  native.readAgentSessions.mockResolvedValue({ status: 'refused', readSerial: 0 });
  rerender({ snapshot: board, heldSinceMs: NOW });
  await settle(20 * MINUTE);
  expect(result.current.sessions).toMatchObject([{ agent: { state: 'working' } }]);
  rerender({ snapshot: board, heldSinceMs: null });
  expect(result.current.sessions).toMatchObject([{ agent: { state: 'quiet' } }]);
});

it('tells of a step that failed while Git alone is late, as the list of sessions is still read', async () => {
  const step: AgentStep = { tool: 'Bash', startedAtMs: NOW + 9 * MINUTE, endedAtMs: NOW + 10 * MINUTE, failed: true, line: { words: [], full: null, description: null, scriptLines: null, kind: null } };
  native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 1, rows: [{ worktreeId: 'a', pid: 42, state: 'working', steps: { recent: [step], background: [], question: null, contextTokens: null } }] });
  const { result } = open('/late', boardOf('/late', { agents: [42] }), NOW);
  await settle(15 * MINUTE);
  expect(result.current.sessions).toMatchObject([{ agent: { state: 'failed' } }]);
});
