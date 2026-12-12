import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';

const runTurn = vi.hoisted(() => vi.fn());
vi.mock('@/features/vault-agent', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, runTurn };
});

const writes = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/entities/vault-session', () => {
  const readVault = () => ({ refresh: writes.refresh });
  return { useLocalVault: readVault, useLocalVaultState: readVault, useLocalVaultActions: readVault };
});

/**
 * The app's bridge as the WebView sees it: the real tool list (the construction profile plus
 * `get_constellation`) and a server that records each call and answers from a table.
 */
const bridge = vi.hoisted(() => ({
  calls: [] as { name: string; arguments: Record<string, unknown>; agent: string }[],
  closed: [] as string[],
  answer: (name: string, args: Record<string, unknown>) => ({ text: JSON.stringify({ ok: true, name, args }), isError: false }),
}));
vi.mock('@/shared/lib/llm-connection/tauri-vault-agent-tools', async () => {
  const { bridgeToolsFromSurface } = await import('@/tests/helpers/vault-agent-bridge-tools');
  return {
    listVaultAgentTools: async () => bridgeToolsFromSurface(),
    callVaultAgentTool: async (call: { name: string; arguments: Record<string, unknown>; agent: string }) => {
      undo.calls.push(`call:${call.name}`);
      bridge.calls.push({ name: call.name, arguments: call.arguments, agent: call.agent });
      return { ...bridge.answer(call.name, call.arguments), fullChars: 0, truncated: false };
    },
    closeVaultAgentTools: async (conversationId: string) => { bridge.closed.push(conversationId); },
  };
});

/**
 * The undo store as the app answers it: a snapshot opens the conversation's undo turn, which is
 * ready until it ends. `ready: false` makes the snapshot refuse.
 */
const undo = vi.hoisted(() => ({
  ready: false, tracked: true, open: new Set<string>(), calls: [] as string[], asked: [] as string[][], throughApp: [] as boolean[],
}));
vi.mock('@/shared/lib/agent-undo', () => ({
  isAgentUndoAvailable: () => true,
  isTrackedByUndo: async (_rootPath: string, paths: readonly string[]) => { undo.asked.push([...paths]); return undo.tracked; },
  beginUndoTurn: async (_rootPath: string, conversationId: string, options?: { writesThroughApp?: boolean }) => {
    undo.calls.push('begin');
    undo.throughApp.push(options?.writesThroughApp ?? false);
    if (!undo.ready) return { ready: false, reason: 'vault-too-large' };
    undo.open.add(conversationId);
    return { ready: true, turnId: '1' };
  },
  endUndoTurn: async (conversationId: string) => { undo.calls.push('end'); undo.open.delete(conversationId); },
  isUndoReady: (conversationId: string) => undo.open.has(conversationId),
  noteUndoToolStarted: () => { undo.calls.push('note'); },
  closeUndoGroup: () => { undo.calls.push('close'); },
}));

vi.mock('@/shared/lib/llm-connection/tauri-llm', () => ({
  llmChat: vi.fn(async () => ({ text: '' })),
  llmChatErrorMessage: (error: unknown) => String(error),
}));

import { useVaultAgent, type UseVaultAgentArgs } from './use-vault-agent';
import type { AgentTurn } from '@/features/vault-agent';
import { llmChat } from '@/shared/lib/llm-connection/tauri-llm';
import { EMPTY_SCREEN_CONTEXT } from '@/features/vault-agent/model/screen-context.fixture';
import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

type TurnResult = Awaited<ReturnType<typeof import('@/features/vault-agent').runTurn>>;
const actualRunTurn = (await vi.importActual<typeof import('@/features/vault-agent')>('@/features/vault-agent')).runTurn;

