import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';

import type { AgentTurnEvent, AgentTurnRequest, WaitsBecause } from '@/shared/lib/llm-connection/agent-turn-protocol';

const writes = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/entities/vault-session', () => {
  const readVault = () => ({ refresh: writes.refresh });
  return { useLocalVault: readVault, useLocalVaultState: readVault, useLocalVaultActions: readVault };
});

/**
 * The app's turn as the WebView sees it: a fake channel that hands the hook the events of a stream,
 * one at a time, and keeps what it answers when the app asks for the setting. A test either gives the events of the next
 * turn (`runner.streams`) or takes the turn over (`runner.play`).
 */
interface PlayedTurn { turn: AgentTurnRequest; signal: AbortSignal; onEvent: (event: AgentTurnEvent) => void; asksEveryWrite: () => boolean }
const runner = vi.hoisted(() => ({
  streams: [] as AgentTurnEvent[][],
  started: [] as PlayedTurn[],
  asked: [] as boolean[],
  play: null as null | ((played: PlayedTurn) => Promise<'ended' | null>),
}));
vi.mock('@/shared/lib/llm-connection/tauri-agent-turn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/llm-connection/tauri-agent-turn')>()),
  runAgentTurn: async (played: PlayedTurn) => {
    runner.started.push(played);
    if (runner.play) return runner.play(played);
    played.onEvent({ seq: 0, kind: 'undoOpened', unavailable: undo.ready ? null : 'vault-too-large' });
    for (const event of runner.streams.shift() ?? []) {
      played.onEvent(event);
      if (event.kind === 'settingAsked') runner.asked.push(played.asksEveryWrite());
    }
    return 'ended';
  },
}));

const bridge = vi.hoisted(() => ({
  applied: [] as { heldId: string; conversationId: string; agent: string }[],
  closed: [] as string[],
  reply: { isError: false, text: '' },
  rejection: null as string | null,
}));
vi.mock('@/shared/lib/llm-connection/tauri-vault-agent-tools', () => ({
  applyHeldWrite: async (call: { heldId: string; conversationId: string; agent: string }) => {
    undo.calls.push(`apply:${call.heldId}`);
    bridge.applied.push({ heldId: call.heldId, conversationId: call.conversationId, agent: call.agent });
    if (bridge.rejection) throw bridge.rejection;
    return bridge.reply;
  },
  closeVaultAgentTools: async (conversationId: string) => { bridge.closed.push(conversationId); },
}));

/** The page's side of undo: the app keeps a turn's own record, and the card's Apply opens one here. */
const undo = vi.hoisted(() => ({ ready: true, calls: [] as string[] }));
vi.mock('@/shared/lib/agent-undo', () => ({
  isAgentUndoAvailable: () => true,
  noteAppKeptUndoTurn: () => ({
    opened: (isTaken: boolean) => { undo.calls.push(isTaken ? 'opened' : 'unavailable'); },
    ended: () => { undo.calls.push('ended'); },
  }),
  beginUndoTurn: async () => {
    undo.calls.push('begin');
    return undo.ready ? { ready: true, turnId: '1' } : { ready: false, reason: 'vault-too-large' };
  },
  endUndoTurn: async () => { undo.calls.push('end'); },
  setAsideOthersChanges: async () => { undo.calls.push('note'); },
  noteUndoToolSettled: () => {},
  closeUndoGroup: () => { undo.calls.push('close'); },
}));

import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { approvalOutcome } from './approval-outcome';
import { useBuildUnfinished } from './build-unfinished';
import { connectionKey, conversations } from './conversation-store';
import { useVaultAgent, type UseVaultAgentArgs } from './use-vault-agent';
import { EMPTY_SCREEN_CONTEXT } from '@/features/vault-agent/model/screen-context.fixture';
import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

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
      outputLimit: 'output limit',
      aborted: 'aborted',
      networkFailed: 'network failed',
      timedOut: 'timed out',
      rateLimited: 'rate limited',
      rejected: 'rejected',
      providerError: 'provider error',
      modelUnknown: 'model unknown',
      keyUnreadable: 'key unreadable',
      modelInvalid: 'model invalid',
      auditBlocked: 'audit blocked',
      answerUnrecorded: 'answer unrecorded',
      cloudModel: 'cloud model',
      cloudModelUnconfirmed: 'cloud model unconfirmed',
      providerRefused: 'provider refused',
      modelStopped: 'model stopped',
      modelWithoutTools: 'model without tools',
      failed: 'The request could not be completed.',
    },
  };
}

