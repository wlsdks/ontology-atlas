import { act, render } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { AgentAttentionWatcher } from '../ui/AgentAttentionWatcher';
import type { ObservedRuns, ObservedSeatRun } from './attention-sources';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => tauri);
vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => ({ agentActivityLog: [], handle: { name: 'launch' } }),
  useVaultSessionIdentityScope: () => 'local:launch',
}));

let snapshot: ObservedRuns = { runs: new Map() };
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
  { kind: 'turn', run: { id, folder: 'local:launch', folderName: 'launch', agent: 'Codex', phase, startedAt: 1_000, endedAt: null } },
];

function setRuns(...runs: [string, ObservedSeatRun][]) {
  snapshot = { runs: new Map(runs) };
  act(() => listeners.forEach((listener) => listener()));
}

const setTurn = (phase: string) => setRuns(turn(1, phase));

let focused = false;
beforeEach(() => {
  snapshot = { runs: new Map() };
  tauri.isTauri.mockReturnValue(true);
  tauri.invoke.mockImplementation((command: string) => {
    if (command === 'attention_window_focused') return Promise.resolve(focused);
    if (command === 'attention_readiness') return Promise.resolve({ platform: 'macos', notifications: 'granted' });
    return Promise.resolve(null);
  });
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
});

afterEach(() => {
  vi.restoreAllMocks();
  tauri.invoke.mockReset();
  tauri.isTauri.mockReset();
  window.localStorage.clear();
});

const sent = () => tauri.invoke.mock.calls.filter(([command]) => command === 'attention_notify' || command === 'attention_request');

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
      ['attention_notify', { title: 'Codex is waiting for you', body: 'It needs your answer in launch.' }],
      ['attention_request', { waiting: true }],
    ]);
  });

  it('raises nothing while the window has focus', () => {
    focused = true;
    mount();
    setTurn('running');
    setTurn('asking');
    setTurn('ended');
    expect(tauri.invoke).not.toHaveBeenCalled();
  });

  it('keeps to the moments and deliveries the person chose', async () => {
    focused = false;
    window.localStorage.setItem('atlas.agentAttention.dock', 'off');
    window.localStorage.setItem('atlas.agentAttention.finished', 'off');
    mount();
    setRuns(turn(1, 'running'), turn(2, 'running'));
    setRuns(turn(1, 'written'), turn(2, 'ended'));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()).toEqual([
      ['attention_notify', { title: 'Codex stopped with an error', body: 'Its task in launch did not finish.' }],
    ]);
  });

  it('stays inert in a browser', () => {
    tauri.isTauri.mockReturnValue(false);
    mount();
    setTurn('running');
    setTurn('asking');
    expect(tauri.invoke).not.toHaveBeenCalled();
  });
});
