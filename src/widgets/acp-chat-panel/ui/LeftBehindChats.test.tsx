import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { invokeOf } from '@/tests/helpers/fake-operations';
import type { Card, ConversationHeld, ConversationItem, ConversationShown } from '@/shared/contract/conversations';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';

/** A page that was loaded again on a screen without the map, while the app held an agent of that window. */

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke, isTauri: () => true,
  Channel: class {
    onmessage: (step: unknown) => void;
    constructor(onmessage: (step: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));
const folder = vi.hoisted(() => ({ handle: { name: 'vault' }, status: 'loaded', restoreAttempted: true }));
vi.mock('@/entities/vault-session/model/vault-provider/local-vault-context', async (original) => ({
  ...await original<object>(),
  useLocalVaultState: () => ({ ...folder, manifest: null, agentConfigStatus: null }),
  useLocalVaultActions: () => ({ refresh: async () => {} }),
}));
vi.mock('@/entities/vault-session/model/use-agent-server', async (original) => ({
  ...await original<object>(),
  useAgentServer: () => ({ launch: { command: '/atlas', args: ['mcp'] }, reason: null }),
}));
vi.mock('@/features/mcp-connectors', async (original) => ({
  ...await original<object>(),
  useVaultConnectors: () => ({ connectors: [], allowedHere: new Set() }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({ ...await original<object>(), getTauriVaultRootPath: () => '/vault' }));
const receipts = vi.hoisted(() => ({ append: vi.fn(async (_receipt: unknown) => {}) }));
vi.mock('@/shared/lib/meaning-transition/acp-work-receipt', async (original) => ({ ...await original<object>(), createVaultAcpWorkReceiptStore: () => receipts }));

const card: Card = {
  id: 7, turn: 1, call: 'c1',
  request: { sessionId: 'S1', toolCall: { toolCallId: 'c1', title: 'Write a note' }, options: [{ optionId: 'allow', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }] },
  arguments: { slug: 'capabilities/x' }, files: [], allowing: ['allow'], subject: { target: 'x', concept: null }, does: 'writes', because: { kind: 'permission' }, toldTool: { server: 'atlas-vault', tool: 'patch_concept' },
};
const working = (cards: Card[]): ConversationShown => ({
  view: {
    session: 'S1', phase: { kind: 'working', turn: 1, stage: 'answering' }, lastTurn: null, cards, plan: null, commands: [],
    rows: [{ id: 1, body: { kind: 'person', request: { text: 'Go.', shown: null, author: 'person' } } }],
    offers: { models: [], modes: [], uncheckedModes: [], unnamedModes: 0 }, model: null, mode: null,
    usage: { context: null, cost: null, limits: { fiveHours: null, week: null } }, waitsFor: { count: 0, commands: [] }, past: { kind: 'not-asked' },
  },
  program: { session: 'acp-1-42', pid: 42 }, notStarted: null, notWritten: null, notice: null, beside: [], remembered: [], keptModel: null,
});
const held = (over: Partial<ConversationHeld> = {}): ConversationHeld => ({
  conversation: 'talk-1', session: 'S1', window: 'main', runtime: 'claude-acp', vaultPath: '/vault', fix: null, stands: 'works', worksForMs: 1_000, ...over,
});

let tell: (item: ConversationItem) => void;
let starts: number;
let ended: string[];
let stopped: string[];
let shown: ConversationShown;
/** What a stream waits for before its first word; null tells it at once. */
let attaches: Promise<void> | null;

/** The shell of a page that was just loaded, in an app that holds these. */
async function loadedAgain(inApp: ConversationHeld[]) {
  vi.resetModules();
  starts = 0;
  ended = [];
  stopped = [];
  native.invoke.mockReset().mockImplementation(invokeOf({
    agents_asking: () => null,
    agent_programs_in_app: () => ({ programs: ['claude-acp'] }),
    agent_conversations: () => inApp,
    agent_turn_stop: ({ conversation }) => (stopped.push(conversation), null),
    agent_start: { offer: () => (starts += 1, { shown: { conversation: 'second' } }), press: () => [{ kind: 'done', did: null }] },
    agent_end: { offer: ({ conversation }) => (ended.push(conversation), { shown: null }), press: () => [{ kind: 'done', did: null }] },
    agent_conversation: {
      open: (_, { snapshot, item }) => {
        const tells = () => {
          snapshot(structuredClone(shown));
          tell = item;
        };
        if (attaches) void attaches.then(tells);
        else tells();
      },
    },
  }));
  const { AcpChatPanelKeeper, LeftBehindChats, useWorkingConversation } = await import('../index');
  const { chatWaits: waits } = await import('@/shared/lib/agent-chat/chat-waits');
  const { keptPanels: panels } = await import('../model/kept-panels');
  const Shell = () => <p data-testid="working">{useWorkingConversation('/vault')}</p>;
  render(<><AcpChatPanelKeeper /><LeftBehindChats /><Shell /></>);
  return { waits: waits as typeof chatWaits, panels };
}
beforeEach(() => {
  shown = working([]);
  attaches = null;
  receipts.append.mockClear();
});
afterEach(resetPanelHarness);

it('keeps an agent that went on as a chat put away, and records what it writes, with the map not on screen', async () => {
  await loadedAgain([held()]);
  await waitFor(() => expect(screen.getByTestId('working')).toHaveTextContent('map:/vault:claude-acp'));
  act(() => tell({ kind: 'changed', change: { kind: 'applied-unasked', question: card } }));
  expect(receipts.append.mock.calls).toMatchObject([[{ appliedWithoutReview: true, result: 'pending', request: 'Go.' }]]);
  expect([starts, ended, stopped]).toEqual([0, [], []]);
});

it('counts its turn from when that began, not from when the page was loaded', async () => {
  const { panels } = await loadedAgain([held({ worksForMs: 3_725_000 })]);
  await waitFor(() => expect(panels.read()[0]?.node).toHaveTextContent('elapsedHours:{"hours":1,"minutes":2}'));
});

it('has the card of one that waits in Needs you, with the map as its door', async () => {
  shown = working([card]);
  const { waits } = await loadedAgain([held({ stands: 'waits-for-person' })]);
  await waitFor(() => expect([...waits.read().values()]).toMatchObject([{ folderRoot: '/vault', door: DESTINATION_ADDRESS.map }]));
  expect([starts, ended, stopped]).toEqual([0, [], []]);
});

it('is not ended by a chat the person opens in its folder before the page heard what it does', async () => {
  let hear = () => {};
  attaches = new Promise((resolve) => { hear = resolve; });
  const { panels } = await loadedAgain([held()]);
  await waitFor(() => expect(panels.read()).toHaveLength(1));
  await waitFor(() => expect(native.invoke.mock.calls.map(([command]) => command)).toContain('agent_conversation'));
  const library = { runtimeId: 'codex-acp', runtimeLabel: 'Codex', vaultRoot: '/vault', resumeLatest: false };
  act(() => void document.body.append(panels.seat('library:/vault:codex-acp', library)));
  await act(async () => hear());
  await waitFor(() => expect(screen.getByTestId('working')).toHaveTextContent('map:/vault:claude-acp'));
  expect([starts, ended, stopped]).toEqual([0, [], []]);
});

it('takes back one whose agent ended meanwhile as a chat at rest, and starts none for it', async () => {
  const ending = working([]);
  shown = { ...ending, view: { ...ending.view, phase: { kind: 'at-rest' } }, program: null };
  const { panels } = await loadedAgain([held()]);
  await waitFor(() => expect(panels.read()).toMatchObject([{ isAttaching: false, busy: false, agentUp: false }]));
  expect([starts, ended]).toEqual([0, []]);
});

it('ends one of another folder, and keeps nothing', async () => {
  await loadedAgain([held({ vaultPath: '/elsewhere' })]);
  await waitFor(() => expect(ended).toEqual(['talk-1']));
  expect(screen.getByTestId('working')).toBeEmptyDOMElement();
  expect(starts).toBe(0);
});