const consent = () => {
  const { connection } = conversations.read('/vault');
  if (connection) conversations.accept('/vault', connectionKey(connection)!);
};

/** A page whose person has accepted the consent sheet. */
const openPage: typeof renderHook = (render, options) => {
  const page = renderHook(render, options);
  act(consent);
  return page;
};

const PATCH_ARGS = { slug: 'capabilities/payment', body: 'Charges a card.' };

/** One round that calls a write, then an answer; `outcome` is what the app made of the call. */
function writeTurn(name: string, toolArgs: Record<string, unknown>, outcome: 'applied' | 'held' | 'previewed', because: WaitsBecause = 'policy'): AgentTurnEvent[] {
  const heldArgs = outcome === 'previewed' ? { ...toolArgs, confirm: true } : toolArgs;
  return [
    { seq: 1, kind: 'sent', roundsUsed: 1, sentChars: 100, auditCount: 1 },
    { seq: 2, kind: 'toolCall', callId: 'toolu_0', name, args: toolArgs, gate: 'write', previews: name === 'connect_project_source' },
    ...(outcome === 'applied' ? [] : [{ seq: 3, kind: 'writeWaits' as const, callId: 'toolu_0', because, files: ['capabilities/payment.md'] }, {
      seq: 3, kind: 'writeHeld' as const, heldId: 'toolu_0-1', callId: 'toolu_0', name, args: heldArgs,
      shown: outcome === 'previewed' ? 'Would bind it. Nothing written yet.' : JSON.stringify(toolArgs, null, 2),
      shownKind: outcome === 'previewed' ? 'preview' as const : 'arguments' as const,
    }]),
    {
      seq: 4, kind: 'toolResult', callId: 'toolu_0', name, args: toolArgs, target: 'capabilities/payment', sentChars: 50,
      outcome: outcome === 'applied' ? 'ok' : 'blocked-write', summary: name, applied: outcome === 'applied',
    },
    { seq: 5, kind: 'sent', roundsUsed: 2, sentChars: 200, auditCount: 2 },
    { seq: 6, kind: 'text', paragraphs: [{ text: 'Done.', citations: [] }], grounding: 'unread', sources: [], nextStep: null },
    { seq: 7, kind: 'done' },
  ];
}

