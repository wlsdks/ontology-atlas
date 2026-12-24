/** A request's door names a screen, and the screen shows the open folder's conversation. */
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { chatWaits, type ChatWait } from '@/shared/lib/agent-chat/chat-waits';
import type { WorkStatusSnapshot } from '@/shared/lib/work-status/tauri-work-status';

import { useMonitor } from './use-monitor';

vi.mock('@/shared/lib/work-status/tauri-work-status', async original => ({
  ...(await original<object>()),
  ...(await import('@/tests/helpers/late-read')).asReplies({ readAgentSessions: async () => ({ status: 'read' as const, readSerial: 1, rows: [] }) }),
  setAgentSessionsRead: async () => undefined,
  setSessionNamesRead: async () => undefined,
}));
const opened = vi.hoisted(() => [] as unknown[]);
const seated = vi.hoisted(() => ({ running: 'atlas-fix/one' as string | null, asked: [] as (string | null)[] }));
vi.mock('@/features/workarounds-fix', () => ({
  seatAsker: (_door: unknown, fixId: string | null) => {
    seated.asked.push(fixId);
    return fixId === null || fixId === seated.running;
  },
}));
vi.mock('@tanstack/react-router', async original => ({ ...(await original<object>()), useNavigate: () => (door: unknown) => { opened.push(door); } }));
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({ useReplaceSearch: () => () => undefined }));

const treeAt = (id: string, path: string, pid: number) => ({
  id, path, branch: id, head: 'abc', mainCheckout: path === '/repo', missing: false, standing: 'ahead', ahead: 0,
  lastCommitAt: 1, lastCommitAuthor: null, lock: null, acpAgents: [{ pid, tool: 'claudeCode' }], agentProcesses: [],
});
const OTHER = '/repo/.claude/worktrees/b';
const snapshot = {
  root: '/repo', repository: 'repo', baseBranch: 'main', worktrees: [treeAt('main', '/repo', 77), treeAt('b', OTHER, 88)],
  agentProcessesRead: { kind: 'known' }, loadRead: { kind: 'known' },
} as unknown as WorkStatusSnapshot;

/** Monitor of the folder open in Atlas, `/repo`, with one request that is answered in its own conversation. */
function monitorWith(wait: Partial<ChatWait>) {
  chatWaits.open('s:1', {
    agent: 'Claude Code', folderName: 'b', since: 1, door: DESTINATION_ADDRESS.map,
    ask: { action: 'edit', target: 'notes.md' }, answer: { kind: 'openThere' }, ...wait,
  });
  const { result } = renderHook(() => useMonitor({ root: '/repo', snapshot, vaultRoot: '/repo', codeFolder: null, search: {} }));
  const ask = result.current.sessions.map(session => session.agent.ask).find(held => held?.kind === 'atlas');
  result.current.actions.onOpenThere('s:1');
  return ask;
}

afterEach(() => {
  chatWaits.reset();
  opened.length = 0;
  seated.running = 'atlas-fix/one';
  seated.asked = [];
});

describe('Open there', () => {
  it('opens the conversation of the open folder on its screen', () => {
    expect(monitorWith({ folderRoot: '/repo', agentPid: 77 })).toMatchObject({ openThere: true });
    expect(opened).toEqual([DESTINATION_ADDRESS.map]);
    expect(seated.asked, 'no fix keeps the dock from it').toEqual([null]);
  });

  it('seats the fix that asks before the map opens, in whatever worktree that fix works', () => {
    expect(monitorWith({ folderRoot: OTHER, agentPid: 88, fixId: 'atlas-fix/one' })).toMatchObject({ openThere: true });
    expect(seated.asked).toEqual(['atlas-fix/one']);
    expect(opened).toEqual([DESTINATION_ADDRESS.map]);
  });

  it('does not open the map for a fix that is gone', () => {
    seated.running = null;
    monitorWith({ folderRoot: OTHER, agentPid: 88, fixId: 'atlas-fix/one' });
    expect(opened).toEqual([]);
  });

  it('is not offered for an agent of another folder, whose door shows the open folder\u2019s conversation', () => {
    const ask = monitorWith({ folderRoot: OTHER, agentPid: 88 });
    expect(opened, 'the map opened, on another conversation').toEqual([]);
    expect(ask).toMatchObject({ openThere: false });
  });
});