function args(): UseVaultAgentArgs {
  return {
    provider: 'anthropic' as UseVaultAgentArgs['provider'],
    localEndpoint: null,
    vaultPath: '/vault',
    screenContext: EMPTY_SCREEN_CONTEXT,
    projectInstructions: null,
    notices: {
      roundCap: 'round cap',
      noToolCall: () => 'no tool call',
      aborted: 'aborted',
      networkFailed: 'network failed',
      timedOut: 'timed out',
      rateLimited: 'rate limited',
      rejected: 'rejected',
      auditBlocked: 'audit blocked',
      cloudModel: 'cloud model',
      cloudModelUnconfirmed: 'cloud model unconfirmed',
      providerRefused: 'provider refused',
      failed: 'The request could not be completed.',
    },
  };
}

const RECEIPT = { status: 200, host: 'api.anthropic.com', durationMs: 1, loggedAt: '2026-11-29T00:00:00Z' };

/** The model asks for these tool calls in its first reply, then answers. */
function modelCalls(...calls: { name: string; input: Record<string, unknown> }[]) {
  vi.mocked(llmChat)
    .mockResolvedValueOnce({
      ...RECEIPT,
      body: JSON.stringify({
        content: calls.map((call, index) => ({ type: 'tool_use', id: `toolu_${index}`, ...call })),
        stop_reason: 'tool_use',
      }),
    })
    .mockResolvedValueOnce({ ...RECEIPT, body: JSON.stringify({ content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' }) });
}

const PATCH = { name: 'patch_concept', input: { slug: 'capabilities/payment', body: 'Charges a card.' } };

beforeEach(() => {
  runTurn.mockReset().mockImplementation(actualRunTurn);
  vi.mocked(llmChat).mockReset();
  bridge.calls = [];
  bridge.closed = [];
  bridge.answer = (name, toolArgs) => ({ text: JSON.stringify({ ok: true, name, args: toolArgs }), isError: false });
  undo.ready = true;
  undo.tracked = true;
  undo.open.clear();
  undo.calls = [];
  undo.asked = [];
  undo.throughApp = [];
  writes.refresh.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

/**
 * A turn that throws is still a turn that ended: `runTurn` reaches the network and the app's bridge,
 * and a skipped reset would leave the panel `running` forever.
 */
describe('useVaultAgent: send when the turn rejects', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('releases running and the elapsed clock, marks the turn failed, and logs the error', async () => {
    const thrown = new Error('provider bridge died');
    runTurn.mockRejectedValue(thrown);
    const { result } = renderHook(() => useVaultAgent(args()));
    await act(async () => { await result.current.send('what changed?'); });
    expect(result.current.running).toBe(false);
    expect(result.current.elapsedSeconds).toBeNull();
    expect(result.current.turns.at(-1)?.status).toBe('failed');
    expect(result.current.turns.at(-1)?.events.at(-1)).toMatchObject({ kind: 'notice', code: 'failed', text: 'The request could not be completed.' });
    expect(console.error).toHaveBeenCalledWith('[vault-agent] turn failed', thrown);
    // The snapshot taken for the turn is closed even so.
    expect(undo.calls).toEqual(['begin', 'end']);
  });

  it('keeps the malformed-response diagnosis and accepts the next send', async () => {
    vi.mocked(llmChat)
      .mockResolvedValueOnce({ ...RECEIPT, body: 'null' })
      .mockResolvedValueOnce({ ...RECEIPT, body: JSON.stringify({ content: [{ type: 'text', text: 'Ready.' }], stop_reason: 'end_turn' }) });
    const { result } = renderHook(() => useVaultAgent(args()));
    await act(async () => { await result.current.send('Inspect evidence'); });
    expect(result.current.turns.at(-1)?.events.at(-1)).toMatchObject({
      kind: 'notice', code: 'failed', text: expect.stringContaining('invalid-provider-response'),
    });
    await act(async () => { await result.current.send('Try again'); });
    expect(result.current.running).toBe(false);
    expect(result.current.turns).toHaveLength(2);
    expect(result.current.turns.at(-1)?.status).toBe('done');
  });

  it('keeps a newer request active when a cancelled request completes', async () => {
    const first = Promise.withResolvers<TurnResult>();
    const second = Promise.withResolvers<TurnResult>();
    const started: AgentTurn[] = [];
    const signals: AbortSignal[] = [];
    runTurn.mockImplementation((_deps, turn: AgentTurn, options: { signal: AbortSignal }) => {
      started.push(turn);
      signals.push(options.signal);
      return started.length === 1 ? first.promise : second.promise;
    });
    const { result } = renderHook(() => useVaultAgent(args()));
    let firstSend!: Promise<void>;
    let secondSend!: Promise<void>;
    await act(async () => { firstSend = result.current.send('first'); });
    await waitFor(() => expect(started).toHaveLength(1));
    act(() => { result.current.stop(); });
    await act(async () => { secondSend = result.current.send('second'); });
    await waitFor(() => expect(started).toHaveLength(2));
    await act(async () => {
      first.resolve({ turn: { ...started[0]!, status: 'aborted' }, readSlugs: [] });
      await firstSend;
    });
    expect(result.current.running).toBe(true);
    act(() => { result.current.stop(); });
    expect(signals[1]!.aborted).toBe(true);
    await act(async () => {
      second.resolve({ turn: { ...started[1]!, status: 'aborted' }, readSlugs: [] });
      await secondSend;
    });
    expect(result.current.running).toBe(false);
  });

  it('publishes no card for a write a stopped turn left waiting', async () => {
    undo.ready = false;
    const finish = Promise.withResolvers<void>();
    runTurn.mockImplementation(async (deps: Parameters<typeof actualRunTurn>[0], turn: AgentTurn) => {
      await deps.execute({ id: 'w', name: PATCH.name, args: PATCH.input, argsInvalid: false });
      await finish.promise;
      return { turn: { ...turn, status: 'aborted' }, readSlugs: [] };
    });
    const { result } = renderHook(() => useVaultAgent(args()));
    let pending!: Promise<void>;
    await act(async () => { pending = result.current.send('edit it'); });
    act(() => { result.current.stop(); });
    await act(async () => { finish.resolve(); await pending; });
    expect(result.current.approval).toBeNull();
    expect(bridge.calls).toEqual([]);
  });
});

for (const retirement of ['stop', 'unmount', 'folder'] as const) {
  it(`passes the turn signal into transport and retires on ${retirement}`, async () => {
    const pending = Promise.withResolvers<TurnResult>();
    let started!: AgentTurn;
    runTurn.mockImplementation(async (deps: Parameters<typeof actualRunTurn>[0], turn: AgentTurn) => {
      started = turn;
      await deps.send({ body: '{}', model: 'fixture', question: 'question', scope: { nodes: [], promptChars: 0, vaultChars: 0, tools: [] } });
      return pending.promise;
    });
    const hook = renderHook((input) => useVaultAgent(input), { initialProps: args() });
    let sending!: Promise<void>;
    act(() => { sending = hook.result.current.send('question'); });
    await waitFor(() => expect(llmChat).toHaveBeenCalled());
    const signal = vi.mocked(llmChat).mock.calls.at(-1)![0].signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    const conversationId = hook.result.current.conversationId;
    act(() => {
      if (retirement === 'stop') hook.result.current.stop();
      else if (retirement === 'unmount') hook.unmount();
      else hook.rerender({ ...args(), vaultPath: '/other' });
    });
    expect(signal?.aborted).toBe(true);
    // Leaving the vault or the panel ends the conversation's server; a stop keeps it for the next turn.
    if (retirement === 'stop') expect(bridge.closed).toEqual([]);
    else expect(bridge.closed).toEqual([conversationId]);
    await act(async () => { pending.resolve({ turn: { ...started, status: 'aborted' }, readSlugs: [] }); await sending; });
  });
}

describe('useVaultAgent: a write goes to the server at once only when the policy and undo allow', () => {
  it('sends an in-vault Markdown edit without a card once the snapshot is taken, inside the undo turn', async () => {
    modelCalls(PATCH);
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    expect(bridge.calls).toEqual([{ name: 'patch_concept', arguments: PATCH.input, agent: 'anthropic' }]);
    expect(hook.result.current.approval).toBeNull();
    // The snapshot comes first, the write is one undo group, and the undo turn ends after it.
    expect(undo.calls).toEqual(['begin', 'note', 'call:patch_concept', 'close', 'end']);
    expect(hook.result.current.sessionSummary).toEqual({ concepts: 1, relations: 0 });
    expect(writes.refresh).toHaveBeenCalledTimes(1);
    // The store was asked about the exact file, and told the server writes, not the app.
    expect(undo.asked).toEqual([['capabilities/payment.md']]);
    expect(undo.throughApp).toEqual([false]);
  });

  it('holds the edit on a card when the undo store does not copy the file it touches', async () => {
    undo.tracked = false;
    modelCalls(PATCH);
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    expect(bridge.calls).toEqual([]);
    expect(hook.result.current.approval).toMatchObject({ status: 'pending', reason: 'policy' });
  });

  it('holds a write whose files its arguments do not name, without asking the store', async () => {
    modelCalls({ name: 'patch_concept', input: { slug: 'capabilities\\..\\secret', body: 'x' } });
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Edit it.'); });
    expect(bridge.calls).toEqual([]);
    expect(undo.asked).toEqual([]);
    expect(hook.result.current.approval?.status).toBe('pending');
  });

  it('holds the edit on a card showing the exact arguments while undo is not ready', async () => {
    undo.ready = false;
    modelCalls(PATCH);
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    expect(bridge.calls).toEqual([]);
    expect(hook.result.current.undoUnavailable).toBe('vault-too-large');
    expect(hook.result.current.approval).toMatchObject({
      status: 'pending',
      reason: 'undo-not-ready',
      calls: [{ name: 'patch_concept', args: PATCH.input, shown: JSON.stringify(PATCH.input, null, 2), shownKind: 'arguments' }],
    });

    await act(async () => { await hook.result.current.apply(); });
    expect(bridge.calls).toEqual([{ name: 'patch_concept', arguments: PATCH.input, agent: 'anthropic' }]);
    expect(hook.result.current.approval?.status).toBe('applied');
  });

  it('holds the edit on a card when Ask before every write is on, and Cancel sends nothing', async () => {
    writeAskBeforeEveryWrite(true);
    modelCalls(PATCH);
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    expect(bridge.calls).toEqual([]);
    expect(hook.result.current.approval).toMatchObject({ status: 'pending', reason: 'ask-every-write' });
    act(() => { hook.result.current.cancelApproval(); });
    expect(hook.result.current.approval?.status).toBe('cancelled');
    expect(bridge.calls).toEqual([]);
  });

  it('holds a binding of a folder beyond the opened ones as its arguments, previewing nothing', async () => {
    const input = { projectSlug: 'projects/app', rootPath: '/elsewhere', confirm: true };
    modelCalls({ name: 'connect_project_source', input });
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Connect the code.'); });
    expect(bridge.calls).toEqual([]);
    expect(hook.result.current.approval).toMatchObject({
      reason: 'policy',
      calls: [{ name: 'connect_project_source', shown: JSON.stringify(input, null, 2), shownKind: 'arguments', args: input }],
    });
  });

  it('shows the server\'s own preview for a binding of the opened folder held by Ask before every write, and Apply confirms it', async () => {
    writeAskBeforeEveryWrite(true);
    const preview = 'Would bind /vault as the code folder of projects/app. Nothing written yet.';
    bridge.answer = (name, toolArgs) => ({ text: toolArgs.confirm === false ? preview : JSON.stringify({ ok: true, name }), isError: false });
    const input = { projectSlug: 'projects/app', rootPath: '/vault', confirm: true };
    modelCalls({ name: 'connect_project_source', input });
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Connect the code.'); });
    // Only the preview reached the server; it changes nothing.
    expect(bridge.calls.map((call) => call.arguments)).toEqual([{ ...input, confirm: false }]);
    expect(hook.result.current.approval).toMatchObject({
      reason: 'ask-every-write',
      calls: [{ name: 'connect_project_source', shown: preview, shownKind: 'preview', args: input }],
    });

    await act(async () => { await hook.result.current.apply(); });
    expect(bridge.calls.at(-1)).toEqual({ name: 'connect_project_source', arguments: input, agent: 'anthropic' });
  });

  it('says which applied call the server refused', async () => {
    undo.ready = false;
    modelCalls(PATCH);
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    bridge.answer = () => ({ text: 'concept-not-found: capabilities/payment', isError: true });
    await act(async () => { await hook.result.current.apply(); });
    const approval = hook.result.current.approval;
    expect(approval?.status).toBe('failed');
    expect(approval?.failures).toEqual([{ id: approval?.calls[0]?.id, text: 'concept-not-found: capabilities/payment' }]);
  });

  it('never sends a read of a folder outside the opened ones', async () => {
    modelCalls({ name: 'analyze_repo_structure', input: { rootPath: '/Users/someone' } });
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Survey my home.'); });
    expect(bridge.calls).toEqual([]);
  });

  it('runs Build from code as a long turn whose local model is not held to the read-only audit', async () => {
    const { CONSTRUCTION_ROUND_CAP } = await import('@/features/vault-agent');
    const { localConstructionAdapter } = await import('@/features/vault-agent/model/providers/local');
    const seen: { adapter?: unknown; roundCap?: number; tools?: number } = {};
    runTurn.mockImplementation(async (deps: Parameters<typeof actualRunTurn>[0], turn: AgentTurn) => {
      Object.assign(seen, { adapter: deps.adapter, roundCap: deps.roundCap, tools: deps.tools.length });
      return { turn: { ...turn, status: 'done' }, readSlugs: [] };
    });
    const hook = renderHook(() => useVaultAgent({ ...args(), provider: 'local', localEndpoint: { baseUrl: 'http://localhost:11434', model: 'fixture' } }));
    await act(async () => { await hook.result.current.buildFromCode('Build the map from the connected code.'); });
    expect(seen).toEqual({ adapter: localConstructionAdapter, roundCap: CONSTRUCTION_ROUND_CAP, tools: 16 });
    expect(hook.result.current.turns.at(-1)?.events[0]).toMatchObject({ kind: 'user', text: 'Build the map from the connected code.' });
  });

  it('stops a local Build from code turn the app refuses as a cloud model, saying so plainly', async () => {
    vi.mocked(llmChat).mockRejectedValue('cloud-model-refused');
    const hook = renderHook(() => useVaultAgent({ ...args(), provider: 'local', localEndpoint: { baseUrl: 'http://localhost:11434', model: 'qwen3-coder:480b-cloud' } }));
    await act(async () => { await hook.result.current.buildFromCode('Build the map from the connected code.'); });
    expect(vi.mocked(llmChat).mock.calls[0]?.[0]).toMatchObject({ provider: 'local' });
    expect(hook.result.current.turns.at(-1)?.events.at(-1)).toMatchObject({ kind: 'notice', code: 'cloud-model', text: 'cloud model' });
    expect(bridge.calls).toEqual([]);
  });

  it('never sends a tool the bridge does not list', async () => {
    modelCalls({ name: 'delete_concept', input: { slug: 'capabilities/payment', confirm: true } });
    const hook = renderHook(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Delete it.'); });
    expect(bridge.calls).toEqual([]);
    expect(hook.result.current.approval).toBeNull();
  });
});
