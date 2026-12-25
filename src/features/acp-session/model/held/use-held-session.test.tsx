import { act, cleanup, renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { ConversationItem, ConversationShown } from '@/shared/contract/conversations';
import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { useHeldSession } from './use-held-session';

const native = vi.hoisted(() => ({ invoke: vi.fn(), leftRunning: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke,
  Channel: class {
    onmessage: (step: unknown) => void;
    constructor(onmessage: (step: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({ prepareAcpAdapter: () => Promise.resolve('ready') }));
vi.mock('@/shared/lib/work-status/agent-left-running', () => ({ agentLeftRunning: native.leftRunning }));

const running: ConversationShown = {
  view: {
    session: 'S1', phase: { kind: 'ready' }, lastTurn: null, rows: [], cards: [], plan: null, commands: [],
    offers: { models: [], modes: [], uncheckedModes: [], unnamedModes: 0 }, model: null, mode: null,
    usage: { context: null, cost: null, limits: { fiveHours: null, week: null } }, waitsFor: { count: 0, commands: [] }, past: { kind: 'not-asked' },
  },
  program: { session: 'acp-1-42', pid: 42 }, notStarted: null, notWritten: null, notice: null, beside: [], remembered: [], keptModel: null,
};

const asking: boolean[] = [];
const ended: string[] = [];
let tell: (item: ConversationItem) => void = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  asking.length = 0;
  ended.length = 0;
  native.leftRunning.mockReset().mockResolvedValue(false);
  native.invoke.mockReset().mockImplementation(invokeOf({
    agents_asking: ({ everyWrite }) => (asking.push(everyWrite), null),
    agent_conversations: () => [],
    agent_start: { offer: () => ({ shown: { conversation: 'talk-1' } }), press: () => [{ kind: 'done', did: null }] },
    agent_end: {
      offer: ({ keeps }) => (ended.push(keeps), { shown: null }),
      press: () => {
        tell({ kind: 'changed', change: { kind: 'phase', phase: { kind: 'at-rest' } } });
        return [{ kind: 'done', did: null }];
      },
    },
    agent_conversation: { open: (_, { snapshot, item }) => (snapshot(structuredClone(running)), void (tell = item)) },
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function open(putAway: boolean) {
  const hook = renderHook((props: { putAway: boolean }) => useHeldSession({ runtimeId: 'claude-acp', vaultRoot: '/work', mcpServers: [], ...props }), {
    initialProps: { putAway: false },
    wrapper: ({ children }) => <IntlProvider locale="en" messages={{}}>{children}</IntlProvider>,
  });
  await act(async () => void (await hook.result.current.start()));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(hook.result.current.status).toBe('ready');
  hook.rerender({ putAway });
  return hook;
}

const MINUTES = 60_000;

it('ends an agent nobody looks at after ten minutes, and keeps what was said', async () => {
  const { result } = await open(true);
  await act(() => vi.advanceTimersByTimeAsync(9 * MINUTES));
  expect(ended).toEqual([]);
  await act(() => vi.advanceTimersByTimeAsync(2 * MINUTES));
  expect(ended).toEqual(['what-was-said']);
  expect(result.current).toMatchObject({ resting: true, sessionId: 'S1' });
});

it('keeps an agent whose command still runs, and says so', async () => {
  native.leftRunning.mockResolvedValue(true);
  const { result } = await open(true);
  await act(() => vi.advanceTimersByTimeAsync(11 * MINUTES));
  expect(ended).toEqual([]);
  expect(result.current.staysFor?.work).toBe('running');
});

it('tells the app and the screen at once that every write must ask', async () => {
  const { result } = await open(false);
  expect(result.current.writesWithoutCard).toBe(true);
  await act(async () => writeAskBeforeEveryWrite(true));
  expect(asking.at(-1)).toBe(true);
  expect(result.current.writesWithoutCard).toBe(false);
});