beforeEach(() => {
  conversations.reset();
  runner.streams = [];
  runner.started = [];
  runner.asked = [];
  runner.play = null;
  bridge.applied = [];
  bridge.closed = [];
  bridge.reply = { isError: false, text: '' };
  bridge.rejection = null;
  undo.ready = true;
  undo.calls = [];
  writes.refresh.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

/**
 * A turn that throws is still a turn that ended: the app's bridge can reject, and a skipped reset
 * would leave the panel `running` forever.
 */
describe('useVaultAgent: a turn that ends badly still ends', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('releases running and the elapsed clock, marks the turn failed, and logs the error', async () => {
    const thrown = new Error('runner bridge died');
    runner.play = () => Promise.reject(thrown);
    const { result } = openPage(() => useVaultAgent(args()));
    await act(async () => { await result.current.send('what changed?'); });
    expect(result.current.running).toBe(false);
    expect(result.current.elapsedSeconds).toBeNull();
    expect(result.current.turns.at(-1)?.status).toBe('failed');
    expect(result.current.turns.at(-1)?.events.at(-1)).toMatchObject({ kind: 'notice', code: 'failed', text: 'The request could not be completed. (runner bridge died)' });
    expect(console.error).toHaveBeenCalledWith('[vault-agent] turn failed', thrown);
    // The folder is no longer said to have a turn open, even so.
    expect(undo.calls).toEqual(['ended']);
  });

  it('shows a failed send with the vendor\'s sentence, and accepts the next send', async () => {
    runner.streams = [
      [{ seq: 1, kind: 'sent', roundsUsed: 1, sentChars: 10, auditCount: 1 }, { seq: 2, kind: 'error', code: 'failed', detail: 'invalid-provider-response' }],
      [{ seq: 1, kind: 'sent', roundsUsed: 1, sentChars: 10, auditCount: 1 }, { seq: 2, kind: 'text', paragraphs: [{ text: 'Ready.', citations: [] }], grounding: 'unread', sources: [], nextStep: null }, { seq: 3, kind: 'done' }],
    ];
    const { result } = openPage(() => useVaultAgent(args()));
    await act(async () => { await result.current.send('Inspect evidence'); });
    expect(result.current.turns.at(-1)?.events.at(-1)).toEqual({ kind: 'notice', code: 'failed', text: 'The request could not be completed. (invalid-provider-response)' });
    await act(async () => { await result.current.send('Try again'); });
    expect(result.current.running).toBe(false);
    expect(result.current.turns.map((turn) => turn.status)).toEqual(['failed', 'done']);
  });

  it('marks a turn failed when there is no app to run it', async () => {
    runner.play = async () => null;
    const { result } = openPage(() => useVaultAgent(args()));
    await act(async () => { await result.current.send('question'); });
    expect(result.current.turns.at(-1)?.status).toBe('failed');
  });
});

describe('useVaultAgent: Stop', () => {
  it('ends a turn stopped before its first send as stopped, with its notice', async () => {
    runner.play = ({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('The turn was stopped.', 'AbortError')));
    });
    const { result } = openPage(() => useVaultAgent(args()));
    let sending!: Promise<void>;
    act(() => { sending = result.current.send('question'); });
    await waitFor(() => expect(runner.started).toHaveLength(1));
    await act(async () => { result.current.stop(); await sending; });
    expect(result.current.turns.at(-1)).toMatchObject({ status: 'aborted' });
    expect(result.current.turns.at(-1)?.events.at(-1)).toEqual({ kind: 'notice', code: 'aborted', text: 'aborted' });
    expect(result.current.running).toBe(false);
    expect(undo.calls).toEqual(['ended']);
  });

  it('keeps a newer turn running when a stopped one ends after it started', async () => {
    const ends: (() => void)[] = [];
    runner.play = (played) => new Promise((resolve) => {
      ends.push(() => { void Promise.resolve(played.onEvent({ seq: 1, kind: 'cancelled' })).then(() => resolve('ended')); });
    });
    const { result } = openPage(() => useVaultAgent(args()));
    let firstSend!: Promise<void>;
    let secondSend!: Promise<void>;
    await act(async () => { firstSend = result.current.send('first'); });
    await waitFor(() => expect(runner.started).toHaveLength(1));
    act(() => { result.current.stop(); });
    await act(async () => { secondSend = result.current.send('second'); });
    await waitFor(() => expect(runner.started).toHaveLength(2));
    await act(async () => { ends[0]!(); await firstSend; });
    expect(result.current.running).toBe(true);
    expect(result.current.turns[0]).toMatchObject({ status: 'aborted' });
    act(() => { result.current.stop(); });
    expect(runner.started[1]!.signal.aborted).toBe(true);
    await act(async () => { ends[1]!(); await secondSend; });
    expect(result.current.running).toBe(false);
  });

  it('publishes no card for a write a stopped turn left waiting', async () => {
    const [sent, call, waits, held, row] = writeTurn('patch_concept', PATCH_ARGS, 'held');
    let finish!: () => void;
    runner.play = async (played) => {
      played.onEvent(sent!);
      await new Promise<void>((resolve) => { finish = resolve; });
      for (const event of [call!, waits!, held!, row!, { seq: 5, kind: 'cancelled' as const }]) played.onEvent(event);
      return 'ended';
    };
    const { result } = openPage(() => useVaultAgent(args()));
    let pending!: Promise<void>;
    await act(async () => { pending = result.current.send('edit it'); });
    await waitFor(() => expect(runner.started).toHaveLength(1));
    act(() => { result.current.stop(); });
    await act(async () => { finish(); await pending; });
    expect(result.current.approval).toBeNull();
    expect(result.current.turns.at(-1)?.status).toBe('aborted');
  });
});

