/** Which agents the map can open a chat with, when the sign-in check answers and when it does not. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { announceAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import type { AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';
import { keptPanels } from '@/widgets/agent-talk-panel/model/kept-panels';

import { useTalkRuntimes } from './use-talk-runtimes';

const claude = vi.hoisted(() => ({ state: 'ready' as string, chattedBefore: false }));
const codex = vi.hoisted(() => ({ state: 'cli-missing' as string }));
vi.mock('@/shared/lib/agent-chat/agent-runtimes', async (original) => ({
  ...await original<typeof import('@/shared/lib/agent-chat/agent-runtimes')>(),
  detectAgentRuntimes: async (options?: { probeLogin?: boolean }): Promise<Partial<AgentRuntimeStatus>[]> => [{
    id: 'claude-acp', label: 'Claude', icon: null, brandInk: null, verified: true,
    chattedBefore: claude.chattedBefore,
    state: (options?.probeLogin ? claude.state : 'login-unknown') as AgentRuntimeStatus['state'],
  }, {
    id: 'codex-acp', label: 'Codex', icon: null, brandInk: null, verified: true,
    state: codex.state as AgentRuntimeStatus['state'],
  }],
}));

beforeEach(() => {
  claude.state = 'ready';
  claude.chattedBefore = false;
  codex.state = 'cli-missing';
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

it('opens the chat of a signed-out agent used before, where the card asks for the sign-in', async () => {
  claude.state = 'login-needed';
  claude.chattedBefore = true;
  const map = await openMap();
  expect(map.current.agentRuntime?.id).toBe('claude-acp');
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
