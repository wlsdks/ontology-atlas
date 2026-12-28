/** Which agents the map can open a chat with, when the sign-in check answers and when it does not. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { announceAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import type { AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';
import { keptPanels } from '@/widgets/agent-talk-panel/model/kept-panels';

import { useTalkRuntimes } from './use-talk-runtimes';

const claude = vi.hoisted(() => ({ state: 'ready' as string, hasChat: false }));
const codex = vi.hoisted(() => ({ state: 'cli-missing' as string }));
/** Its chat is of `/vault`. */
vi.mock('@/features/agent-talk/model/talk/page-talk-wire', () => ({
  pageTalkWire: { list: async ({ folder }: { folder: string }) => ({ talks: claude.hasChat && folder === '/vault' ? [{ program: 'claude-code', goesOn: 'may-go-on' }] : [], isWhole: true }) },
}));
vi.mock('@/shared/lib/agent-chat/agent-runtimes', async (original) => ({
  ...await original<typeof import('@/shared/lib/agent-chat/agent-runtimes')>(),
  detectAgentRuntimes: async (options?: { probeLogin?: boolean }): Promise<Partial<AgentRuntimeStatus>[]> => [{
    id: 'claude-acp', label: 'Claude', icon: null, brandInk: null, verified: true,
    state: (options?.probeLogin ? claude.state : 'login-unknown') as AgentRuntimeStatus['state'],
  }, {
    id: 'codex-acp', label: 'Codex', icon: null, brandInk: null, verified: true,
    state: codex.state as AgentRuntimeStatus['state'],
  }],
}));

beforeEach(() => {
  claude.state = 'ready';
  claude.hasChat = false;
  codex.state = 'cli-missing';
  localStorage.clear();
  act(() => keptPanels.reset());
});

async function openMap(folder = '/vault') {
  const map = renderHook(() => useTalkRuntimes({ setTalkPanelOpen: () => undefined, vaultRoot: folder, visits: 1, isOnShow: true }));
  await act(async () => undefined);
  return map.result;
}

const tell = (signedIn: string | null) => act(async () => announceAgentRuntimesChanged(signedIn));

it('waits for a press before it opens a chat with an agent whose sign-in gave no answer', async () => {
  claude.state = 'login-unknown';
  const map = await openMap();
  expect(map.current.agentRuntime).toBeNull();
  await tell('claude-acp');
  expect(map.current.agentRuntime?.id).toBe('claude-acp');
});

it('opens the agent another screen asked for while its sign-in gives no answer', async () => {
  claude.state = 'login-unknown';
  const map = await openMap();
  map.current.requestedAgentRuntimeRef.current = 'claude-acp';
  await tell(null);
  expect(map.current.agentRuntime?.id).toBe('claude-acp');
});

it('keeps a chat through one silent check, and lets it go when the sign-in is gone', async () => {
  const map = await openMap();
  expect(map.current.agentRuntime?.id).toBe('claude-acp');
  claude.state = 'login-unknown';
  await tell(null);
  expect(map.current.agentRuntime?.id).toBe('claude-acp');
  claude.state = 'login-needed';
  await tell(null);
  expect(map.current.agentRuntime).toBeNull();
});

it('opens the chat of a signed-out agent that has one in this folder, and not in one without', async () => {
  claude.state = 'login-needed';
  claude.hasChat = true;
  const { result, rerender } = renderHook(({ folder }) => useTalkRuntimes({ setTalkPanelOpen: () => undefined, vaultRoot: folder, visits: 1, isOnShow: true }), { initialProps: { folder: '/vault' } });
  const settle = () => act(async () => undefined);
  await settle();
  expect(result.current.agentRuntime?.id).toBe('claude-acp');
  rerender({ folder: '/other' });
  await settle();
  expect(result.current.agentRuntime).toBeNull();
  rerender({ folder: '/vault' });
  await settle();
  expect(result.current.agentRuntime?.id).toBe('claude-acp');
});

it('opens the chat that a folder keeps with a signed-out agent, though another agent answered in the folder before', async () => {
  codex.state = 'ready';
  claude.state = 'login-needed';
  claude.hasChat = true;
  localStorage.setItem('ontology-atlas:agent-choices', JSON.stringify({ v: 1, tools: [['/vault', 'claude-acp']] }));
  const { result, rerender } = renderHook(({ folder }) => useTalkRuntimes({ setTalkPanelOpen: () => undefined, vaultRoot: folder, visits: 1, isOnShow: true }), { initialProps: { folder: '/other' } });
  await act(async () => undefined);
  expect(result.current.agentRuntime?.id).toBe('codex-acp');
  rerender({ folder: '/vault' });
  expect([result.current.agentRuntime, result.current.agentRuntimesPending]).toEqual([null, true]);
  await act(async () => undefined);
  expect([result.current.agentRuntime?.id, result.current.agentRuntimes.length]).toEqual(['claude-acp', 2]);
});

it('opens the chat its own folder keeps, not the first one another folder keeps', async () => {
  codex.state = 'ready';
  const keep = (folder: string, runtimeId: string, waits: boolean) => {
    const key = `map:${folder}:${runtimeId}`;
    keptPanels.seat(key, { runtimeId, vaultRoot: folder, runtimeLabel: runtimeId, resumeLatest: false });
    keptPanels.agentReporter(key)(true);
    if (waits) keptPanels.busyReporter(key)(true, false, false, () => undefined, true);
    keptPanels.leave(key);
  };
  keep('/a', 'codex-acp', false);
  keep('/b', 'claude-acp', true);
  expect((await openMap('/b')).current.agentRuntime?.id).toBe('claude-acp');
  expect((await openMap('/a')).current.agentRuntime?.id).toBe('codex-acp');
});