for (const retirement of ['stop', 'connection', 'coding agent'] as const) {
  it(`gives the turn its stop signal and retires it on ${retirement}`, async () => {
    let end!: () => void;
    runner.play = (played) => new Promise((resolve) => { end = () => { void Promise.resolve(played.onEvent({ seq: 1, kind: 'cancelled' })).then(() => resolve('ended')); }; });
    const hook = openPage((input) => useVaultAgent(input), { initialProps: args() });
    let sending!: Promise<void>;
    act(() => { sending = hook.result.current.send('question'); });
    await waitFor(() => expect(runner.started).toHaveLength(1));
    const { signal } = runner.started[0]!;
    const conversationId = hook.result.current.conversationId;
    act(() => {
      if (retirement === 'stop') hook.result.current.stop();
      else hook.rerender({ ...args(), provider: retirement === 'connection' ? 'openai' : null });
    });
    expect(signal.aborted).toBe(true);
    // Another connection ends the conversation's server; a stop keeps it for the next turn.
    if (retirement === 'stop') expect(bridge.closed).toEqual([]);
    else expect(bridge.closed).toEqual([conversationId]);
    await act(async () => { end(); await sending; });
    expect(hook.result.current.turns.map((turn) => turn.status)).toEqual(['aborted']);
  });
}

it('reads the folder again after a turn that wrote, though a later write of the same call id waits', async () => {
  // Gemini numbers its calls anew in each reply.
  const [sent, call, row] = writeTurn('patch_concept', PATCH_ARGS, 'applied');
  runner.streams = [[sent!, call!, row!, ...writeTurn('patch_concept', PATCH_ARGS, 'held').slice(1)]];
  const { result } = openPage(() => useVaultAgent(args()));
  await act(async () => { await result.current.send('edit both'); });
  expect(result.current.approval?.calls).toHaveLength(1);
  expect(writes.refresh).toHaveBeenCalledOnce();
});

