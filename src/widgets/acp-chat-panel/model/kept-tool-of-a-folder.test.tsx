/**
 * Two folders each keep a conversation out of sight. A dock shows its own folder's, whose tool it
 * must hold, on the real store: with another tool it opens another conversation than the one that asks.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { rememberTool } from '@/features/acp-session';

import { keptPanels } from './kept-panels';
import { useVaultAgentRuntime } from './use-vault-agent-runtime';

vi.mock('@/shared/lib/agent-chat/tauri-acp', async (original) => ({
  ...await original<typeof import('@/shared/lib/agent-chat/tauri-acp')>(),
  detectAcpRuntimes: async () => ['codex-acp', 'claude-acp'].map((id) => ({ id, label: id, state: 'ready', verified: true, isolated: true })),
}));

vi.mock('@/entities/vault-session', async (original) => ({
  ...await original<typeof import('@/entities/vault-session')>(),
  useLocalVaultState: () => ({ agentConfigStatus: null, handle: null, manifest: null }),
  useAgentServer: () => ({ launch: null, reason: 'not here' }),
}));

/** The conversation of `runtimeId` in `folder`, left with a server running or at a card. */
function keep(folder: string, runtimeId: string, left: 'running' | 'waiting' | 'reading') {
  const key = `${left}:${folder}:${runtimeId}`;
  keptPanels.seat(key, { runtimeId, vaultRoot: folder, runtimeLabel: runtimeId, resumeLatest: false });
  keptPanels.agentReporter(key)(true);
  if (left !== 'running') keptPanels.busyReporter(key)(true, left === 'reading', false, () => {}, left === 'waiting');
  keptPanels.leave(key);
  keptPanels.dropLeft();
}

const toolOf = async (folder: string | null) => {
  const dock = renderHook(({ root }: { root: string | null }) => useVaultAgentRuntime(root), { initialProps: { root: folder } });
  await waitFor(() => expect(dock.result.current.runtimeCheckComplete).toBe(true));
  return { dock, tool: () => dock.result.current.runtimeId };
};

beforeEach(() => window.localStorage.clear());
afterEach(() => act(() => keptPanels.reset()));

it('holds the tool of the conversation its own folder keeps, not of the first one kept', async () => {
  keep('/a', 'codex-acp', 'running');
  keep('/b', 'claude-acp', 'waiting');
  expect((await toolOf('/b')).tool()).toBe('claude-acp');
  expect((await toolOf('/a')).tool()).toBe('codex-acp');
});

it('puts that conversation before the tool last chosen in the folder', async () => {
  rememberTool('/b', 'codex-acp');
  keep('/b', 'claude-acp', 'waiting');
  expect((await toolOf('/b')).tool()).toBe('claude-acp');
});

it('takes the tool of the folder it moves to', async () => {
  keep('/a', 'codex-acp', 'running');
  keep('/b', 'claude-acp', 'waiting');
  const { dock, tool } = await toolOf('/a');
  dock.rerender({ root: '/b' });
  await waitFor(() => expect(tool()).toBe('claude-acp'));
});

it('takes the one that asks before one that only runs in the same folder', async () => {
  keep('/b', 'codex-acp', 'reading');
  keep('/b', 'claude-acp', 'waiting');
  expect((await toolOf('/b')).tool()).toBe('claude-acp');
});

it('takes no tool from a folder that is not open', async () => {
  rememberTool('/c', 'codex-acp');
  keep('/a', 'claude-acp', 'running');
  expect((await toolOf('/c')).tool()).toBe('codex-acp');
  expect((await toolOf(null)).tool()).toBe('codex-acp');
});
