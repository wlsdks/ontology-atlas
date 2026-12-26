/** Who the open talk is with where the person's own Claude Code answers in a terminal, and is asked only after the panel is drawn. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { keptPanels } from '@/widgets/acp-chat-panel/model/kept-panels';

import { useTalkRuntimes } from './use-talk-runtimes';

vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ IS_CLAUDE_IN_TERMINAL: true }));
const claude = vi.hoisted(() => ({ asked: Promise.resolve('ready') as Promise<string>, cliPath: '/x/claude' as string | null }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', async (original) => ({
  ...await original<typeof import('@/shared/lib/agent-chat/tauri-acp')>(),
  detectAcpRuntimes: async (options?: { probeLogin?: boolean }): Promise<Partial<AcpRuntimeStatus>[]> => [{
    id: 'claude-acp', label: 'Claude Code', verified: true, isolated: true, cliPath: claude.cliPath,
    state: (options?.probeLogin ? await claude.asked : claude.cliPath ? 'login-unknown' : 'cli-missing') as AcpRuntimeStatus['state'],
  }, { id: 'codex-acp', label: 'Codex', verified: true, isolated: true, state: 'ready', cliPath: '/x/codex' }],
}));

beforeEach(() => {
  claude.cliPath = '/x/claude';
  act(() => keptPanels.reset());
});

async function openTalk() {
  const talk = renderHook(() => useTalkRuntimes({ setAcpChatOpen: () => undefined, vaultRoot: '/vault', visits: 1, isOnShow: true }));
  await act(async () => undefined);
  return () => talk.result.current.acpRuntime?.id;
}

it.each(['ready', 'login-unknown'])('is with Claude Code from the first look, and stays once it was asked (%s)', async (state) => {
  let answers!: (state: string) => void;
  claude.asked = new Promise((resolve) => { answers = resolve; });
  const talk = await openTalk();
  expect(talk()).toBe('claude-acp');
  await act(async () => answers(state));
  expect(talk()).toBe('claude-acp');
});

it('is with Codex where nobody is signed in to Claude Code, and where it is not on this computer', async () => {
  claude.asked = Promise.resolve('login-needed');
  expect((await openTalk())()).toBe('codex-acp');
  claude.cliPath = null;
  claude.asked = Promise.resolve('cli-missing');
  expect((await openTalk())()).toBe('codex-acp');
});