describe('useVaultAgent: leaving the page', () => {
  const [sent, call, row] = writeTurn('patch_concept', PATCH_ARGS, 'applied');
  const [, , waits, heldWrite, waitingRow] = writeTurn('patch_concept', PATCH_ARGS, 'held');
  const DONE: AgentTurnEvent = { seq: 9, kind: 'done' };
  const open = (over: Partial<UseVaultAgentArgs> = {}) => openPage((input) => useVaultAgent(input), { initialProps: { ...args(), ...over } });

  /** Starts a turn whose events the test hands over, and returns once the app runs it. */
  async function startTurn(page: ReturnType<typeof open>) {
    let finish!: () => void;
    runner.play = () => new Promise((resolve) => { finish = () => resolve('ended'); });
    act(() => { void page.result.current.send('question'); });
    await waitFor(() => expect(runner.started).toHaveLength(1));
    const { onEvent, signal, asksEveryWrite } = runner.started[0]!;
    return {
      signal,
      asksEveryWrite,
      hear: async (...events: AgentTurnEvent[]) => {
        for (const event of events) await act(async () => { onEvent(event); });
      },
      finish: () => act(async () => { finish(); }),
    };
  }

  it('keeps the turn running, and a page that comes back shows all of it once', async () => {
    const page = open();
    const turn = await startTurn(page);
    await turn.hear(sent!);
    page.unmount();
    expect(turn.signal.aborted).toBe(false);
    await turn.hear(call!, row!);

    const back = open();
    expect(back.result.current.running).toBe(true);
    expect(back.result.current.turns.map((shown) => shown.events.map((event) => event.kind))).toEqual([['user', 'toolLine']]);
    await turn.hear(DONE);
    await turn.finish();
    await waitFor(() => expect(back.result.current.running).toBe(false));
    expect(back.result.current.turns.map((shown) => [shown.status, shown.events.length])).toEqual([['done', 2]]);
    expect(back.result.current.sessionSummary).toEqual({ concepts: 1, relations: 0 });
    expect(runner.started).toHaveLength(1);
    expect(undo.calls).toEqual(['ended']);
  });

  it('ends the tool server only after the turn, when nobody looks and no card waits', async () => {
    const page = open();
    const { conversationId } = page.result.current;
    const turn = await startTurn(page);
    page.unmount();
    expect(bridge.closed).toEqual([]);
    await turn.hear(sent!, DONE);
    await turn.finish();
    await waitFor(() => expect(bridge.closed).toEqual([conversationId]));
    const back = open();
    expect(back.result.current.conversationId).toBe(conversationId);
    back.unmount();
    expect(bridge.closed).toEqual([conversationId]);
  });

  it('leaves a card that appears meanwhile waiting, with its write still held, until the person answers it', async () => {
    writeAskBeforeEveryWrite(true);
    const page = open();
    const turn = await startTurn(page);
    page.unmount();
    await turn.hear(sent!, call!, waits!, heldWrite!, waitingRow!, DONE);
    await turn.finish();
    await waitFor(() => expect(undo.calls).toEqual(['ended']));
    expect(bridge.closed).toEqual([]);
    expect(bridge.applied).toEqual([]);

    const back = open();
    expect(back.result.current.approval).toMatchObject({ status: 'pending' });
    await act(async () => { await back.result.current.apply(); });
    expect(bridge.applied).toEqual([{ heldId: 'toolu_0-1', conversationId: back.result.current.conversationId, agent: 'anthropic' }]);
    expect(back.result.current.approval?.status).toBe('applied');
  });

  it('says that every write asks once the setting is switched on elsewhere', async () => {
    const page = open();
    const turn = await startTurn(page);
    expect(turn.asksEveryWrite()).toBe(false);
    page.unmount();
    writeAskBeforeEveryWrite(true);
    expect(turn.asksEveryWrite()).toBe(true);
  });

  it('starts one turn from two pages, and one page going leaves it to the other', async () => {
    const page = open();
    const other = open();
    const turn = await startTurn(page);
    await act(async () => { await other.result.current.send('question'); });
    expect(runner.started).toHaveLength(1);
    expect(other.result.current.turns).toHaveLength(1);
    page.unmount();
    expect(other.result.current.running).toBe(true);
    await turn.hear(DONE);
    await turn.finish();
    await waitFor(() => expect(other.result.current.running).toBe(false));
    expect(bridge.closed).toEqual([]);
  });

  it('applies a card once from two pages', async () => {
    undo.ready = false;
    runner.streams = [writeTurn('patch_concept', PATCH_ARGS, 'held')];
    const page = open();
    const other = open();
    await act(async () => { await page.result.current.send('Tighten the payment note.'); });
    await act(async () => { await Promise.all([page.result.current.apply(), other.result.current.apply()]); });
    expect(bridge.applied).toHaveLength(1);
  });

  it('keeps each folder its own conversation', async () => {
    runner.streams = [[DONE]];
    const page = open();
    await act(async () => { await page.result.current.send('question'); });
    page.rerender({ ...args(), vaultPath: '/other' });
    expect(page.result.current.turns).toEqual([]);
    page.rerender(args());
    expect(page.result.current.turns).toHaveLength(1);
  });

  it('sends a named vendor no local address, also when one is set up', async () => {
    runner.streams = [[DONE]];
    const page = open({ localEndpoint: { baseUrl: 'http://localhost:11434', model: 'fixture' } });
    await act(async () => { await page.result.current.send('question'); });
    expect(runner.started[0]!.turn).toMatchObject({ provider: 'anthropic', baseUrl: null, model: null });
  });
});

