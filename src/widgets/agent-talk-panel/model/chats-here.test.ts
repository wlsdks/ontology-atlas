// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { withChatsHere } from './chats-here';
import { keptPanels } from './kept-panels';
import { useVaultAgentRuntime } from './use-vault-agent-runtime';

const kept = vi.hoisted(() => ({ talks: [] as { program: string; goesOn: string }[], isWhole: true, asked: 0 }));
vi.mock('@/features/agent-talk/model/talk/page-talk-wire', () => ({
  pageTalkWire: { list: async () => { kept.asked += 1; return kept; } },
}));
vi.mock('@/shared/lib/agent-chat/agent-runtimes', async (original) => ({
  ...await original<typeof import('@/shared/lib/agent-chat/agent-runtimes')>(),
  detectAgentRuntimes: async () => [{ id: 'claude-acp', label: 'Claude Code', state: 'login-needed', verified: true, cliPath: null }],
}));
vi.mock('./use-vault-servers', () => ({ useVaultServers: () => ({ mcpServers: [], agentServer: { launch: null, reason: null } }) }));

const claude = { id: 'claude-acp', state: 'login-needed' as const };
const codex = { id: 'codex-acp', state: 'login-needed' as const };
const NOBODY: ReadonlySet<string> = new Set();
const withChats = async (here = NOBODY, runtimes: Parameters<typeof withChatsHere>[0] = [claude, codex]) =>
  (await withChatsHere(runtimes, '/vault', here)).flatMap(({ id, hasChatHere }) => (hasChatHere ? [id] : []));

beforeEach(() => {
  Object.assign(kept, { talks: [], isWhole: true, asked: 0 });
  keptPanels.reset();
});

it('is told of the agent whose chat the folder keeps, and not of one whose program has it no more', async () => {
  kept.talks = [{ program: 'claude-code', goesOn: 'may-go-on' }, { program: 'codex', goesOn: 'gone' }];
  expect(await withChats()).toEqual(['claude-acp']);
});

it('is told of an agent at work here, whose chat no list has yet', async () => {
  const seat = (folder: string, runtimeId: string) => {
    const key = `map:${folder}:${runtimeId}`;
    keptPanels.seat(key, { runtimeId, vaultRoot: folder, runtimeLabel: runtimeId, resumeLatest: false });
    keptPanels.busyReporter(key)(true, false, false, () => undefined, true);
  };
  seat('/other', 'codex-acp');
  expect(await withChats()).toEqual([]);
  seat('/vault', 'claude-acp');
  expect(await withChats()).toEqual(['claude-acp']);
});

it('leaves the agent that answers now where the chats could not be read', async () => {
  kept.isWhole = false;
  expect(await withChats(new Set(['claude-acp']))).toEqual(['claude-acp']);
  expect(await withChats()).toEqual([]);
});

it('reads no chats while nobody is signed out, or without a folder', async () => {
  await withChats(NOBODY, [{ ...claude, state: 'ready' }]);
  await withChatsHere([claude], null, NOBODY);
  expect(kept.asked).toBe(0);
});

it('leaves a page its own dock with a signed-out agent, in the folder that has a chat with it', async () => {
  const dock = renderHook(({ folder }) => useVaultAgentRuntime(folder).runtime?.id ?? null, { initialProps: { folder: '/other' } });
  await act(async () => {});
  expect(dock.result.current).toBeNull();
  kept.talks = [{ program: 'claude-code', goesOn: 'may-go-on' }];
  dock.rerender({ folder: '/vault' });
  await act(async () => {});
  expect(dock.result.current).toBe('claude-acp');
});
