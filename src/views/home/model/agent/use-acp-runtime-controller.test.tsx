/** Which agents the map can open a chat with, when the sign-in check answers and when it does not. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

import { useAcpRuntimeController } from './use-acp-runtime-controller';

const claude = vi.hoisted(() => ({ state: 'ready' as string, chattedBefore: false }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', async (original) => ({
  ...await original<typeof import('@/shared/lib/agent-chat/tauri-acp')>(),
  detectAcpRuntimes: async (options?: { probeLogin?: boolean }): Promise<Partial<AcpRuntimeStatus>[]> => [{
    id: 'claude-acp', label: 'Claude', icon: null, brandInk: null, verified: true, isolated: true,
    chattedBefore: claude.chattedBefore,
    state: (options?.probeLogin ? claude.state : 'login-unknown') as AcpRuntimeStatus['state'],
  }],
}));

beforeEach(() => {
  claude.state = 'ready';
  claude.chattedBefore = false;
});

async function openMap() {
  const map = renderHook(() => useAcpRuntimeController(() => undefined, '/vault'));
  await act(async () => undefined);
  return map.result;
}

const tell = (signedIn: string | null) => act(async () => announceAcpRuntimesChanged(signedIn));

it('waits for a press before it opens a chat with an agent whose sign-in gave no answer', async () => {
  claude.state = 'login-unknown';
  const map = await openMap();
  expect(map.current.acpRuntime).toBeNull();
  await tell('claude-acp');
  expect(map.current.acpRuntime?.id).toBe('claude-acp');
});

it('opens the agent another screen asked for while its sign-in gives no answer', async () => {
  claude.state = 'login-unknown';
  const map = await openMap();
  map.current.requestedAcpRuntimeRef.current = 'claude-acp';
  await tell(null);
  expect(map.current.acpRuntime?.id).toBe('claude-acp');
});

it('keeps a chat through one silent check, and lets it go when the sign-in is gone', async () => {
  const map = await openMap();
  expect(map.current.acpRuntime?.id).toBe('claude-acp');
  claude.state = 'login-unknown';
  await tell(null);
  expect(map.current.acpRuntime?.id).toBe('claude-acp');
  claude.state = 'login-needed';
  await tell(null);
  expect(map.current.acpRuntime).toBeNull();
});

it('opens the chat of a signed-out agent used before, where the card asks for the sign-in', async () => {
  claude.state = 'login-needed';
  claude.chattedBefore = true;
  const map = await openMap();
  expect(map.current.acpRuntime?.id).toBe('claude-acp');
});