describe('useVaultAgent: the turn the app runs', () => {
  it('asks the app for the turn the person sent, with the screen as context', async () => {
    runner.streams = [[{ seq: 1, kind: 'done' }]];
    const hook = openPage(() => useVaultAgent({ ...args(), screenContext: { ...EMPTY_SCREEN_CONTEXT, focusedSlug: 'capabilities/payment' } }));
    await act(async () => { await hook.result.current.send('What does payment do?'); });
    expect(runner.started[0]!.turn).toEqual({
      conversationId: hook.result.current.conversationId,
      vaultPath: '/vault',
      provider: 'anthropic',
      baseUrl: null,
      model: null,
      system: hook.result.current.systemPrompt,
      question: 'What does payment do?',
      screenContextBlock: expect.stringContaining('looking_at: capabilities/payment'),
      construction: false,
    });
  });

  it('draws a round\'s words with the tool row that follows them, as the panel always has', async () => {
    let next!: () => void;
    runner.play = async (played) => {
      played.onEvent({ seq: 0, kind: 'undoOpened', unavailable: null });
      played.onEvent({ seq: 1, kind: 'sent', roundsUsed: 1, sentChars: 10, auditCount: 1 });
      played.onEvent({ seq: 2, kind: 'text', paragraphs: [{ text: 'Reading first.', citations: [] }], grounding: 'unread', sources: [], nextStep: null });
      await new Promise<void>((resolve) => { next = resolve; });
      played.onEvent({ seq: 3, kind: 'toolResult', callId: 'x', name: 'delete_concept', args: {}, target: '', sentChars: 5, outcome: 'unknown-tool', summary: 'delete_concept', applied: false });
      await new Promise<void>((resolve) => { next = resolve; });
      played.onEvent({ seq: 4, kind: 'done' });
      return 'ended';
    };
    const hook = openPage(() => useVaultAgent(args()));
    let sending!: Promise<void>;
    act(() => { sending = hook.result.current.send('question'); });
    await waitFor(() => expect(runner.started).toHaveLength(1));
    // The turn says it runs before the app is asked, but the render can land after the ask:
    // wait for the screen's state, then check that the round's words are still held back.
    await waitFor(() => expect(hook.result.current.turns.at(-1)).toMatchObject({ status: 'running', auditCount: 0 }));
    expect(hook.result.current.turns.at(-1)?.events.map((event) => event.kind)).toEqual(['user']);
    act(() => { next(); });
    await waitFor(() => expect(hook.result.current.turns.at(-1)?.events.map((event) => event.kind)).toEqual(['user', 'assistant', 'toolLine']));
    expect(hook.result.current.turns.at(-1)).toMatchObject({ status: 'running', auditCount: 1 });
    await act(async () => { next(); await sending; });
    expect(hook.result.current.turns.at(-1)?.status).toBe('done');
  });

  it('runs Build from code as a construction turn with the local model chosen in settings', async () => {
    runner.streams = [[{ seq: 1, kind: 'done' }]];
    const hook = openPage(() => useVaultAgent({ ...args(), provider: 'local', localEndpoint: { baseUrl: 'http://localhost:11434', model: 'fixture' } }));
    await act(async () => { await hook.result.current.buildFromCode('Build the map from the connected code.'); });
    expect(runner.started[0]!.turn).toMatchObject({ provider: 'local', baseUrl: 'http://localhost:11434', model: 'fixture', construction: true, question: 'Build the map from the connected code.' });
    expect(hook.result.current.turns.at(-1)?.events[0]).toMatchObject({ kind: 'user', text: 'Build the map from the connected code.' });
  });
});

