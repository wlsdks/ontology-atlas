import { act, render } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invokeOf } from '../../../../tests/helpers/fake-operations';
import en from '../../../../messages/en.json';
import type { ActivityEntry } from '@/shared/contract/vault';
import type { ObservedRuns, ObservedSeatRun } from '@/shared/lib/agent-runs/observed-runs';

import { AgentAttentionWatcher } from '../ui/AgentAttentionWatcher';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => tauri);
vi.mock('@tanstack/react-router', async (actual) => ({ ...(await actual<object>()), useNavigate: () => vi.fn(), useRouter: () => ({ latestLocation: { search: {} } }) }));
const vault = vi.hoisted(() => ({ log: [] as ActivityEntry[] }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => ({ agentActivityLog: { kind: 'read', entries: vault.log }, handle: { name: 'launch' } }),
  useVaultSessionIdentityScope: () => 'local:launch',
}));

let snapshot: ObservedRuns = { runs: new Map(), folder: 'local:launch' };
const listeners = new Set<() => void>();
const store = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  read: () => snapshot,
  readServer: () => snapshot,
};

const turn = (id: number, phase: string): [string, ObservedSeatRun] => [
  `turn:${id}`,
  { kind: 'turn', run: { id, folder: 'local:launch', folderName: 'launch', agent: 'Codex', phase, startedAt: 1_000, endedAt: null, ask: null } },
];

function setRuns(...runs: [string, ObservedSeatRun][]) {
  snapshot = { runs: new Map(runs), folder: 'local:launch' };
  act(() => listeners.forEach((listener) => listener()));
}

const setTurn = (phase: string) => setRuns(turn(1, phase));

let focused = false;
beforeEach(() => {
  snapshot = { runs: new Map(), folder: 'local:launch' };
  vault.log = [];
  tauri.isTauri.mockReturnValue(true);
  tauri.invoke.mockImplementation(invokeOf({
    attention_window_focused: () => focused,
    attention_readiness: () => ({ platform: 'macos', notifications: 'available' }),
    attention_notify: () => null,
    attention_request: () => null,
    build_output_rule_news: () => ({ isOn: false, shortFreeBytes: null, gainedBytes: 0 }),
  }));
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
});

afterEach(() => {
  vi.useRealTimers();
  act(() => chatWaits.reset());
  vi.restoreAllMocks();
  tauri.invoke.mockReset();
  tauri.isTauri.mockReset();
  window.localStorage.clear();
});

const READS = new Set(['attention_window_focused', 'attention_readiness', 'build_output_rule_news']);
const sent = () => tauri.invoke.mock.calls.filter(([command]) => !READS.has(command));

function mount() {
  render(
    <IntlProvider locale="en" messages={en}>
      <AgentAttentionWatcher runs={store} />
    </IntlProvider>,
  );
}

describe('the attention watcher', () => {
  it('tells the person once that an agent waits, naming the agent and the folder', async () => {
    focused = false;
    mount();
    setTurn('running');
    setTurn('asking');
    setTurn('asking');
    await vi.waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()).toEqual([
      ['attention_notify', { title: 'Codex is waiting for you', body: 'It needs your answer in launch.', sounds: false }],
      ['attention_request', { isWaiting: true }],
    ]);
  });

  it('raises nothing while the window has focus', () => {
    focused = true;
    mount();
    setTurn('running');
    setTurn('asking');
    setTurn('ended');
    expect(sent()).toEqual([]);
  });

  it('keeps to the moments and deliveries the person chose', async () => {
    focused = false;
    window.localStorage.setItem('atlas.feature.agentAttention.dock', 'off');
    window.localStorage.setItem('atlas.feature.agentAttention.finished', 'off');
    mount();
    setRuns(turn(1, 'running'), turn(2, 'running'));
    setRuns(turn(1, 'written'), turn(2, 'ended'));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()).toEqual([
      ['attention_notify', { title: 'Codex stopped with an error', body: 'Its task in launch did not finish.', sounds: false }],
    ]);
  });

  it('stays inert in a browser', () => {
    tauri.isTauri.mockReturnValue(false);
    mount();
    setTurn('running');
    setTurn('asking');
    expect(tauri.invoke).not.toHaveBeenCalled();
  });

  it('tells of each open request a conversation publishes, once each', async () => {
    focused = false;
    mount();
    act(() => chatWaits.open('s-1:7', { agent: 'Claude Agent', folderName: 'launch', since: 1_000 }));
    act(() => chatWaits.open('s-1:7', { agent: 'Claude Agent', folderName: 'launch', since: 1_000 }));
    await vi.waitFor(() => expect(sent()).toHaveLength(2));
    act(() => chatWaits.close('s-1:7'));
    act(() => chatWaits.open('s-1:8', { agent: 'Claude Agent', folderName: 'launch', since: 2_000 }));
    await vi.waitFor(() => expect(sent()).toHaveLength(4));
    const told = ['attention_notify', { title: 'Claude Agent is waiting for you', body: 'It needs your answer in launch.', sounds: false }];
    const asked = ['attention_request', { isWaiting: true }];
    expect(sent()).toEqual([told, asked, told, asked]);
  });

  it('signs a planted log agent as no one, and says only that it stopped writing', async () => {
    focused = false;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const now = Date.now();
    vault.log = [{
      at: new Date(now).toISOString(), tool: 'patch_concept', target: 'concept/a', summary: 'edited',
      agent: 'Atlas\u202e: your Mac needs an update', why: null,
    }];
    mount();
    act(() => vi.advanceTimersByTime(6 * 60_000));
    await vi.waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[0]).toEqual([
      'attention_notify',
      { title: 'An agent stopped writing', body: 'It has changed nothing in launch for five minutes.', sounds: false },
    ]);
  });
});
