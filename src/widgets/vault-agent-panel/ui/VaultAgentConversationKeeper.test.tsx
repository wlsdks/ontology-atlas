/** What takes the built-in agent's permission back while its page is gone, and where its waiting card is told. */
import { act, render, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';

import messages from '../../../../messages/en.json';

const vault = vi.hoisted(() => ({ root: '/shop' as string | null }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVault: () => ({ refresh: async () => undefined }),
  useLocalVaultState: () => (vault.root ? { handle: { root: vault.root }, manifest: {} } : { handle: null, manifest: null }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({ getTauriVaultRootPath: (handle: { root: string }) => handle.root }));

const app = vi.hoisted(() => ({
  stored: true, locked: false, closed: [] as string[], commands: [] as string[],
  turn: null as null | { signal: AbortSignal; onEvent: (event: AgentTurnEvent) => void; finish: () => void },
}));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({
  nativeInvoke: () => async (command: string, args: { provider?: string }) => {
    app.commands.push(command);
    if (command === 'secret_clear') app.stored = false;
    if (command === 'secret_status' && app.locked) throw new Error('the keychain is locked');
    return command.startsWith('secret_') ? { provider: args.provider, stored: app.stored, last4: null } : null;
  },
}));
vi.mock('@/shared/lib/llm-connection/tauri-agent-turn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/llm-connection/tauri-agent-turn')>()),
  runAgentTurn: ({ signal, onEvent }: { signal: AbortSignal; onEvent: (event: AgentTurnEvent) => void }) =>
    new Promise((resolve) => { app.turn = { signal, onEvent, finish: () => resolve('ended') }; }),
}));
vi.mock('@/shared/lib/llm-connection/tauri-vault-agent-tools', () => ({
  applyHeldWrite: async () => null,
  closeVaultAgentTools: async (id: string) => { app.closed.push(id); },
}));
vi.mock('@/shared/lib/agent-undo', () => ({
  isAgentUndoAvailable: () => false, noteAppKeptUndoTurn: () => ({ opened: () => {}, ended: () => {} }),
}));

import { EMPTY_SCREEN_CONTEXT } from '@/features/vault-agent/model/screen-context.fixture';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { clearLocalEndpoint, writeLocalEndpoint } from '@/shared/lib/llm-connection/local-endpoint';
import { secretClear, secretSet } from '@/shared/lib/llm-connection/tauri-secrets';
import { forgetEveryGrant, forgetVaultIndex } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';

import { connectionKey, conversations } from '../model/conversation-store';
import { useReturningConversation } from '../model/use-returning-conversation';
import { useVaultAgent, type UseVaultAgentArgs } from '../model/use-vault-agent';
import { VaultAgentConversationKeeper } from './VaultAgentConversationKeeper';

const LOCAL = { baseUrl: 'http://localhost:11434', model: 'llama3.2' };
const keeper = () => <IntlProvider locale="en" messages={messages}><VaultAgentConversationKeeper /></IntlProvider>;

const HELD: AgentTurnEvent[] = [
  { seq: 1, kind: 'writeWaits', callId: 'c1', because: 'policy', files: ['capabilities/payment.md'] },
  { seq: 2, kind: 'writeHeld', heldId: 'h1', callId: 'c1', name: 'patch_concept', args: { slug: 'capabilities/payment' }, shown: '{}', shownKind: 'arguments' },
  { seq: 3, kind: 'done' },
];

/** Asks on a page of `/shop`, accepted, then leaves the page with the turn running. */
async function askAndLeave(provider: UseVaultAgentArgs['provider']) {
  const page = renderHook(() => useVaultAgent({
    provider, localEndpoint: LOCAL, vaultPath: '/shop', screenContext: EMPTY_SCREEN_CONTEXT, projectInstructions: null, notices: { aborted: 'aborted' } as UseVaultAgentArgs['notices'],
  }));
  act(() => page.result.current.acceptScope());
  act(() => { void page.result.current.send('Fill in payment'); });
  await waitFor(() => expect(app.turn).not.toBeNull());
  page.unmount();
  return app.turn!;
}

async function leaveWithCard() {
  const turn = await askAndLeave('anthropic');
  await act(async () => { for (const event of HELD) turn.onEvent(event); turn.finish(); });
  await waitFor(() => expect(conversations.read('/shop').approval?.status).toBe('pending'));
}

beforeEach(() => {
  conversations.reset();
  chatWaits.reset();
  localStorage.clear();
  Object.assign(app, { stored: true, locked: false, closed: [], commands: [], turn: null });
  vault.root = '/shop';
});

type View = ReturnType<typeof render>;
const switchTo = (root: string | null) => async (view: View) => { vault.root = root; view.rerender(keeper()); };

