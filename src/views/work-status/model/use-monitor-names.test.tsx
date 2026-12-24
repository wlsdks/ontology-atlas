import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import type { WorkStatusSnapshot } from '@/shared/lib/work-status/tauri-work-status';

import { useMonitor } from './use-monitor';

vi.mock('@/shared/lib/work-status/tauri-work-status', async original => ({
  ...(await original<object>()),
  ...(await import('@/tests/helpers/late-read')).asReplies({ readAgentSessions: async () => ({ status: 'read' as const, readSerial: 1, rows: [] }) }),
  setAgentSessionsRead: async () => undefined,
  setSessionNamesRead: async () => undefined,
}));
vi.mock('@tanstack/react-router', async original => ({ ...(await original<object>()), useNavigate: () => () => undefined }));
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({ useReplaceSearch: () => () => undefined }));
const switches = vi.hoisted(() => ({ names: true, list: true }));
vi.mock('@/shared/lib/preferences/work-status-preferences', async original => ({
  ...(await original<object>()),
  useSessionNamesEnabled: () => switches.names,
  useSessionListReadEnabled: () => switches.list,
}));

const NOW = 1_795_300_000_000;
const tree = { id: 'a', path: '/repo', branch: 'main', head: 'abc', mainCheckout: true, missing: false, standing: 'ahead', ahead: 0, lastCommitAt: 1, lastCommitAuthor: null, lock: null, acpAgents: [{ pid: 77, tool: 'claudeCode' }], agentProcesses: [] };
const snapshot = { root: '/repo', repository: 'repo', baseBranch: 'main', worktrees: [tree], agentProcessesRead: { kind: 'known' }, loadRead: { kind: 'known' } } as unknown as WorkStatusSnapshot;

afterEach(() => chatWaits.reset());

it.each([{ names: false, list: true }, { names: true, list: false }])('draws an Atlas conversation that waits with $names names and $list list', now => {
  Object.assign(switches, now);
  chatWaits.open('s:1', { agent: 'Claude Code', folderName: 'repo', since: NOW, folderRoot: '/repo', agentPid: 77 });
  const { result } = renderHook(() => useMonitor({ root: '/repo', snapshot, vaultRoot: null, codeFolder: null, search: {} }));
  expect(result.current.sessions.map(session => session.name)).toEqual(['Claude Code']);
});