describe('useVaultAgent: what the writes of a turn leave on screen', () => {
  it('counts a write that applied at once and refreshes the map', async () => {
    runner.streams = [writeTurn('patch_concept', PATCH_ARGS, 'applied')];
    const hook = openPage(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    expect(hook.result.current.approval).toBeNull();
    expect(undo.calls).toEqual(['opened', 'ended']);
    expect(hook.result.current.sessionSummary).toEqual({ concepts: 1, relations: 0 });
    expect(writes.refresh).toHaveBeenCalledTimes(1);
  });

  it('holds the edit on a card showing the exact arguments while undo is not ready, and Apply names the held write', async () => {
    undo.ready = false;
    runner.streams = [writeTurn('patch_concept', PATCH_ARGS, 'held', 'undo-not-ready')];
    const hook = openPage(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    expect(hook.result.current.undoUnavailable).toBe('vault-too-large');
    expect(hook.result.current.approval).toMatchObject({
      status: 'pending',
      reason: 'undo-not-ready',
      calls: [{ id: 'toolu_0-1', name: 'patch_concept', args: PATCH_ARGS, shown: JSON.stringify(PATCH_ARGS, null, 2), shownKind: 'arguments', files: ['capabilities/payment.md'] }],
    });

    await act(async () => { await hook.result.current.apply(); });
    expect(bridge.applied).toEqual([{ heldId: 'toolu_0-1', conversationId: hook.result.current.conversationId, agent: 'anthropic' }]);
    expect(hook.result.current.approval?.status).toBe('applied');
    expect(hook.result.current.sessionSummary).toEqual({ concepts: 1, relations: 0 });
  });

  it('says that the setting holds the edit, and Cancel sends nothing', async () => {
    runner.streams = [writeTurn('patch_concept', PATCH_ARGS, 'held', 'ask-every-write')];
    const hook = openPage(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    expect(hook.result.current.approval).toMatchObject({ status: 'pending', reason: 'ask-every-write' });
    act(() => { hook.result.current.cancelApproval(); });
    expect(hook.result.current.approval?.status).toBe('cancelled');
    expect(bridge.applied).toEqual([]);
  });

  it('takes Ask before every write switched on mid-turn at the next question, and never widens a turn', async () => {
    runner.play = async ({ onEvent, asksEveryWrite }) => {
      for (const on of [false, true, false]) {
        writeAskBeforeEveryWrite(on);
        runner.asked.push(asksEveryWrite());
      }
      onEvent({ seq: 1, kind: 'done' });
      return 'ended';
    };
    const hook = openPage(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    expect(runner.asked).toEqual([false, true, true]);
  });

  it('shows the server\'s own preview for a binding of the opened folder', async () => {
    const input = { projectSlug: 'projects/app', rootPath: '/vault' };
    runner.streams = [writeTurn('connect_project_source', input, 'previewed', 'ask-every-write')];
    const hook = openPage(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Connect the code.'); });
    expect(hook.result.current.approval).toMatchObject({
      reason: 'ask-every-write',
      calls: [{ name: 'connect_project_source', shown: 'Would bind it. Nothing written yet.', shownKind: 'preview', args: { ...input, confirm: true } }],
    });
  });

  describe('a build is unfinished until something finalizes the map in that folder', () => {
    const FINALIZE = ['finalize_project_meaning', { projectSlug: 'projects/p' }] as const;
    const refused = writeTurn(...FINALIZE, 'applied').map((event) => (event.kind === 'toolResult' ? { ...event, outcome: 'error' as const, applied: false } : event));
    const hook = (over: Partial<UseVaultAgentArgs> = {}) => openPage(() => ({
      agent: useVaultAgent({ ...args(), ...over }), here: useBuildUnfinished('/vault'), elsewhere: useBuildUnfinished('/other'),
    }));

    it.each<[string, AgentTurnEvent[], boolean]>([
      ['finalized', writeTurn(...FINALIZE, 'applied'), false],
      ['stopped by itself', writeTurn('patch_concept', PATCH_ARGS, 'applied'), true],
      ['refused at the end', refused, true],
      ['its provider failed', [{ seq: 1, kind: 'error', code: 'failed', detail: null }], true],
    ])('%s', async (_ending, stream, unfinished) => {
      runner.streams.push(stream);
      const { result } = hook();
      await act(async () => { await result.current.agent.buildFromCode('Build the map'); });
      expect([result.current.here, result.current.elsewhere]).toEqual([unfinished, false]);
    });

    it.each<[string, string | null, boolean]>([
      ['written', null, false],
      ['already as the server would write it', 'tools-wrote-nothing: finalize_project_meaning', false],
      ['refused', 'source-root-not-granted: finalize_project_meaning', true],
    ])('its finalize applied from the card: %s', async (_what, rejection, unfinished) => {
      bridge.rejection = rejection;
      runner.streams.push(writeTurn(...FINALIZE, 'held'));
      const { result } = hook();
      await act(async () => { await result.current.agent.buildFromCode('Build the map'); });
      expect(result.current.here).toBe(true);
      await act(async () => { await result.current.agent.apply(); });
      expect(result.current.here).toBe(unfinished);
    });

    it('a later ordinary turn finishes it, and forgetting the conversation does not', async () => {
      runner.streams.push(writeTurn('patch_concept', PATCH_ARGS, 'applied'), writeTurn(...FINALIZE, 'applied'));
      const { result } = hook();
      await act(async () => { await result.current.agent.buildFromCode('Build the map'); });
      act(() => { conversations.forget('/vault'); });
      expect(result.current.here).toBe(true);
      act(consent);
      await act(async () => { await result.current.agent.send('Finish it'); });
      expect(result.current.here).toBe(false);
    });
  });

  it('has the connected code read again after a write, applied at once or from the card', async () => {
    const before = lookAtGitAgain();
    runner.streams.push(writeTurn('patch_concept', PATCH_ARGS, 'applied'), writeTurn('connect_project_source', { projectSlug: 'projects/p', rootPath: '/elsewhere' }, 'held'));
    const { result } = openPage(() => useVaultAgent(args()));
    await act(async () => { await result.current.send('Fix it'); });
    await act(async () => { await result.current.send('Connect it'); });
    await act(async () => { await result.current.apply(); });
    expect(lookAtGitAgain()).toBe(before + 3);
  });

  it('counts nothing for a write the server answered without writing', async () => {
    undo.ready = true;
    runner.streams.push(writeTurn('patch_concept', PATCH_ARGS, 'applied').map((event) => (event.kind === 'toolResult' ? { ...event, applied: false } : event)));
    const { result } = openPage(() => useVaultAgent(args()));
    await act(async () => { await result.current.send('Fix it'); });
    expect(result.current.sessionSummary).toEqual({ concepts: 0, relations: 0 });
  });

  it('never says applied when the server answered that it wrote nothing', async () => {
    bridge.rejection = 'tools-wrote-nothing: patch_concept';
    runner.streams.push(writeTurn('patch_concept', PATCH_ARGS, 'held'));
    const { result } = openPage(() => useVaultAgent(args()));
    await act(async () => { await result.current.send('Fix it'); });
    await act(async () => { await result.current.apply(); });
    expect(result.current.approval?.status).toBe('failed');
    expect(approvalOutcome(result.current.approval?.failures, { lookup: () => undefined, callFailed: 'failed', sourceAccessRequired: 'choose it' })).toMatchObject({ notWritten: 1, unconfirmed: 0 });
    expect(result.current.sessionSummary).toEqual({ concepts: 0, relations: 0 });
  });

  it('says which applied write the server refused', async () => {
    undo.ready = false;
    runner.streams = [writeTurn('patch_concept', PATCH_ARGS, 'held')];
    const hook = openPage(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    bridge.reply = { text: 'concept-not-found: capabilities/payment', isError: true };
    await act(async () => { await hook.result.current.apply(); });
    expect(hook.result.current.approval?.status).toBe('failed');
    expect(hook.result.current.approval?.failures).toEqual([{ id: 'toolu_0-1', text: 'concept-not-found: capabilities/payment', from: 'tool' }]);
  });

  it('keeps the app\'s refusal of an applied write apart from a server\'s reply', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    undo.ready = false;
    runner.streams = [writeTurn('patch_concept', PATCH_ARGS, 'held')];
    const hook = openPage(() => useVaultAgent(args()));
    await act(async () => { await hook.result.current.send('Tighten the payment note.'); });
    bridge.rejection = 'tools-ended: the server ended';
    await act(async () => { await hook.result.current.apply(); });
    expect(hook.result.current.approval?.status).toBe('failed');
    expect(hook.result.current.approval?.failures).toEqual([{ id: 'toolu_0-1', text: 'tools-ended: the server ended', from: 'app' }]);
  });
});
