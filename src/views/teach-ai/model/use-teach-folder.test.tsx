import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { useTeachFolder } from './use-teach-folder';

const CLAUDE = { id: 'claude-acp', label: 'Claude Code' };
const CODEX = { id: 'codex-acp', label: 'Codex' };
const chat = vi.hoisted(() => ({ route: 'agent', runtime: null as unknown, runtimes: [] as unknown[] }));
const handTo = vi.hoisted(() => vi.fn());

vi.mock('@/widgets/agent-talk-panel', () => ({ useVaultAgentRuntime: () => chat }));
vi.mock('./open-folder', () => {
  const state = {};
  const folder = { subscribe: () => () => undefined, get: () => state, arrive: async () => undefined, handTo };
  return { teachFolderAt: () => folder };
});

afterEach(() => {
  cleanup();
  handTo.mockClear();
});

const agentOf = () => renderHook(() => useTeachFolder('/shop', null)).result.current.agent;

it('gives the work to Claude while the chat holds Codex', () => {
  Object.assign(chat, { runtime: CODEX, runtimes: [CODEX, CLAUDE] });
  expect(agentOf()).toMatchObject({ state: 'ready', name: 'Claude Code', id: 'claude-acp' });
  expect(handTo).toHaveBeenLastCalledWith('claude-acp');
});

it('gives it to nobody where only another program is ready', () => {
  Object.assign(chat, { runtime: CODEX, runtimes: [CODEX] });
  expect(agentOf()).toMatchObject({ state: 'missing', name: '', id: null });
  expect(handTo).toHaveBeenLastCalledWith(null);
});