describe('a permission taken back on another screen', () => {
  it.each<[string, UseVaultAgentArgs['provider'], (view: View) => Promise<unknown>]>([
    ['another folder is opened', 'anthropic', switchTo('/other')],
    ['the folder is closed', 'anthropic', switchTo(null)],
    ['the folder is taken off the list', 'anthropic', () => forgetVaultIndex('/shop', [])],
    ['every folder is taken off the list', 'anthropic', () => forgetEveryGrant()],
    ['the key is cleared', 'anthropic', () => secretClear('anthropic')],
    ['the key is cleared and another set at once', 'anthropic', () => Promise.all([secretClear('anthropic'), secretSet('anthropic', 'sk-other')])],
    ['the key is cleared while the keychain cannot be read', 'anthropic', () => { app.locked = true; return secretClear('anthropic'); }],
    ['the local connection is removed', 'local', async () => clearLocalEndpoint()],
    ['another local model is chosen', 'local', async () => writeLocalEndpoint({ ...LOCAL, model: 'qwen3' })],
    ['the app leaves its screens', 'anthropic', async (view) => view.unmount()],
  ])('ends the running turn, its tool server and its consent when %s', async (_what, provider, takeBack) => {
    writeLocalEndpoint(LOCAL);
    const view = render(keeper());
    const { signal } = await askAndLeave(provider);
    const { id } = conversations.read('/shop');
    expect([signal.aborted, app.closed]).toEqual([false, []]);
    await act(async () => { await takeBack(view); });
    await waitFor(() => expect(signal.aborted).toBe(true));
    expect(app.closed).toEqual([id]);
    expect(conversations.read('/shop').accepted).toBe(false);
  });

  it('is told before anything of a removed folder is deleted, and nothing said there is kept', async () => {
    render(keeper());
    const { signal } = await askAndLeave('anthropic');
    app.commands = [];
    const removing = forgetVaultIndex('/shop', []);
    expect(signal.aborted).toBe(true);
    await act(async () => { await removing; });
    expect(conversations.read('/shop').turns).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['the key is replaced', () => secretSet('anthropic', 'sk-other')],
    ['another folder leaves the list', () => forgetVaultIndex('/other', ['/shop'])],
    ['the local address, which this turn does not use, is removed', async () => clearLocalEndpoint()],
    ['another key is cleared', () => secretClear('openai')],
  ])('keeps the turn when %s', async (_what, change) => {
    writeLocalEndpoint(LOCAL);
    render(keeper());
    const { signal } = await askAndLeave('anthropic');
    await act(async () => { await change(); });
    expect(signal.aborted).toBe(false);
  });
});

describe('a card that waits while its page is gone', () => {
  const told = () => [...chatWaits.read().values()];

  it('is listed for every screen with the door to the map, and answered there only', async () => {
    render(keeper());
    await leaveWithCard();
    expect(told()).toEqual([expect.objectContaining({
      agent: 'Anthropic', folderName: 'shop', folderRoot: '/shop', request: 'Fill in payment',
      ask: { action: 'edit', target: 'capabilities/payment.md', card: { changes: 1, files: ['capabilities/payment.md'], isWhole: true } }, door: DESTINATION_ADDRESS.map, answer: { kind: 'openThere' },
    })]);
    act(() => conversations.cancelCard('/shop'));
    expect(told()).toEqual([]);
  });

  it('names every file of every change, and says when one names none', async () => {
    render(keeper());
    const { onEvent, finish } = await askAndLeave('anthropic');
    const held = (seq: number, name: string, files: string[] | null) => {
      onEvent({ seq, kind: 'writeWaits', callId: `c${seq}`, because: 'policy', files });
      onEvent({ seq: seq + 1, kind: 'writeHeld', heldId: `h${seq}`, callId: `c${seq}`, name, args: {}, shown: '{}', shownKind: 'arguments' });
    };
    await act(async () => {
      held(1, 'patch_concept', ['a.md']);
      held(3, 'add_concepts', ['b.md', 'a.md']);
      held(5, 'delete_concept', null);
      onEvent({ seq: 7, kind: 'done' });
      finish();
    });
    await waitFor(() => expect(told()[0]?.ask).toEqual({ action: 'edit', target: 'a.md, b.md', card: { changes: 3, files: ['a.md', 'b.md'], isWhole: false } }));
  });

  it('is cancelled and no longer listed once its folder is left, as its write can no longer be applied', async () => {
    const view = render(keeper());
    await leaveWithCard();
    await act(async () => { await switchTo('/other')(view); });
    expect(told()).toEqual([]);
    expect(conversations.read('/shop').approval?.status).toBe('cancelled');
  });

  function arrive(over: Partial<Parameters<typeof useReturningConversation>[0]>) {
    const open = vi.fn();
    renderHook(() => useReturningConversation({ codingAgentFolder: '/shop', builtInFolder: '/shop', isCodingDockOpen: false, staysPutAway: false, open, ...over }));
    return open.mock.calls;
  }

  it('opens in its own dock on arrival, not in the coding agent\'s', async () => {
    render(keeper());
    await leaveWithCard();
    expect(arrive({})).toEqual([['built-in']]);
  });

  it('is not closed by a coding agent whose card waits on the same screen', async () => {
    render(keeper());
    chatWaits.open('s:1', { agent: 'Claude', folderName: 'shop', folderRoot: '/shop', since: 1, door: DESTINATION_ADDRESS.map });
    expect(arrive({})).toEqual([['coding', 'waits']]);
    await leaveWithCard();
    expect(arrive({})).toEqual([['built-in']]);
  });
});

it('keeps the consent of the folder it was given for', () => {
  render(keeper());
  conversations.connect('/shop', { provider: 'anthropic', localEndpoint: null });
  conversations.accept('/shop', connectionKey({ provider: 'anthropic', localEndpoint: null })!);
  expect(conversations.read('/other').accepted).toBe(false);
  expect(conversations.read('/shop').accepted).toBe(true);
});
