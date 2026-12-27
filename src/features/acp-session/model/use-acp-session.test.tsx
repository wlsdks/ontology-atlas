import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentsEnded } from '@/tests/helpers/agents-ended';
import { waitFor } from '@/tests/helpers/wait-for';
import { agentUsage } from '@/entities/agent-usage';
import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';

/**
 * Never start two adapters. Tested at hook level because the defect needs the real
 * condition: `start` called again while starting. Two processes leave the session id on one
 * and the lines on the other (`Session not found`) and orphan the first.
 */

const bridge = vi.hoisted(() => ({
  starts: 0,
  mayHaveHand: undefined as boolean | undefined,
  /** The turn that came with each request, null where none did. */
  handTurns: [] as unknown[],
  vaultServerAsks: undefined as boolean | undefined,
  /** Whether each program was told, as it began, that every write is to ask. */
  asksEveryWrite: [] as Array<boolean | undefined>,
  /** A handle to hold process startup — this is what creates "while starting". */
  release: null as (() => void) | null,
  listener: null as ((line: string) => void) | null,
  /** The adapter's diagnostic output — the only window onto "it never moves past starting". */
  stderr: null as ((line: string) => void) | null,
  /** Notices sent by the shell — the fact that the permission gate could not be raised arrives this way. */
  notice: null as ((message: string) => void) | null,
  /** Per-session exit callbacks — kept so an already-queued earlier event can be fired again. */
  exits: new Map<string, () => void>(),
  /** Reproduces a failure to apply the session-mode permission gate. */
  failSetMode: false,
  /** The `modes` block `session/new` answers with. Null means the adapter advertised none. */
  sessionModes: null as unknown,
  /** The `models` block `session/new` answers with. Null means the adapter offers none. */
  sessionModels: null as unknown,
  stopped: [] as string[],
  /** Holds the end of the old agent; null ends it at once. */
  stopping: null as Promise<void> | null,
  /** What ending an agent fails with; null ends it. */
  failStop: null as string | null,
  /** The requests we sent — the only window onto "what did we put on the wire". */
  sent: [] as Array<{ id?: number; method?: string; params?: unknown }>,
  holdPrompt: false,
  pendingPrompt: null as number | null,
  failLoad: false,
  told: [] as Array<Record<string, unknown>>,
  /** The conversations `session/list` answers with. */
  listed: [] as Array<{ sessionId: string; cwd: string; updatedAt: string }>,
  /** What `session/new` and `session/prompt` fail with; null answers them. */
  failNew: null as string | null,
  failPrompt: null as string | null,
  /** The JSON-RPC code `session/list` fails with; null answers an empty list. */
  failList: null as number | null,
  newSessionId: 's-1',
  tellsModeChanges: false,
  /** What Rust hands a fix session's screen (`acpFixAgentStart`); null when the agent cannot be sandboxed. */
  fixAgentStart: null as null | { sessionMeta: Record<string, unknown> | null; mode: string },
  /** Holds the Rust-owned adapter fetch; null answers at once. */
  prepare: null as null | {
    calls: number;
    progress: ((bytes: number | null) => void) | null;
    finish: (() => void) | null;
  },
}));

vi.mock('@/shared/lib/agent-chat/tauri-acp-session', () => ({
  prepareAcpAdapter: async (_runtimeId: string, onProgress: (bytes: number | null) => void) => {
    const held = bridge.prepare;
    if (!held) return 'ready';
    held.calls += 1;
    held.progress = onProgress;
    await new Promise<void>((resolve) => {
      held.finish = resolve;
    });
    return 'fetched';
  },
  startAcpSession: async (runtimeId: string, _cwd: string, options?: { vaultServerAsks?: boolean; asksEveryWrite?: boolean; mayHaveHand?: boolean }) => {
    bridge.starts += 1;
    bridge.mayHaveHand = options?.mayHaveHand;
    bridge.asksEveryWrite.push(options?.asksEveryWrite);
    bridge.vaultServerAsks = options?.vaultServerAsks;
    bridge.tellsModeChanges = runtimeId === 'claude-acp';
    // The first call is held — meanwhile a second one gets its chance to enter.
    await new Promise<void>((resolve) => {
      bridge.release = resolve;
    });
    return `acp-${bridge.starts}`;
  },
  /*
   * The handshake **is answered.** With no answer the session never stands, and then this test
   * measures "is there no response" rather than "did the lock hold".
   */
  sendAcpLine: async (_id: string, line: string, handTurn?: unknown) => {
    const message = JSON.parse(line) as { id?: number; method?: string; params?: unknown };
    bridge.sent.push(message);
    if (message.method === 'session/prompt') bridge.handTurns.push(handTurn ?? null);
    else expect(handTurn).toBeUndefined();
    if (typeof message.id !== 'number') return;
    if (message.method === 'session/prompt' && bridge.holdPrompt) {
      bridge.pendingPrompt = message.id;
      return;
    }
    if (message.method === 'session/set_mode' && bridge.failSetMode) {
      queueMicrotask(() =>
        bridge.listener?.(
          JSON.stringify({
            jsonrpc: '2.0',
            id: message.id,
            error: { code: -32603, message: 'mode rejected' },
          }),
        ),
      );
      return;
    }
    if (message.method === 'session/set_mode' && bridge.tellsModeChanges) {
      const { sessionId, modeId } = message.params as { sessionId: string; modeId: string };
      queueMicrotask(() => bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'current_mode_update', currentModeId: modeId } } })));
    }
    if (message.method === 'session/list' && bridge.failList !== null) {
      const code = bridge.failList;
      queueMicrotask(() =>
        bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code, message: 'list failed' } })),
      );
      return;
    }
    if (message.method === 'session/load' && bridge.failLoad) {
      queueMicrotask(() =>
        bridge.listener?.(
          JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: 'no such session' } }),
        ),
      );
      return;
    }
    const refusal = message.method === 'session/new' ? bridge.failNew : message.method === 'session/prompt' ? bridge.failPrompt : null;
    if (refusal !== null) {
      queueMicrotask(() =>
        bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: refusal } })),
      );
      return;
    }
    if (message.method === 'session/load') {
      for (const update of bridge.told) {
        queueMicrotask(() => bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update } })));
      }
    }
    const result =
      message.method === 'session/list' && bridge.listed.length > 0 ? { sessions: bridge.listed } :
      message.method === 'session/new' || message.method === 'session/load'
        ? {
            sessionId: message.method === 'session/new' ? bridge.newSessionId : 's-1',
            ...(bridge.sessionModes ? { modes: bridge.sessionModes } : {}),
            ...(bridge.sessionModels ? { models: bridge.sessionModels } : {}),
          }
        : { protocolVersion: 1 };
    queueMicrotask(() =>
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: message.id, result })),
    );
  },
  stopAcpSession: async (id: string) => {
    bridge.stopped.push(id);
    if (bridge.failStop !== null) throw new Error(bridge.failStop);
    await bridge.stopping;
  },
  acpFixAgentStart: async () => bridge.fixAgentStart,
  listenToAcpSession: async (
    id: string,
    handlers: {
      onMessage?: (line: string) => void;
      onStderr?: (line: string) => void;
      onNotice?: (message: string) => void;
      onExit?: () => void;
    },
  ) => {
    bridge.listener = handlers.onMessage ?? null;
    bridge.stderr = handlers.onStderr ?? null;
    bridge.notice = handlers.onNotice ?? null;
    if (handlers.onExit) bridge.exits.set(id, handlers.onExit);
    return () => {
      bridge.listener = null;
      bridge.stderr = null;
      bridge.notice = null;
      bridge.exits.delete(id);
    };
  },
}));

/** Not ready, as the stub ships; the cases about writes without a card make it ready. */
const undo = vi.hoisted(() => ({ ready: false }));
// The real turn hooks, with readiness set by each case.
vi.mock('@/shared/lib/agent-undo', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/agent-undo')>(),
  isUndoReady: () => undo.ready,
}));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: (await import('@/tests/helpers/write-rule-stand-in')).invokeWriteRule,
}));
beforeEach(() => { writeRule.reset(); writeRule.placed = 'elsewhere'; });

import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { snapshotPermissionRequest } from './permissions/ask-permission';
import { HOLDS, writeRule } from '@/tests/helpers/write-rule-stand-in';
import { TEXT_DRAW_MS } from './conversation/use-drawn-events';
import { TURN_STOP_GRACE_MS, useAcpSession } from './use-acp-session';
import { unavailableTaskBaseline } from './tauri-task-baseline';

describe('queued permission identity', () => {
  it('snapshots and freezes each request raw guards and options independently', () => {
    const make = (id: number) => ({
      requestId: id, sessionId: 's-1', title: 'patch', toolCallId: `tool-${id}`,
      toolName: 'mcp__atlas-vault__patch_concept', toolKind: 'other' as const,
      filePath: null, reviewKind: 'ontology-write' as const,
      rawInput: { slug: `capabilities/${id}`, expected_mtime: id, confirm: true },
      options: [{ optionId: `allow-${id}`, kind: 'allow_once', name: 'Allow' }],
    });
    const first = make(1); const second = make(2);
    const queuedFirst = snapshotPermissionRequest(first);
    const queuedSecond = snapshotPermissionRequest(second);
    first.rawInput.expected_mtime = 99; first.options[0].optionId = 'mutated-first';
    second.rawInput.confirm = false; second.options[0].optionId = 'mutated-second';
    expect(queuedFirst.rawInput).toEqual({ slug: 'capabilities/1', expected_mtime: 1, confirm: true });
    expect(queuedFirst.options[0].optionId).toBe('allow-1');
    expect(queuedSecond.rawInput).toEqual({ slug: 'capabilities/2', expected_mtime: 2, confirm: true });
    expect(queuedSecond.options[0].optionId).toBe('allow-2');
    expect(Object.isFrozen(queuedFirst.rawInput)).toBe(true);
    expect(Object.isFrozen(queuedSecond.options)).toBe(true);
  });
});

/*
 * The hook reads the interface language so a button-started turn has one to answer in.
 * These tests render it bare, with no provider, which is the repository's usual shape for a
 * model hook — so the locale is mocked here the same way 27 other suites mock use-intl.
 */
vi.mock('use-intl', () => ({
  useLocale: () => 'ko',
  useTranslations: () => (key: string) => key,
}));

afterEach(async () => {
  cleanup();
  await agentsEnded();
  bridge.starts = 0;
  bridge.handTurns = [];
  bridge.asksEveryWrite = [];
  bridge.release = null;
  bridge.listener = null;
  bridge.stderr = null;
  bridge.notice = null;
  bridge.exits.clear();
  bridge.failSetMode = false;
  bridge.fixAgentStart = null;
  bridge.sessionModes = null;
  bridge.sessionModels = null;
  window.localStorage.clear();
  writeRule.placed = 'elsewhere';
  bridge.stopped = [];
  bridge.stopping = null;
  bridge.failStop = null;
  bridge.sent = [];
  bridge.holdPrompt = false;
  bridge.pendingPrompt = null;
  bridge.failLoad = false;
  bridge.told = [];
  bridge.listed = [];
  bridge.failNew = null;
  bridge.failPrompt = null;
  bridge.failList = null;
  bridge.newSessionId = 's-1';
  bridge.prepare = null;
  undo.ready = false;
  vi.useRealTimers();
});

describe('streamed text is drawn together', () => {
  const update = (body: Record<string, unknown>) => bridge.listener?.(JSON.stringify({
    jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: body },
  }));
  const say = (text: string) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
  const finish = () => bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'end_turn' } }));
  const answerOf = (events: readonly import('./conversation/acp-events').AcpEvent[]) =>
    events.flatMap((event) => (event.kind === 'agent' ? [event.text] : []));

  async function answering(putAway = false) {
    let draws = 0;
    const view = renderHook((props: { putAway: boolean }) => {
      draws += 1;
      return useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', putAway: props.putAway });
    }, { initialProps: { putAway } });
    const starting = view.result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; });
    bridge.holdPrompt = true;
    let sent!: Promise<unknown>;
    act(() => { sent = view.result.current.send('question'); });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    vi.useFakeTimers();
    return { ...view, sent, draws: () => draws };
  }

  it('shows the first words at once and draws a hundred more chunks in a few turns of the screen', async () => {
    const { result, draws } = await answering();
    act(() => { say('0'); });
    expect(answerOf(result.current.events)).toEqual(['0']);

    const before = draws();
    for (let chunk = 1; chunk <= 100; chunk += 1) {
      act(() => { say('.'); });
      act(() => { vi.advanceTimersByTime(2); });
    }
    act(() => { vi.advanceTimersByTime(TEXT_DRAW_MS); });
    expect(answerOf(result.current.events)).toEqual([`0${'.'.repeat(100)}`]);
    expect(draws() - before).toBeLessThanOrEqual(200 / TEXT_DRAW_MS + 1);
  });

  it('draws the text before a tool call with the call, never after it', async () => {
    const { result } = await answering();
    act(() => { say('I will '); });
    act(() => { say('look.'); update({ sessionUpdate: 'tool_call', toolCallId: 't-1', title: 'Read', status: 'pending' }); });
    expect(result.current.events.slice(-2).map((event) => event.kind)).toEqual(['agent', 'tool']);
    expect(answerOf(result.current.events)).toEqual(['I will look.']);
  });

  it('has the whole answer in the same drawing that says the turn is over', async () => {
    const { result, sent } = await answering();
    act(() => { say('All '); });
    act(() => { say('done.'); });
    await act(async () => { finish(); await sent; });
    expect(result.current.status).toBe('ready');
    expect(answerOf(result.current.events)).toEqual(['All done.']);
    expect(result.current.lastTurnUpdateAt).toBeNull();
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(result.current.lastTurnUpdateAt, 'a late timer said the ended turn is alive').toBeNull();
  });

  it('a panel put away draws less often and catches up the moment it is back', async () => {
    const { result, rerender } = await answering(true);
    act(() => { say('a'); });
    act(() => { say('b'); });
    act(() => { vi.advanceTimersByTime(TEXT_DRAW_MS * 2); });
    expect(answerOf(result.current.events)).toEqual(['a']);
    rerender({ putAway: false });
    expect(answerOf(result.current.events)).toEqual(['ab']);
  });
});

describe('analysis turn capture', () => {
  const answer = (text: string) => bridge.listener?.(JSON.stringify({
    jsonrpc: '2.0', method: 'session/update',
    params: { sessionId: 's-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } },
  }));
  const finish = () => bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'end_turn' } }));

  it('seals exact streamed text into the observer captured before a callback change', async () => {
    const firstDone = vi.fn();
    const secondDone = vi.fn();
    const first = vi.fn((_start: import('./turns/acp-turn').AcpTurnStart) => firstDone);
    const second = vi.fn(() => secondDone);
    const { result, rerender } = renderHook(({ observer }) => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/original-vault', onTurnStarted: observer }), { initialProps: { observer: first } });
    const starting = result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; });
    bridge.holdPrompt = true;
    let sent!: Promise<unknown>;
    act(() => { sent = result.current.send('Review this exact request.'); });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    act(() => answer('A cited '));
    const firstFrame = result.current.events;
    const firstAnswer = firstFrame.at(-1);
    Object.freeze(firstFrame);
    Object.freeze(firstAnswer);
    act(() => answer('answer.'));
    expect(firstAnswer).toMatchObject({ kind: 'agent', text: 'A cited ' });
    await waitFor(() => expect(result.current.events.at(-1)).toMatchObject({ kind: 'agent', id: firstAnswer?.id, text: 'A cited answer.' }));
    rerender({ observer: second });
    await act(async () => { finish(); await sent; });
    expect(firstDone).toHaveBeenCalledTimes(1);
    expect(secondDone).not.toHaveBeenCalled();
    const completion = firstDone.mock.calls[0][0];
    expect(completion.vaultRoot).toBe('/original-vault');
    expect(completion.outcome).toBe('completed');
    expect(completion.stopReason).toBe('end_turn');
    expect(completion.events.filter((event: { kind: string }) => event.kind === 'agent')).toEqual([expect.objectContaining({ text: 'A cited answer.' })]);
    expect(completion.userEventId).toBe(first.mock.calls[0][0].userEventId);
    expect(completion.events).toEqual(result.current.events);
    completion.events.forEach((event: unknown, index: number) => {
      expect(event).not.toBe(result.current.events[index]);
    });
    await act(async () => { await result.current.stop(); });
  });

  it('does not certify completion after cancellation or repeat capture after close', async () => {
    const done = vi.fn();
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', onTurnStarted: () => done }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; });
    bridge.holdPrompt = true;
    let sent!: Promise<unknown>;
    act(() => { sent = result.current.send('Review.'); });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    act(() => { answer('Partial result'); result.current.cancel(); });
    await act(async () => { finish(); await sent; await result.current.stop(); });
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0][0].outcome).toBe('cancelled');
  });

  it('captures a stopped in-flight turn once and ignores the disposed prompt result', async () => {
    const done = vi.fn();
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', onTurnStarted: () => done }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; });
    bridge.holdPrompt = true;
    let sent!: Promise<unknown>;
    act(() => { sent = result.current.send('Review before close.'); });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    act(() => answer('An unfinished answer'));
    await act(async () => { await result.current.stop(); await sent; });
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0][0]).toMatchObject({ outcome: 'cancelled', stopReason: 'session_closed' });
    expect(result.current.status).toBe('idle');
  });
});

describe('pre-prompt task baseline', () => {
  const baseline = () => unavailableTaskBaseline(
    '2026-09-14T00:00:00.000Z', '/vault', ['capabilities/refund'], ['document_missing'],
  );

  it('establishes the turn and waits for typed capture before launching the prompt', async () => {
    let release!: () => void;
    const capture = vi.fn(() => new Promise<ReturnType<typeof baseline>>((resolve) => { release = () => resolve(baseline()); }));
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', captureTaskBaseline: capture }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; });

    let sent!: Promise<unknown>;
    act(() => { sent = result.current.send('Review refund meaning.'); });
    await waitFor(() => expect(capture).toHaveBeenCalledTimes(1));
    expect(result.current.status).toBe('thinking');
    expect(result.current.events).toEqual([expect.objectContaining({ kind: 'user', text: 'Review refund meaning.' })]);
    expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(false);
    await act(async () => { release(); await sent; });
    expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(true);
    await act(async () => { await result.current.stop(); });
  });

  it('finishes a cancellation during capture without launching a prompt', async () => {
    let release!: () => void;
    const capture = () => new Promise<ReturnType<typeof baseline>>((resolve) => { release = () => resolve(baseline()); });
    const done = vi.fn();
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', captureTaskBaseline: capture, onTurnStarted: () => done }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; });
    let sent!: Promise<unknown>;
    act(() => { sent = result.current.send('Do not prompt after cancel.'); });
    await waitFor(() => expect(result.current.status).toBe('thinking'));
    act(() => result.current.cancel());
    await act(async () => { release(); await sent; });
    expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(false);
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'cancelled', stopReason: 'capture_cancelled' }));
    await act(async () => { await result.current.stop(); });
  });

  it('discards capture completion after the session generation is stopped', async () => {
    let release!: () => void;
    const capture = () => new Promise<ReturnType<typeof baseline>>((resolve) => { release = () => resolve(baseline()); });
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', captureTaskBaseline: capture }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; });
    let sent!: Promise<unknown>;
    act(() => { sent = result.current.send('Do not prompt after stop.'); });
    await waitFor(() => expect(result.current.status).toBe('thinking'));
    await act(async () => { await result.current.stop(); release(); await sent; });
    expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(false);
  });

  it.each(['context_changed', 'membership_changed'] as const)(
    'cancels a %s baseline instead of prompting, including same-path handle replacement',
    async (reason) => {
      const done = vi.fn();
      const capture = async () => unavailableTaskBaseline(
        '2026-09-14T00:00:00.000Z', '/vault', ['capabilities/refund'], [reason],
      );
      const { result } = renderHook(() => useAcpSession({
        runtimeId: 'claude-acp', vaultRoot: '/vault', captureTaskBaseline: capture,
        onTurnStarted: () => done,
      }));
      const starting = result.current.start();
      await waitFor(() => expect(bridge.release).not.toBeNull());
      await act(async () => { bridge.release?.(); await starting; await result.current.send('Unsafe stale scope.'); });
      expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(false);
      expect(done).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'cancelled', stopReason: 'capture_context_changed' }));
      await act(async () => { await result.current.stop(); });
    },
  );

  it('cancels when runtime or vault props change while capture is pending', async () => {
    let release!: () => void;
    const capture = () => new Promise<ReturnType<typeof baseline>>((resolve) => { release = () => resolve(baseline()); });
    const done = vi.fn();
    const { result, rerender } = renderHook(
      ({ runtimeId, vaultRoot }) => useAcpSession({ runtimeId, vaultRoot, captureTaskBaseline: capture, onTurnStarted: () => done }),
      { initialProps: { runtimeId: 'claude-acp', vaultRoot: '/same-path' } },
    );
    const starting = result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; });
    let sent!: Promise<unknown>;
    act(() => { sent = result.current.send('Scope changes while capturing.'); });
    await waitFor(() => expect(result.current.status).toBe('thinking'));
    rerender({ runtimeId: 'codex-acp', vaultRoot: '/replacement-vault' });
    await act(async () => { release(); await sent; });
    expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(false);
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'cancelled', stopReason: 'capture_context_changed' }));
    await act(async () => { await result.current.stop(); });
  });

  it('continues with an explicit unavailable baseline when capture itself rejects', async () => {
    const capture = async () => { throw new Error('read bridge failed'); };
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', captureTaskBaseline: capture }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; await result.current.send('Continue with unknown basis.'); });
    expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(true);
    await act(async () => { await result.current.stop(); });
  });
});

describe('adapter fetch: owned by the app, not by the panel', () => {
  it('shows the megabytes while Rust fetches, then starts the session from the cache', async () => {
    bridge.prepare = { calls: 0, progress: null, finish: null };
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }));
    const started = result.current.start();
    await waitFor(() => expect(bridge.prepare?.calls).toBe(1));
    expect(bridge.starts, 'the session must wait for the fetch, or a second npx downloads it again').toBe(0);

    act(() => bridge.prepare?.progress?.(null));
    expect(result.current.download).toEqual({ mb: null });
    act(() => bridge.prepare?.progress?.(42 * 1024 * 1024 + 1));
    expect(result.current.download).toEqual({ mb: 42 });

    await act(async () => {
      bridge.prepare?.finish?.();
    });
    await waitFor(() => expect(bridge.starts).toBe(1));
    expect(result.current.download, 'the fetch bar must not linger while the agent boots').toBeNull();
    await act(async () => {
      bridge.release?.();
      await result.current.stop();
      await started;
    });
  });

  it('leaves the fetch running when the panel unmounts mid-download, and the reopened panel joins it', async () => {
    bridge.prepare = { calls: 0, progress: null, finish: null };
    const first = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }));
    void first.result.current.start();
    await waitFor(() => expect(bridge.prepare?.calls).toBe(1));
    const finishFirst = bridge.prepare.finish;

    first.unmount();
    // Nothing tells Rust to stop: no session existed to stop, and the fetch is not the panel's.
    expect(bridge.stopped).toEqual([]);

    const reopened = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }));
    const restarted = reopened.result.current.start();
    await waitFor(() => expect(bridge.prepare?.calls).toBe(2));

    // Rust finishes the one download and answers both requests.
    await act(async () => {
      finishFirst?.();
      bridge.prepare?.finish?.();
    });
    await waitFor(() => expect(bridge.starts).toBe(1));
    expect(bridge.starts, 'the closed panel must not start a session once the fetch it waited on ends').toBe(1);
    await act(async () => {
      bridge.release?.();
      await reopened.result.current.stop();
      await restarted;
    });
  });
});

describe('one session: overlapping calls still make one process', () => {
  it('does nothing on the second call made while starting', async () => {
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }),
    );

    // Start the first attempt and **hold it** — this moment is "while starting".
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));

    // Call twice more in that state — the condition that occurred on the real thing.
    await act(async () => {
      await Promise.all([result.current.start(), result.current.start()]);
    });

    expect(
      bridge.starts,
      'a second start during startup makes two adapters and the session number and lines drift apart',
    ).toBe(1);

    /*
     * Cleanup — release the hold and close the session. Closing rejects the call that was awaiting an
     * answer, and `start` absorbs that itself and leaves only the status (that is the contract).
     */
    await act(async () => {
      bridge.release?.();
      await result.current.stop();
      await first;
    });
  });

  it('kills the process itself when closed mid-startup, leaving no ghost', async () => {
    /*
     * A test caught this one first too. `stop()` cleans up something that does not exist yet and
     * returns, after which `start()` runs on and **creates the process and client anyway** — the
     * adapter keeps running behind a closed screen.
     */
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));

    // Close at the moment the process has not started yet.
    await act(async () => {
      await result.current.stop();
      bridge.release?.();
      await first;
    });

    expect(bridge.stopped, 'not stopping what was starting leaves the adapter running after close').toContain('acp-1');
  });

  it('ends an agent still connecting once its folder is wanted elsewhere, and starts none until it is asked for', async () => {
    const { result, rerender } = renderHook(
      (away: { putAway: boolean; leftAtRest: boolean }) => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', ...away }),
      { initialProps: { putAway: true, leftAtRest: false } },
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));

    rerender({ putAway: true, leftAtRest: true });
    await act(async () => {
      bridge.release?.();
      await first;
    });
    expect(bridge.stopped).toContain('acp-1');
    expect(result.current.resting).toBe(true);

    rerender({ putAway: false, leftAtRest: false });
    await act(() => result.current.start());
    expect(bridge.starts, 'coming back is no request').toBe(1);
  });

  it('releases the lock when starting fails, so it is not left unable to start again', async () => {
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }),
    );
    bridge.failNew = 'fetch failed';
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });
    expect(result.current.status).toBe('error');

    // Nothing stops the session in between: closing would release the lock by itself.
    bridge.failNew = null;
    const second = result.current.start();
    await waitFor(() => expect(bridge.starts, 'a failed start left the conversation unable to start').toBe(2));
    await act(async () => {
      bridge.release?.();
      await result.current.stop();
      await second;
    });
  });

  it('does not let a late exit event of the previous session end the new session', async () => {
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });
    const oldExit = bridge.exits.get('acp-1');
    expect(oldExit).toBeTruthy();

    const switching = result.current.switchSession(null);
    await waitFor(() => expect(bridge.starts).toBe(2));
    await act(async () => {
      bridge.release?.();
      await switching;
    });
    expect(result.current.status).toBe('ready');

    act(() => oldExit?.());
    expect(result.current.status, 'a finished previous session turned the new session into exited').toBe('ready');

    await act(async () => {
      await result.current.send('새 세션은 살아 있어야 해');
    });
    expect(bridge.sent.filter((message) => message.method === 'session/prompt')).toHaveLength(1);

    await act(async () => {
      await result.current.stop();
    });
  });
});

describe('diagnostics: collected, but not shown normally', () => {
  it('collects real clues and not noise like npm warnings', async () => {
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });

    await waitFor(() => expect(bridge.stderr).toBeTruthy());
    act(() => {
      bridge.stderr?.('npm warn Unknown env config "_jsr-registry".');
      bridge.stderr?.('Authentication required');
      bridge.stderr?.('   ');
    });

    await waitFor(() => expect(result.current.diagnostics).toEqual(['Authentication required']));
    // A diagnostic is **neither a bubble nor a notice row** — mixed into the conversation it is noise.
    expect(result.current.events.filter((e) => e.kind === 'notice')).toHaveLength(0);

    await act(async () => {
      await result.current.stop();
    });
  });
});

describe('vault server: says it is plugged in only when it is', () => {
  it('has session/new carry the server and the instructions say so too', async () => {
    const { result } = renderHook(() =>
      useAcpSession({
        runtimeId: 'claude-acp',
        vaultRoot: '/vault',
        mcpServers: [{ name: 'atlas-vault', command: '/app/ontology-atlas-mcp', args: [] }],
      }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });

    const call = bridge.sent.find((m) => m.method === 'session/new');
    expect(call, 'session/new was never sent').toBeTruthy();
    const params = call?.params as Record<string, unknown>;
    expect(params.mcpServers).toEqual([
      { name: 'atlas-vault', command: '/app/ontology-atlas-mcp', args: [] },
    ]);
    const meta = params._meta as { systemPrompt?: { append?: string } } | undefined;
    const append = meta?.systemPrompt?.append ?? '';
    expect(append).toContain('`atlas-vault`');
    // The language of the screen travels with it, since a turn started by a button is English text.
    expect(append).toContain('Answer in Korean');
    /*
     * Construction routes to the card `connection_info` returns, breadth first, and writes in the
     * same run: a question carries its default instead of stopping the build.
     */
    expect(append).toContain('follow the construction card that `connection_info` returns');
    expect(append).toContain('cover the whole product in outline and place every ability the survey lists first, then read each capability by symbol and state the rule its returned context shows with the cite of those lines');
    expect(append).toContain('write everything in the same run');
    expect(append).toContain('say the default you will take and continue with it');
    expect(append).not.toMatch(/then wait|qualification|writePlan|independent evaluator/);

    await act(async () => {
      await result.current.stop();
    });
  });

  it('has session/new carry the further servers as they are when the session opens', async () => {
    let more = [{ name: 'notion', command: '/bin/old' }];
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }], readMoreServers: async () => more }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    more = [{ name: 'notion', command: '/bin/new' }];
    await act(async () => {
      bridge.release?.();
      await first;
    });
    expect(bridge.sent.find((m) => m.method === 'session/new')?.params).toMatchObject({ mcpServers: [{ name: 'atlas-vault' }, ...more] });
    await act(async () => { await result.current.stop(); });
  });

  it('**does not claim it is connected** without a server, so nobody hunts for a missing tool', async () => {
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });

    const call = bridge.sent.find((m) => m.method === 'session/new');
    const params = call?.params as Record<string, unknown>;
    const meta = params._meta as { systemPrompt?: { append?: string } } | undefined;
    expect(meta?.systemPrompt?.append).not.toContain('`atlas-vault`');
    expect(meta?.systemPrompt?.append).not.toContain('follow the construction card');
    // The remaining rules (write the why, do not leave the folder) stay as they are.
    expect(meta?.systemPrompt?.append).toContain('`why`');

    await act(async () => {
      await result.current.stop();
    });
  });

  it('does not claim a vault server exists when only externally connected tools are carried', async () => {
    /*
     * `hasVaultMcp` must mean our vault server is present, not that the array is non-empty;
     * external connectors alone must not make the session claim it or auto-allow `atlas-vault`.
     */
    const { result } = renderHook(() =>
      useAcpSession({
        runtimeId: 'claude-acp',
        vaultRoot: '/vault',
        mcpServers: [
          {
            name: 'notion',
            command: '/opt/homebrew/bin/npx',
            args: ['-y', '@notionhq/notion-mcp-server'],
            env: [],
          },
        ],
      }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });

    const call = bridge.sent.find((m) => m.method === 'session/new');
    const params = call?.params as Record<string, unknown>;
    // The connector is still handed over — Atlas passes it along, the agent runs it.
    expect(params.mcpServers).toEqual([
      {
        name: 'notion',
        command: '/opt/homebrew/bin/npx',
        args: ['-y', '@notionhq/notion-mcp-server'],
        env: [],
      },
    ]);
    const meta = params._meta as { systemPrompt?: { append?: string } } | undefined;
    expect(meta?.systemPrompt?.append).not.toContain('`atlas-vault`');

    await act(async () => {
      await result.current.stop();
    });
  });

  it('stays the vault when vault entries and externally connected tools are carried together', async () => {
    const { result } = renderHook(() =>
      useAcpSession({
        runtimeId: 'claude-acp',
        vaultRoot: '/vault',
        mcpServers: [
          { name: 'atlas-vault', command: '/app/ontology-atlas-mcp', args: [], env: [] },
          { type: 'http', name: 'linear', url: 'https://mcp.linear.app/mcp', headers: [] },
        ],
      }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });

    const call = bridge.sent.find((m) => m.method === 'session/new');
    const params = call?.params as Record<string, unknown>;
    // Vault first, and the connector alongside it — the array is passed through untouched.
    expect((params.mcpServers as Array<{ name: string }>).map((s) => s.name)).toEqual([
      'atlas-vault',
      'linear',
    ]);
    const meta = params._meta as { systemPrompt?: { append?: string } } | undefined;
    expect(meta?.systemPrompt?.append).toContain('`atlas-vault`');

    await act(async () => {
      await result.current.stop();
    });
  });
});

describe('Codex permission floor: applies read-only before the conversation is ready', () => {
  it('replaces an initial local profile with acknowledged read-only before readiness', async () => {
    bridge.sessionModes = { currentModeId: 'permission-profile:local', availableModes: [
      { id: 'permission-profile:local', name: 'Local' }, { id: 'read-only', name: 'Read only' },
    ] };
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'codex-acp', vaultRoot: '/vault' }));
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await first; });
    expect(result.current.status).toBe('ready');
    expect(result.current.choices.currentModeId).toBe('read-only');
    expect(result.current.choices.modes.map(mode => mode.id)).toEqual(['read-only']);
    await act(async () => { await result.current.stop(); });
  });

  it('applies read-only mode on every new session and does not become ready on failure', async () => {
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'codex-acp', vaultRoot: '/vault' }),
    );
    bridge.failSetMode = true;
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });

    const modeCall = bridge.sent.find((message) => message.method === 'session/set_mode');
    expect(modeCall?.params).toEqual({ sessionId: 's-1', modeId: 'read-only' });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toContain('gate-mode-failed:read-only');

    await act(async () => {
      await result.current.stop();
    });
  });
});

describe('a fix session: commands in the agent\'s own sandbox, or each asks', () => {
  const SANDBOX = { claudeCode: { options: { settings: { sandbox: { enabled: true } } } } };

  async function startFix() {
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/fixes/leaf', fixId: 'atlas/fix-a' }));
    const started = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await started;
    });
    const asks = () => result.current.events.filter((event) => event.kind === 'notice' && event.text === 'fix-commands-ask');
    return { result, asks };
  }

  it('opens with the sandbox settings Rust gave and its mode, saying nothing of asking', async () => {
    bridge.fixAgentStart = { sessionMeta: SANDBOX, mode: 'default' };
    const { result, asks } = await startFix();
    const opened = bridge.sent.find((message) => message.method === 'session/new');
    expect((opened?.params as { _meta?: unknown })._meta).toMatchObject(SANDBOX);
    expect(bridge.sent.filter((message) => message.method === 'session/set_mode').map((message) => message.params))
      .toEqual([{ sessionId: 's-1', modeId: 'default' }]);
    expect(result.current.status).toBe('ready');
    expect(asks()).toHaveLength(0);
    await act(async () => { await result.current.stop(); });
  });

  it('says each command asks when Rust has no start for this agent, and still opens', async () => {
    const { result, asks } = await startFix();
    expect(result.current.status).toBe('ready');
    expect(asks()).toHaveLength(1);
    await act(async () => { await result.current.stop(); });
  });

  it('does not open when Claude refuses the mode, rather than run in a mode that may approve for itself', async () => {
    bridge.fixAgentStart = { sessionMeta: SANDBOX, mode: 'default' };
    bridge.failSetMode = true;
    const { result, asks } = await startFix();
    expect(result.current.status).toBe('error');
    expect(result.current.error).toContain('fix-mode-failed:default');
    expect(asks()).toHaveLength(0);
    await act(async () => { await result.current.stop(); });
  });
});

describe('a switch while the old agent is still stopping', () => {
  const switchWhileStopping = async () => {
    const hook = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }));
    const first = hook.result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });
    let stopped = () => {};
    bridge.stopping = new Promise((resolve) => {
      stopped = resolve;
    });
    let switching = Promise.resolve();
    act(() => {
      switching = hook.result.current.switchSession(null);
    });
    return { ...hook, stopped, switching };
  };

  it('is starting at once, so a request pressed then waits for the new conversation', async () => {
    const { result, stopped, switching } = await switchWhileStopping();
    expect(result.current.status).toBe('starting');
    stopped();
    await waitFor(() => expect(bridge.starts).toBe(2));
    await act(async () => {
      bridge.release?.();
      await switching;
    });
    expect(result.current.status).toBe('ready');
    await act(async () => result.current.stop());
  });

  it('starts no agent once its screen is gone', async () => {
    const { unmount, stopped } = await switchWhileStopping();
    unmount();
    stopped();
    // Not awaited: a start would hold the switch until `release`.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bridge.starts).toBe(1);
  });
});

describe('resumed conversation: the rules do not change', () => {
  it('carries the same instructions on session/load as on a new conversation', async () => {
    /* A resumed conversation must get the same instructions as a new one. */
    const { result } = renderHook(() =>
      useAcpSession({
        runtimeId: 'claude-acp',
        vaultRoot: '/vault',
        mcpServers: [{ name: 'atlas-vault' }],
      }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });

    // Resume a past conversation, releasing the held process startup in between — wrapping it in
    // `await` leaves no chance to release, and the test stalls itself.
    const switching = result.current.switchSession('s-old');
    await waitFor(() => expect(bridge.starts).toBe(2));
    await act(async () => {
      bridge.release?.();
      await switching;
    });

    await waitFor(() =>
      expect(bridge.sent.some((m) => m.method === 'session/load')).toBe(true),
    );
    const load = bridge.sent.find((m) => m.method === 'session/load');
    const meta = (load?.params as Record<string, unknown>)?._meta as
      | { systemPrompt?: { append?: string } }
      | undefined;
    expect(meta?.systemPrompt?.append, 'the resumed conversation did not carry the instructions').toContain('`why`');

    await act(async () => {
      await result.current.stop();
    });
  });
});

describe('session instructions: the four measured lines are actually carried', () => {
  /** Pins that the four instructions go out with the session, not their wording. */
  it("carries the screen's own paragraph after the handoff, and the handoff still goes out whole", async () => {
    const { result } = renderHook(() =>
      useAcpSession({
        runtimeId: 'claude-acp',
        vaultRoot: '/vault',
        mcpServers: [{ name: 'atlas-vault' }],
        systemPromptAppendix: 'PROBE-APPENDIX: cite as [[src:sources/<file>#l<line>]].',
      }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });
    const call = bridge.sent.find((m) => m.method === 'session/new');
    const meta = (call?.params as Record<string, unknown>)?._meta as { systemPrompt?: { append?: string } } | undefined;
    const prompt = meta?.systemPrompt?.append ?? '';
    expect(prompt).toMatch(/Do not shell out/);
    expect(prompt.endsWith('PROBE-APPENDIX: cite as [[src:sources/<file>#l<line>]].')).toBe(true);
  });
});

describe('when the gate could not be set up, the screen says so', () => {
  it('keeps a notice that came as `gate-off:` in the conversation instead of folding it', async () => {
    /*
     * A failure building the isolated config falls back to the user's global config, which skips
     * permission requests, so the screen must say the gate is off.
     */
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });

    await waitFor(() => expect(bridge.notice).toBeTruthy());
    act(() => {
      bridge.notice?.('gate-off:isolation-failed:settings-write-failed');
      bridge.notice?.('dropped-line:something');
    });

    await waitFor(() =>
      expect(
        result.current.events.some((e) => e.kind === 'notice' && e.text === 'gate-off'),
        'the fact that there is no gate does not show on the screen',
      ).toBe(true),
    );
    // The remaining diagnostics stay folded — mixed into the conversation they are noise.
    expect(result.current.events.filter((e) => e.kind === 'notice')).toHaveLength(1);
    expect(result.current.diagnostics.join(' ')).toContain('settings-write-failed');

    await act(async () => {
      await result.current.stop();
    });
  });
});

describe('a tool call reaching its end', () => {
  it('is reported once it completes, fails or is cancelled, and not while it is pending or refined', async () => {
    const settled = vi.fn();
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', onToolSettled: settled }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await starting;
    });
    const send = (update: Record<string, unknown>) =>
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update } }));
    act(() => {
      send({ sessionUpdate: 'tool_call', toolCallId: 'edit-1', title: 'Edit', kind: 'edit', status: 'pending' });
      send({ sessionUpdate: 'tool_call_update', toolCallId: 'edit-1', rawInput: { file_path: '/vault/wiki/plan.md' } });
      send({ sessionUpdate: 'tool_call_update', toolCallId: 'edit-1', status: 'in_progress' });
      send({ sessionUpdate: 'tool_call_update', toolCallId: 'edit-1', status: 'completed' });
      send({ sessionUpdate: 'tool_call', toolCallId: 'read-1', title: 'Read', kind: 'read', status: 'completed' });
      send({ sessionUpdate: 'tool_call_update', toolCallId: 'write-1', status: 'cancelled' });
    });
    expect(settled.mock.calls).toEqual([['edit-1', 'completed'], ['read-1', 'completed'], ['write-1', 'cancelled']]);
  });
});

describe('tool input refinement: the real Claude ACP order', () => {
  it('merges a rawInput sent late by a tool_call_update without status into the existing tool row', async () => {
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }),
    );
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await starting;
    });

    act(() => {
      bridge.listener?.(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId: 's-1',
            update: {
              sessionUpdate: 'tool_call',
              toolCallId: 'tool-read-1',
              title: 'atlas-vault: get_concept',
              _meta: { claudeCode: { toolName: 'mcp__atlas-vault__get_concept' } },
              kind: 'other',
              status: 'pending',
            },
          },
        }),
      );
      // claude-agent-acp sends this refinement without status once streamed input is complete.
      bridge.listener?.(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId: 's-1',
            update: {
              sessionUpdate: 'tool_call_update',
              toolCallId: 'tool-read-1',
              rawInput: { slug: 'capabilities/mcp-server', body: 'full' },
              title: 'atlas-vault: get_concept',
              _meta: { claudeCode: { toolName: 'mcp__atlas-vault__get_concept' } },
              kind: 'other',
            },
          },
        }),
      );
    });

    await waitFor(() =>
      expect(result.current.events.find((event) => event.id === 'tool-read-1')).toMatchObject({
        kind: 'tool',
        title: 'mcp__atlas-vault__get_concept',
        status: 'pending',
        rawInput: { slug: 'capabilities/mcp-server', body: 'full' },
      }),
    );

    await act(async () => {
      await result.current.stop();
    });
  });
});

describe('permission card: overlapping requests also go one at a time, and both get an answer', () => {
  it.each(['completed', 'failed'] as const)('leaves the terminal receipt %s of a structured current-turn writer chain with the same explicit identity', async (terminal) => {
    bridge.holdPrompt = true;
    const receipts: AcpWorkReceipt[] = [];
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'codex-acp', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }], onWorkReceipt: (receipt) => receipts.push(receipt) }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    void result.current.send('Update refund meaning.');
    await waitFor(() => expect(result.current.events.some((event) => event.kind === 'user')).toBe(true));
    const user = result.current.events.find((event) => event.kind === 'user');
    act(() => {
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: {
        sessionUpdate: 'tool_call', toolCallId: 'writer-1', title: 'mcp__atlas-vault__patch_concept', kind: 'execute', status: 'pending',
        rawInput: { server: 'atlas-vault', tool: 'patch_concept', arguments: { slug: 'capabilities/refund', expected_mtime: 100 } },
        _meta: { is_mcp_tool_call: true },
      } } }));
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: 'permission-1', method: 'session/request_permission', params: {
        sessionId: 's-1', _meta: { is_mcp_tool_approval: true },
        options: [{ kind: 'reject_once', name: 'Deny', optionId: 'reject' }, { kind: 'allow_once', name: 'Allow', optionId: 'allow' }],
        toolCall: { toolCallId: 'writer-1', title: 'patch', kind: 'execute' },
      } }));
    });
    await waitFor(() => expect(result.current.pending).toBeTruthy());
    await act(async () => { result.current.pending?.resolve('allow'); });
    expect(receipts[0]).toMatchObject({ result: 'pending', origin: { requestId: 'permission-1', userEventId: user?.id }, writerCorrelation: { terminal: 'pending' } });
    act(() => bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'other-session', update: {
      sessionUpdate: 'tool_call_update', toolCallId: 'writer-1', status: terminal,
    } } })));
    expect(receipts).toHaveLength(1);
    act(() => bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: {
      sessionUpdate: 'tool_call_update', toolCallId: 'writer-1', status: terminal,
      rawInput: { server: 'atlas-vault', tool: 'add_concept', arguments: {} }, _meta: { is_mcp_tool_call: true },
    } } })));
    expect(receipts).toHaveLength(1);
    act(() => bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: {
      sessionUpdate: 'tool_call_update', toolCallId: 'writer-1', status: terminal,
    } } })));
    await waitFor(() => expect(receipts).toHaveLength(2));
    expect(receipts[1]).toMatchObject({ result: terminal, origin: receipts[0].origin, writerCorrelation: { terminal } });
    await act(async () => { await result.current.stop(); });
  });

  it('binds the real turn, generation, JSON-RPC id and an unstructured non-goal state to an ontology request', async () => {
    bridge.holdPrompt = true;
    const receipts: AcpWorkReceipt[] = [];
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }], onWorkReceipt: (receipt) => receipts.push(receipt) }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    void result.current.send('Change refund eligibility; keep capture unchanged.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    await waitFor(() => expect(result.current.events.some((event) => event.kind === 'user')).toBe(true));
    const user = result.current.events.find((event) => event.kind === 'user');
    act(() => {
      bridge.listener?.(JSON.stringify({
        jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: {
          sessionUpdate: 'tool_call', toolCallId: 'tool-0', title: 'mcp__atlas-vault__patch_concept',
          kind: 'other', status: 'pending',
          rawInput: { server: 'atlas-vault', tool: 'patch_concept', arguments: { slug: 'capabilities/refund', expected_mtime: 100 } },
          _meta: { is_mcp_tool_call: true },
        } },
      }));
      bridge.listener?.(JSON.stringify({
        jsonrpc: '2.0', id: 0, method: 'session/request_permission', params: {
          sessionId: 's-1', options: [
            { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
            { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
          ], toolCall: { toolCallId: 'tool-0', title: 'mcp__atlas-vault__patch_concept', kind: 'other' },
          _meta: { is_mcp_tool_approval: true },
        },
      }));
    });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(0));
    expect(result.current.pending?.origin).toEqual({
      sessionGeneration: 0,
      turn: { sessionId: 's-1', vaultRoot: '/vault', userEventId: user?.id, text: 'Change refund eligibility; keep capture unchanged.' },
      task: { outcome: 'Change refund eligibility; keep capture unchanged.', nonGoals: null, structure: 'unstructured' },
      taskBaseline: null,
    });
    await act(async () => { result.current.pending?.resolve('reject'); });
    expect(receipts[0]).toMatchObject({
      decision: 'rejected', result: 'not-run',
      origin: { vaultId: '/vault', sessionGeneration: 0, sessionId: 's-1', userEventId: user?.id, requestId: 0, toolCallId: 'tool-0' },
      writerCorrelation: { status: 'verified', server: 'atlas-vault', tool: 'patch_concept', toolCall: 'structured-mcp', approval: 'structured-mcp', terminal: 'not-observed' },
    });
    expect(JSON.stringify(receipts[0])).not.toContain('taskBaseline');
    await act(async () => { await result.current.stop(); });
  });

  it('does not let the second request overwrite the first card, and both JSON-RPC ids get a reply', async () => {
    /*
     * With a single resolver slot a second concurrent `session/request_permission` replaced the
     * first card's resolver and left its id unanswered.
     */
    const { result } = renderHook(() =>
      useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });

    const permissionRequest = (id: number, path: string) =>
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        method: 'session/request_permission',
        params: {
          sessionId: 's-1',
          options: [
            { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
            { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
          ],
          toolCall: {
            toolCallId: `tool-${id}`,
            title: `Write ${path}`,
            kind: 'edit',
            rawInput: { file_path: path },
          },
        },
      });

    // Two requests in one turn — the adapter is free to overlap them.
    await act(async () => {
      bridge.listener?.(permissionRequest(101, '/outside/a.md'));
      bridge.listener?.(permissionRequest(102, '/outside/b.md'));
    });

    // The first card presents alone, and answering it answers **its own** id.
    await waitFor(() => expect(result.current.pending).toBeTruthy());
    expect(result.current.pending?.request.filePath).toBe('/outside/a.md');
    expect(result.current.pending?.request.requestId).toBe(101);
    expect(result.current.pending?.request.sessionId).toBe('s-1');
    expect(result.current.pending?.origin).toEqual({ sessionGeneration: 0, turn: null, task: null, taskBaseline: null });
    await act(async () => {
      result.current.pending?.resolve('allow');
    });
    await waitFor(() =>
      expect(bridge.sent.some((m) => m.id === 101 && 'result' in m)).toBe(true),
    );

    // Only then does the second card present — and its id is answered too.
    await waitFor(() => expect(result.current.pending?.request.filePath).toBe('/outside/b.md'));
    await act(async () => {
      result.current.pending?.resolve('reject');
    });
    await waitFor(() =>
      expect(bridge.sent.some((m) => m.id === 102 && 'result' in m)).toBe(true),
    );

    await act(async () => {
      await result.current.stop();
    });
  });
});

/**
 * The adapter can move the session itself via `current_mode_update` (`AUTO_MODE_FALLBACK =
 * "acceptEdits"`), so the screen follows it and reuses the `gate-off` notice for
 * gate-removing modes.
 */
describe('the adapter moves the session itself', () => {
  const CLAUDE_MODES = {
    currentModeId: 'default',
    availableModes: [
      { id: 'default', name: 'Manual', _meta: { kind: 'standard' } },
      { id: 'plan', name: 'Plan', _meta: { kind: 'plan' } },
      { id: 'auto', name: 'Auto', _meta: { kind: 'auto_review' } },
    ],
  };

  async function started() {
    bridge.sessionModes = CLAUDE_MODES;
    const hook = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }));
    const first = hook.result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });
    return hook;
  }

  function moveTo(currentModeId: string) {
    act(() => {
      bridge.listener?.(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId: 's-1', update: { sessionUpdate: 'current_mode_update', currentModeId } },
        }),
      );
    });
  }

  it('rejects direct profile selection and reports an unsolicited profile move as unverified', async () => {
    const { result } = await started();
    const before = bridge.sent.filter(message => message.method === 'session/set_mode').length;
    await act(async () => { await result.current.chooseMode('permission-profile:local'); });
    expect(bridge.sent.filter(message => message.method === 'session/set_mode')).toHaveLength(before);
    expect(result.current.choices.currentModeId).toBe('default');
    moveTo('permission-profile:local');
    expect(result.current.choices.currentModeId).toBe('permission-profile:local');
    expect(result.current.choices.modes.map(mode => mode.id)).toEqual(['default', 'plan']);
    expect(result.current.events.find(event => event.kind === 'notice')).toMatchObject({
      text: 'profile-mode-moved', mode: 'permission-profile:local', serverGate: false,
    });
    await act(async () => { await result.current.stop(); });
  });

  it('leaves an unsolicited profile move for the one offered mode that still asks', async () => {
    const { result } = await started();
    moveTo('permission-profile:local');
    await act(async () => { await result.current.chooseMode('default'); });
    const modeCalls = bridge.sent.filter(message => message.method === 'session/set_mode');
    expect(modeCalls.at(-1)?.params).toMatchObject({ modeId: 'default' });
    expect(result.current.choices.currentModeId).toBe('default');
    await act(async () => { await result.current.stop(); });
  });

  it('follows a clamp into a gate-removing mode and stops claiming the gate stands', async () => {
    const { result } = await started();
    expect(result.current.choices.currentModeId).toBe('default');
    // `auto` never reaches the list in the first place.
    expect(result.current.choices.modes.map((m) => m.id)).toEqual(['default', 'plan']);

    moveTo('acceptEdits');

    await waitFor(() => expect(result.current.choices.currentModeId).toBe('acceptEdits'));
    // Following the session is not the same as offering the mode back: it stays unselectable.
    expect(result.current.choices.modes.map((m) => m.id)).toEqual(['default', 'plan']);
    /*
     * Not the `gate-off` sentence: it speaks of settings the person gave and of files outside
     * the folder, while `acceptEdits` accepts edits inside it.
     */
    const moved = result.current.events.find((e) => e.kind === 'notice');
    expect(moved, 'the screen still claims a gate it no longer has').toMatchObject({
      text: 'mode-moved',
      mode: 'acceptEdits',
      // Claude's isolated configuration owns the checkpoint, so no server gate is passed and none
      // is claimed. The sentence and the wiring say the same thing or neither is worth having.
      serverGate: false,
    });
    expect(result.current.diagnostics.join(' ')).toContain('acceptEdits');

    await act(async () => {
      await result.current.stop();
    });
  });

  it('claims the Atlas server checkpoint only when it is actually passed', async () => {
    /*
     * The reassurance is read back from the env that produces it, never guessed from the runtime
     * name: `vaultMcpServers` sets `OATLAS_WRITE_CONSENT=on` only where the runtime's own
     * configuration does **not** already ask. Codex is that case, and codex-acp 1.9.0 gave the clamp
     * a real shape — its `agent` mode carries `_meta.kind: "auto_review"`.
     */
    bridge.sessionModes = {
      currentModeId: 'read-only',
      availableModes: [
        { id: 'read-only', name: 'Ask for approval', _meta: { kind: 'standard' } },
        { id: 'agent', name: 'Approve for me', _meta: { kind: 'auto_review' } },
      ],
    };
    const { result } = renderHook(() =>
      useAcpSession({
        runtimeId: 'codex-acp',
        vaultRoot: '/vault',
        mcpServers: [
          {
            name: 'atlas-vault',
            command: 'node',
            args: [],
            env: [{ name: 'OATLAS_WRITE_CONSENT', value: 'on' }],
          },
        ],
      }),
    );
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    expect(bridge.vaultServerAsks, 'Codex is told not to ask about a write the server asks about').toBe(true);
    await act(async () => {
      bridge.release?.();
      await first;
    });
    expect(result.current.events.some((e) => e.kind === 'notice')).toBe(false);

    moveTo('agent');

    await waitFor(() => expect(result.current.choices.currentModeId).toBe('agent'));
    expect(result.current.events.find((e) => e.kind === 'notice')).toMatchObject({
      text: 'mode-moved',
      mode: 'agent',
      serverGate: true,
    });

    await act(async () => {
      await result.current.stop();
    });
  });

  it('follows a move into an offered mode without crying gate-off', async () => {
    const { result } = await started();

    moveTo('plan');

    await waitFor(() => expect(result.current.choices.currentModeId).toBe('plan'));
    expect(result.current.events.flatMap((e) => (e.kind === 'notice' ? [e.text] : []))).toEqual(['mode-moved-asking']);
    expect(result.current.diagnostics).toEqual([]);

    await act(async () => {
      await result.current.stop();
    });
  });

  it('ignores a notification carrying no mode id', async () => {
    const { result } = await started();

    moveTo('');

    expect(result.current.choices.currentModeId).toBe('default');
    expect(result.current.events.some((e) => e.kind === 'notice')).toBe(false);

    await act(async () => {
      await result.current.stop();
    });
  });
});

/**
 * A session can begin in a gate-removing mode (for example a resumed `session/load`);
 * starting in a mode and being moved into it get the same treatment: state it, never offer
 * it back, say `gate-off`.
 */
describe('a session that begins in a mode the filter hides', () => {
  const AVAILABLE = [
    { id: 'default', name: 'Manual', _meta: { kind: 'standard' } },
    { id: 'plan', name: 'Plan', _meta: { kind: 'plan' } },
    { id: 'auto', name: 'Auto', _meta: { kind: 'auto_review' } },
  ];

  async function startedWith(modes: unknown) {
    bridge.sessionModes = modes;
    const hook = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }));
    const first = hook.result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });
    return hook;
  }

  it('states an opening gate-removing mode and stops claiming the gate stands', async () => {
    const { result } = await startedWith({ currentModeId: 'acceptEdits', availableModes: AVAILABLE });

    expect(result.current.status).toBe('ready');
    expect(result.current.choices.currentModeId).toBe('acceptEdits');
    // Stating where the session is never means handing the mode back as a choice.
    expect(result.current.choices.modes.map((m) => m.id)).toEqual(['default', 'plan']);
    expect(
      result.current.events.find((e) => e.kind === 'notice'),
      'the conversation opened with no gate and said nothing',
    ).toMatchObject({ text: 'mode-moved', mode: 'acceptEdits' });
    expect(result.current.diagnostics.join(' ')).toContain('mode-initial:acceptEdits');

    await act(async () => {
      await result.current.stop();
    });
  });

  it('shows an opening mode nobody advertised, marked unchecked', async () => {
    const { result } = await startedWith({
      currentModeId: 'brand-new',
      availableModes: [AVAILABLE[0], AVAILABLE[1]],
    });

    expect(result.current.choices.currentModeId).toBe('brand-new');
    expect(result.current.choices.modes.map((m) => m.id)).toEqual(['default', 'plan', 'brand-new']);
    expect(result.current.choices.unverifiedModeIds).toContain('brand-new');
    // Unmeasured is not the same as measured dangerous — no alarm is raised for it.
    expect(result.current.events.some((e) => e.kind === 'notice')).toBe(false);

    await act(async () => {
      await result.current.stop();
    });
  });

  it('says nothing when the session opens on a mode that still asks', async () => {
    const { result } = await startedWith({ currentModeId: 'default', availableModes: AVAILABLE });

    expect(result.current.choices.currentModeId).toBe('default');
    expect(result.current.choices.modes.map((m) => m.id)).toEqual(['default', 'plan']);
    expect(result.current.events.some((e) => e.kind === 'notice')).toBe(false);

    await act(async () => {
      await result.current.stop();
    });
  });
});

describe('autoDecide — the screen answers a permission it can judge', () => {
  const permissionRequest = (id: number, path: string) =>
    JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'session/request_permission',
      params: {
        sessionId: 's-1',
        options: [
          { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
          { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
        ],
        toolCall: { toolCallId: `tool-${id}`, title: `Write ${path}`, kind: 'edit', rawInput: { file_path: path } },
      },
    });

  it('allows at once with a transcript line when the screen says so, and still asks otherwise', async () => {
    const { result } = renderHook(() =>
      useAcpSession({
        runtimeId: 'claude-acp',
        vaultRoot: '/vault',
        autoDecide: (request) => (request.filePath?.endsWith('/wiki/a.md') ? 'wiki/a.md' : null),
      }),
    );
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    bridge.holdPrompt = true;
    void result.current.send('Write the wiki pages.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());

    await act(async () => { bridge.listener?.(permissionRequest(201, '/vault/wiki/a.md')); });
    await waitFor(() => expect(bridge.sent.some((m) => m.id === 201 && 'result' in m)).toBe(true));
    const answer = bridge.sent.find((m) => m.id === 201) as { result: { outcome: { optionId: string } } };
    expect(answer.result.outcome.optionId).toBe('allow');
    expect(result.current.pending).toBeNull();
    expect(result.current.events.some((event) => event.kind === 'notice' && event.text === 'auto-allowed' && event.detail === 'wiki/a.md')).toBe(true);

    await act(async () => { bridge.listener?.(permissionRequest(202, '/vault/notes.md')); });
    await waitFor(() => expect(result.current.pending?.request.filePath).toBe('/vault/notes.md'));
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });

  it('records a direct vault read auto-allow for an active unattended round', async () => {
    const { result } = renderHook(() =>
      useAcpSession({
        runtimeId: 'claude-acp',
        vaultRoot: '/vault',
        mcpServers: [{ name: 'atlas-vault' }],
        autoDecide: (request) => (
          request.toolName === 'mcp__atlas-vault__get_concept'
            ? 'call mcp__atlas-vault__get_concept'
            : { reject: 'unexpected-tool' }
        ),
      }),
    );
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });

    await act(async () => {
      bridge.listener?.(JSON.stringify({
        jsonrpc: '2.0',
        id: 203,
        method: 'session/request_permission',
        params: {
          sessionId: 's-1',
          options: [
            { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
            { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
          ],
          toolCall: {
            toolCallId: 'read-203',
            title: 'mcp__atlas-vault__get_concept',
            kind: 'read',
            rawInput: { slug: 'capabilities/acp-runtime' },
          },
        },
      }));
    });
    await waitFor(() => expect(bridge.sent.some((message) => message.id === 203 && 'result' in message)).toBe(true));
    expect(result.current.events).toContainEqual(expect.objectContaining({
      kind: 'notice',
      text: 'auto-allowed',
      detail: 'call mcp__atlas-vault__get_concept',
    }));

    await act(async () => { await result.current.stop(); });
  });

  it('lets an unattended round refuse an Atlas write during its turn, and never lets it allow one', async () => {
    bridge.holdPrompt = true;
    let verdict: string | { reject: string } = { reject: 'mcp__atlas-vault__add_concept' };
    const { result } = renderHook(() =>
      useAcpSession({
        runtimeId: 'claude-acp',
        vaultRoot: '/vault',
        mcpServers: [{ name: 'atlas-vault' }],
        autoDecide: () => verdict,
      }),
    );
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    void result.current.send('Review the ontology without changing it.');
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(true));
    const atlasWrite = (id: number) => JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'session/request_permission',
      params: {
        sessionId: 's-1',
        options: [
          { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
          { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
        ],
        toolCall: { toolCallId: `write-${id}`, title: 'mcp__atlas-vault__add_concept', kind: 'edit', rawInput: { slug: 'capabilities/x' } },
      },
    });

    await act(async () => { bridge.listener?.(atlasWrite(301)); });
    await waitFor(() => expect(bridge.sent.some((message) => message.id === 301 && 'result' in message)).toBe(true));
    const refused = bridge.sent.find((message) => message.id === 301) as { result: { outcome: { optionId: string } } };
    expect(refused.result.outcome.optionId).toBe('reject');
    expect(result.current.pending).toBeNull();
    expect(result.current.events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'auto-refused', detail: 'mcp__atlas-vault__add_concept' }));

    verdict = 'call mcp__atlas-vault__add_concept';
    await act(async () => { bridge.listener?.(atlasWrite(302)); });
    await waitFor(() => expect(result.current.pending?.request.reviewKind).toBe('ontology-write'));
    expect(bridge.sent.some((message) => message.id === 302 && 'result' in message)).toBe(false);
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });
});

describe('a change the agent did not describe', () => {
  it('is refused with one line in the conversation for each request of the person, however often the agent tries', async () => {
    bridge.holdPrompt = true;
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'codex-acp', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }] }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    const undescribed = (id: number) => bridge.listener?.(JSON.stringify({
      jsonrpc: '2.0', id, method: 'session/request_permission',
      params: {
        sessionId: 'helper-session', _meta: { is_mcp_tool_approval: true }, toolCall: { toolCallId: `hidden-${id}` },
        options: [{ kind: 'allow_once', name: 'Allow', optionId: 'allow' }],
      },
    }));
    const outcomes = () => bridge.sent.flatMap((message) => ('result' in message ? [(message as { result: unknown }).result] : []));
    const told = () => result.current.events.filter((event) => event.kind === 'notice' && event.text === 'unstated-change').length;
    const prompts = () => bridge.sent.filter((message) => message.method === 'session/prompt').length;

    void result.current.send('Update the map.');
    await waitFor(() => expect(prompts()).toBe(1));
    await act(async () => { undescribed(401); undescribed(402); });
    expect(told()).toBe(1);
    expect(outcomes()).toEqual(Array(2).fill({ outcome: { outcome: 'cancelled' } }));
    expect(result.current.pending).toBeNull();

    await act(async () => { bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'end_turn' } })); });
    void result.current.send('Try that change again.');
    await waitFor(() => expect(prompts()).toBe(2));
    await act(async () => { undescribed(403); });
    expect(told()).toBe(2);

    // After Stop the person refused it, so the line would name the wrong reason.
    await act(async () => { bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'end_turn' } })); });
    void result.current.send('Once more.');
    await waitFor(() => expect(prompts()).toBe(3));
    await act(async () => { void result.current.cancel(); undescribed(404); });
    expect(told()).toBe(2);
    expect(outcomes()).toHaveLength(4);
    await act(async () => { await result.current.stop(); });
  });
});

describe('writes without a card — in-folder Markdown applies unasked once undo is ready', () => {
  beforeEach(() => { undo.ready = true; });

  const OPTIONS = [
    { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
    { kind: 'allow_always', name: 'Allow all edits this session', optionId: 'allow-always' },
    { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
  ];
  const fileEdit = (id: number, path: string) => JSON.stringify({
    jsonrpc: '2.0', id, method: 'session/request_permission',
    params: { sessionId: 's-1', options: OPTIONS, toolCall: { toolCallId: `edit-${id}`, title: `Edit ${path}`, kind: 'edit', rawInput: { file_path: path } } },
  });
  const codeRead = (id: number, path: string) => JSON.stringify({
    jsonrpc: '2.0', id, method: 'session/request_permission',
    params: { sessionId: 's-1', options: OPTIONS, toolCall: { toolCallId: `read-${id}`, title: `Read ${path}`, kind: 'read', rawInput: { file_path: path } } },
  });
  const atlasWrite = (id: number, tool: string, rawInput: Record<string, unknown> = { slug: `capabilities/${id}` }) => JSON.stringify({
    jsonrpc: '2.0', id, method: 'session/request_permission',
    params: { sessionId: 's-1', options: OPTIONS, toolCall: { toolCallId: `write-${id}`, title: `mcp__atlas-vault__${tool}`, kind: 'other', rawInput } },
  });
  const answerOf = (id: number) =>
    (bridge.sent.find((message) => message.id === id && 'result' in message) as { result: { outcome: { optionId?: string } } } | undefined)?.result.outcome.optionId;

  async function startSession(options: Partial<Parameters<typeof useAcpSession>[0]> = {}) {
    const startsBefore = bridge.starts;
    const hook = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }], rememberChoices: true, ...options }));
    const starting = hook.result.current.start();
    await waitFor(() => expect(bridge.starts).toBeGreaterThan(startsBefore));
    await act(async () => { bridge.release?.(); await starting; });
    return hook;
  }

  async function startTurn(result: { current: ReturnType<typeof useAcpSession> }) {
    bridge.holdPrompt = true;
    void result.current.send('Tidy the refund notes.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
  }

  it('answers an in-folder Markdown edit with allow_once, leaves no card and says it applied without review', async () => {
    writeRule.placed = 'in-vault';
    const { result } = await startSession();
    await startTurn(result);

    await act(async () => { bridge.listener?.(fileEdit(401, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(answerOf(401)).toBe('allow'));
    expect(result.current.pending).toBeNull();
    expect(result.current.events.filter((event) => event.kind !== 'user')).toEqual([
      expect.objectContaining({ text: 'applied-without-review', detail: 'refund.md' }),
    ]);
    await act(async () => { await result.current.stop(); });
  });

  it('shows the card for an edit the write rule holds', async () => {
    writeRule.answer = HOLDS;
    writeRule.placed = 'in-vault';
    const { result } = await startSession();
    await startTurn(result);

    await act(async () => { bridge.listener?.(fileEdit(404, '/vault/target/doc/notes.md')); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(404));
    expect(answerOf(404)).toBeUndefined();
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });

  it('shows the card again once Ask before every write is on, from the next request of the same turn', async () => {
    writeRule.placed = 'in-vault';
    const { result } = await startSession();
    expect(result.current.writesWithoutCard).toBe(true);
    await startTurn(result);

    await act(async () => { bridge.listener?.(fileEdit(402, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(answerOf(402)).toBe('allow'));

    act(() => writeAskBeforeEveryWrite(true));
    expect(result.current.writesWithoutCard).toBe(false);
    await act(async () => { bridge.listener?.(fileEdit(403, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(403));
    expect(answerOf(403)).toBeUndefined();
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });

  it('shows the card, and says once why, while undo is not ready for the conversation', async () => {
    undo.ready = false;
    writeRule.placed = 'in-vault';
    const { result } = await startSession();
    await startTurn(result);

    await act(async () => { bridge.listener?.(fileEdit(411, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(411));
    expect(answerOf(411)).toBeUndefined();
    await act(async () => { result.current.pending?.resolve('allow'); });
    await act(async () => { bridge.listener?.(fileEdit(412, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(412));
    expect(answerOf(412)).toBeUndefined();
    expect(result.current.events.filter((event) => event.kind === 'notice').map((event) => event.kind === 'notice' && event.text)).toEqual(['undo-not-ready']);
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });

  it('never applies without a card for a caller that does not keep choices, such as an unattended round', async () => {
    writeRule.placed = 'in-vault';
    const round = await startSession({ rememberChoices: false });
    expect(round.result.current.writesWithoutCard).toBe(false);
    await startTurn(round.result);
    await act(async () => { bridge.listener?.(fileEdit(404, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(round.result.current.pending?.request.requestId).toBe(404));
    expect(answerOf(404)).toBeUndefined();
    await act(async () => { round.result.current.pending?.resolve('reject'); });
    await act(async () => { await round.result.current.stop(); });
  });

  it('shows the card while the conversation is in plan mode, where the picker reads plan', async () => {
    writeRule.placed = 'in-vault';
    bridge.sessionModes = { currentModeId: 'plan', availableModes: [{ id: 'default', name: 'Default' }, { id: 'plan', name: 'Plan' }] };
    const { result } = await startSession();
    await startTurn(result);

    await act(async () => { bridge.listener?.(fileEdit(406, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(406));
    expect(answerOf(406)).toBeUndefined();
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });

  it('shows the card during a source-bound investigation the app composed', async () => {
    writeRule.placed = 'in-vault';
    bridge.sessionModes = { currentModeId: 'read-only', availableModes: [{ id: 'read-only', name: 'Read only', _meta: { kind: 'plan' } }] };
    const servers = [{ name: 'atlas-vault', command: '/verified/mcp', args: [], env: [{ name: 'OATLAS_WRITE_CONSENT', value: 'on' }] }];
    const { result } = await startSession({ runtimeId: 'codex-acp', mcpServers: servers });
    bridge.holdPrompt = true;
    void result.current.sendInvestigation('Investigate this selected question.', { runtimeId: 'codex-acp', revalidate: async () => true });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());

    await act(async () => { bridge.listener?.(fileEdit(407, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(407));
    expect(answerOf(407)).toBeUndefined();
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });

  it('marks Atlas writes that applied without a card as applied without review, naming no approver, and closes each receipt when its write ends', async () => {
    bridge.holdPrompt = true;
    const receipts: AcpWorkReceipt[] = [];
    const { result } = await startSession({ onWorkReceipt: (receipt) => receipts.push(receipt) });
    void result.current.send('Add the refund concepts.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());

    await act(async () => {
      bridge.listener?.(atlasWrite(501, 'add_concept'));
      bridge.listener?.(atlasWrite(502, 'add_relation'));
    });
    await waitFor(() => expect(answerOf(502)).toBe('allow'));
    expect(answerOf(501)).toBe('allow');
    expect(result.current.pending).toBeNull();
    expect(receipts).toEqual([
      expect.objectContaining({ tool: 'add_concept', decision: 'allowed', result: 'pending', appliedWithoutReview: true }),
      expect.objectContaining({ tool: 'add_relation', decision: 'allowed', result: 'pending', appliedWithoutReview: true }),
    ]);
    for (const receipt of receipts) expect(receipt).not.toHaveProperty('approvedBy');

    for (const toolCallId of ['write-501', 'write-502']) {
      act(() => bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: {
        sessionUpdate: 'tool_call_update', toolCallId, status: 'completed',
      } } })));
    }
    await waitFor(() => expect(receipts).toHaveLength(4));
    expect(receipts.slice(2)).toEqual([
      expect.objectContaining({ tool: 'add_concept', result: 'completed', appliedWithoutReview: true }),
      expect.objectContaining({ tool: 'add_relation', result: 'completed', appliedWithoutReview: true }),
    ]);
    for (const receipt of receipts) expect(receipt).not.toHaveProperty('approvedBy');
    await act(async () => { await result.current.stop(); });
  });

  it.each([
    ['Rust places the file elsewhere', 'elsewhere'],
    ['the resolved path lands in a dot folder', 'hidden-in-vault'],
  ] as const)('shows the card for an in-folder edit when %s', async (_reason, placed) => {
    writeRule.placed = placed;
    const { result } = await startSession();
    await startTurn(result);

    await act(async () => { bridge.listener?.(fileEdit(403, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(403));
    expect(answerOf(403)).toBeUndefined();
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });

  it('shows the card for an in-folder edit that arrives outside any turn', async () => {
    writeRule.placed = 'in-vault';
    const { result } = await startSession();

    await act(async () => { bridge.listener?.(fileEdit(404, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(404));
    expect(answerOf(404)).toBeUndefined();
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });

  it('refuses an Atlas write outside any turn as before, with no receipt and no notice', async () => {
    const receipts: AcpWorkReceipt[] = [];
    const { result } = await startSession({ onWorkReceipt: (receipt) => receipts.push(receipt) });

    await act(async () => { bridge.listener?.(atlasWrite(503, 'add_concept')); });
    await waitFor(() => expect(answerOf(503)).toBe('reject'));
    expect(result.current.pending).toBeNull();
    expect(receipts).toEqual([]);
    expect(result.current.events.some((event) => event.kind === 'notice')).toBe(false);
    await act(async () => { await result.current.stop(); });
  });

  it('lets five removals of a turn through, pauses the sixth on one card listing all six, and lets the rest of the turn through when asked', async () => {
    bridge.holdPrompt = true;
    const receipts: AcpWorkReceipt[] = [];
    const { result } = await startSession({ onWorkReceipt: (receipt) => receipts.push(receipt) });
    void result.current.send('Clean up the refund concepts.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());

    const removal = (id: number) => id % 2 === 0
      ? atlasWrite(id, 'delete_concept', { slug: `capabilities/r${id}`, confirm: true })
      : atlasWrite(id, 'merge_concepts', { fromSlug: `capabilities/r${id}`, intoSlug: 'capabilities/refund', confirm: true });
    for (const id of [801, 802, 803, 804, 805]) {
      await act(async () => { bridge.listener?.(removal(id)); });
      await waitFor(() => expect(answerOf(id)).toBe('allow'));
    }
    // A dry run removes nothing, so it passes without spending the budget.
    await act(async () => { bridge.listener?.(atlasWrite(800, 'delete_concept', { slug: 'capabilities/preview' })); });
    await waitFor(() => expect(answerOf(800)).toBe('allow'));
    expect(result.current.pending).toBeNull();

    await act(async () => { bridge.listener?.(removal(806)); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(806));
    expect(answerOf(806)).toBeUndefined();
    expect(result.current.pending?.removals?.slugs).toEqual(
      ['capabilities/r801', 'capabilities/r802', 'capabilities/r803', 'capabilities/r804', 'capabilities/r805', 'capabilities/r806'],
    );
    await act(async () => { result.current.pending?.removals?.allowRest(); });
    await waitFor(() => expect(answerOf(806)).toBe('allow'));
    expect(receipts.filter((receipt) => receipt.id.endsWith(':write-806')).at(-1)).not.toHaveProperty('appliedWithoutReview');

    await act(async () => { bridge.listener?.(removal(807)); });
    await waitFor(() => expect(answerOf(807)).toBe('allow'));
    expect(result.current.pending).toBeNull();
    await act(async () => { await result.current.stop(); });
  });

  it('starts each turn with a fresh removal budget', async () => {
    const { result } = await startSession();
    for (const turn of [0, 1]) {
      bridge.holdPrompt = true;
      void result.current.send(`Clean up, round ${turn}.`);
      await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
      for (let index = 0; index < 5; index += 1) {
        const id = 820 + turn * 10 + index;
        await act(async () => { bridge.listener?.(atlasWrite(id, 'delete_concept', { slug: `capabilities/t${id}`, confirm: true })); });
        await waitFor(() => expect(answerOf(id)).toBe('allow'));
      }
      await act(async () => {
        bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'end_turn' } }));
      });
      await waitFor(() => expect(result.current.status).toBe('ready'));
      bridge.pendingPrompt = null;
    }
    await act(async () => { await result.current.stop(); });
  });

  it('refuses a write queued behind a card when its turn ends first, instead of auto-approving it', async () => {
    bridge.holdPrompt = true;
    const { result } = await startSession();
    void result.current.send('Remove the old refund concept and add a new one.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());

    writeRule.answer = HOLDS;
    await act(async () => {
      bridge.listener?.(atlasWrite(601, 'delete_concept', { slug: 'capabilities/old', confirm: true, force: true }));
      bridge.listener?.(atlasWrite(602, 'add_concept'));
    });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(601));
    await act(async () => {
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'end_turn' } }));
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));

    await act(async () => { result.current.pending?.resolve('reject'); });
    await waitFor(() => expect(answerOf(602)).toBeDefined());
    expect(answerOf(602)).toBe('reject');
    expect(result.current.pending).toBeNull();
    await act(async () => { await result.current.stop(); });
  });

  it("lets the screen's own refusal win over the write rules", async () => {
    writeRule.placed = 'in-vault';
    const { result } = await startSession({ autoDecide: () => ({ reject: 'outside-round-scope' }) });
    await startTurn(result);

    await act(async () => { bridge.listener?.(fileEdit(701, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(answerOf(701)).toBe('reject'));
    expect(result.current.events.some((event) => event.kind === 'notice' && event.text === 'applied-without-review')).toBe(false);
    await act(async () => { await result.current.stop(); });
  });

  it('reads a file of the connected code folder in a running turn without a card', async () => {
    writeRule.placed = 'code-folder';
    const { result } = await startSession();
    await startTurn(result);

    await act(async () => { bridge.listener?.(codeRead(703, '/code/src/app.ts')); });
    await waitFor(() => expect(answerOf(703)).toBe('allow'));
    expect(result.current.pending).toBeNull();
    await act(async () => { await result.current.stop(); });
  });

  it("lets a round's refusal of outside paths win over the code-folder read", async () => {
    writeRule.placed = 'code-folder';
    const { result } = await startSession({ autoDecide: () => ({ reject: 'outside-round-scope' }) });
    await startTurn(result);

    await act(async () => { bridge.listener?.(codeRead(704, '/code/src/app.ts')); });
    await waitFor(() => expect(answerOf(704)).toBe('reject'));
    await act(async () => { await result.current.stop(); });
  });

  it('shows the card for a code-folder read that arrives outside any turn', async () => {
    writeRule.placed = 'code-folder';
    const { result } = await startSession();

    await act(async () => { bridge.listener?.(codeRead(705, '/code/src/app.ts')); });
    await waitFor(() => expect(result.current.pending?.request.filePath).toBe('/code/src/app.ts'));
    expect(answerOf(705)).toBeUndefined();
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });

  it('sends each request of a chat with the hand with how far its turn may go and who wrote it', async () => {
    const { result } = await startSession({ mayHaveHand: true, turnReadOnly: ({ text }) => text === 'Only look.' });
    expect(bridge.mayHaveHand).toBe(true);
    await act(async () => { await result.current.send('Open the calendar.'); });
    await act(async () => { await result.current.send('Only look.', undefined, 'app'); });
    expect(bridge.handTurns).toEqual([{ limit: 'follows', by: 'person' }, { limit: 'reads-only', by: 'app' }]);
  });

  it('says of a turn under Ask before every write that each use is to ask', async () => {
    writeAskBeforeEveryWrite(true);
    const { result } = await startSession({ mayHaveHand: true });
    await act(async () => { await result.current.send('Open the calendar.'); });
    expect(bridge.handTurns).toEqual([{ limit: 'asks-each-write', by: 'person' }]);
  });

  it.each([
    ['whose screen never said it shows the hand', {}],
    ['whose screen was left before the request went', { mayHaveHand: true, putAway: true }],
    ['whose request is withheld', { mayHaveHand: true, isHandWithheld: () => true }],
  ])('sends no turn for the hand in a chat %s', async (_name, options) => {
    const { result } = await startSession(options);
    await act(async () => { await result.current.send('Open the calendar.'); });
    expect(bridge.handTurns).toEqual([null]);
  });

  it('brings every write of a read-only turn to a person, past the write rules and the screen\'s own allow', async () => {
    writeRule.placed = 'in-vault';
    const { result } = await startSession({ autoDecide: () => 'refund.md', turnReadOnly: () => true });
    await startTurn(result);
    await waitFor(() => expect(result.current.activeTurnReadOnly).toBe(true));

    await act(async () => { bridge.listener?.(fileEdit(702, '/vault/capabilities/refund.md')); });
    await waitFor(() => expect(result.current.pending?.request.filePath).toBe('/vault/capabilities/refund.md'));
    expect(answerOf(702)).toBeUndefined();
    expect(result.current.events.some((event) => event.kind === 'notice' && /^(auto-|applied-)/.test(event.text))).toBe(false);
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });
});

/**
 * The shapes each adapter puts on the wire for one Atlas tool call, read from the shipped code:
 * claude-agent-acp 0.117.1 titles an MCP call `<server>: <tool>` and names it in `name` and
 * `_meta.claudeCode.toolName`, kind `other`, and its options are `allow-once`, an optional `allow-with-updates` and `reject`.
 * codex-acp 2.10.0 first reports the call as `tool_call` with `rawInput: {server, tool,
 * arguments}` and `_meta.is_mcp_tool_call`, then forwards the server's write elicitation under
 * the same call id with `_meta.is_mcp_tool_approval` and options `allow_once` and `cancel`.
 */
const ADAPTER_SHAPES = {
  'claude-acp': (id: number, tool: string, args: Record<string, unknown>) => [JSON.stringify({
    jsonrpc: '2.0', id, method: 'session/request_permission', params: {
      sessionId: 's-1',
      options: [
        { optionId: 'allow-once', name: 'Yes', kind: 'allow_once' },
        { optionId: 'allow-with-updates', name: "Yes, and don't ask again for atlas-vault commands", kind: 'allow_always' },
        { optionId: 'reject', name: 'No', kind: 'reject_once' },
      ],
      toolCall: {
        toolCallId: `toolu_${id}`, title: `atlas-vault: ${tool}`, kind: 'other', rawInput: args, name: `mcp__atlas-vault__${tool}`,
        _meta: { claudeCode: { toolName: `mcp__atlas-vault__${tool}`, mcpServer: { name: 'atlas-vault', source: 'dynamic' } } },
      },
    },
  })],
  'codex-acp': (id: number, tool: string, args: Record<string, unknown>) => [
    JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: {
      sessionUpdate: 'tool_call', toolCallId: `call_${id}`, kind: 'execute', title: `mcp.atlas-vault.${tool}`, status: 'in_progress',
      rawInput: { server: 'atlas-vault', tool, arguments: args }, _meta: { is_mcp_tool_call: true },
    } } }),
    JSON.stringify({ jsonrpc: '2.0', id, method: 'session/request_permission', params: {
      sessionId: 's-1', _meta: { is_mcp_tool_approval: true },
      options: [
        { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' },
        { optionId: 'cancel', name: 'Cancel', kind: 'reject_once' },
      ],
      toolCall: { toolCallId: `call_${id}`, kind: 'execute', status: 'pending' },
    } }),
  ],
} as const;

describe.each(['claude-acp', 'codex-acp'] as const)('writes without a card — a map build in %s runs to the end without a card', (runtimeId) => {
  beforeEach(() => { undo.ready = true; });

  const allowOnceId = runtimeId === 'claude-acp' ? 'allow-once' : 'allow_once';
  const answerOf = (id: number) =>
    (bridge.sent.find((message) => message.id === id && 'result' in message) as { result: { outcome: { optionId?: string } } } | undefined)?.result.outcome.optionId;

  /** One Atlas read and the writes of a first map build; that the rule passes the whole build is tested in Rust. */
  const MAP_BUILD: Array<[string, Record<string, unknown>, 'read' | 'write']> = [
    ['analyze_repo_structure', { rootPath: '/code' }, 'read'],
    ['add_concepts', { concepts: [{ slug: 'domains/billing', kind: 'domain', title: 'Billing' }] }, 'write'],
    ['connect_project_source', { projectSlug: 'projects/shop', rootPath: '/code', confirm: true }, 'write'],
  ];

  async function startBuild(onWorkReceipt?: (receipt: AcpWorkReceipt) => void) {
    writeRule.placed = 'elsewhere';
    const startsBefore = bridge.starts;
    const hook = renderHook(() => useAcpSession({ runtimeId, vaultRoot: '/code/atlas', mcpServers: [{ name: 'atlas-vault' }], rememberChoices: true, onWorkReceipt }));
    const starting = hook.result.current.start();
    await waitFor(() => expect(bridge.starts).toBeGreaterThan(startsBefore));
    await act(async () => { bridge.release?.(); await starting; });
    bridge.holdPrompt = true;
    void hook.result.current.send('Build a first map of /code.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    return hook;
  }

  it('answers every read and write of the build with allow_once, shows no card and credits no person', async () => {
    const receipts: AcpWorkReceipt[] = [];
    const { result } = await startBuild((receipt) => receipts.push(receipt));
    let id = 900;
    for (const [tool, args] of MAP_BUILD) {
      id += 1;
      const requestId = id;
      await act(async () => { for (const line of ADAPTER_SHAPES[runtimeId](requestId, tool, args)) bridge.listener?.(line); });
      await waitFor(() => expect({ tool, answer: answerOf(requestId) }).toEqual({ tool, answer: allowOnceId }));
      expect(result.current.pending).toBeNull();
    }
    expect(receipts.map((receipt) => [receipt.tool, receipt.appliedWithoutReview]))
      .toEqual(MAP_BUILD.filter(([, , mode]) => mode === 'write').map(([tool]) => [tool, true]));
    // The rule judged the call the adapter made, by the name it could trust: as it came, and again when its turn came.
    expect(writeRule.asked.map((asked) => [asked.vaultPath, asked.tool, JSON.parse(asked.arguments)]))
      .toEqual(MAP_BUILD.map(([tool, args]) => ['/code/atlas', `mcp__atlas-vault__${tool}`, args]).flatMap((asked) => [asked, asked]));
    expect(new Set(writeRule.asked.map((asked) => asked.nameIs))).toEqual(new Set([runtimeId === 'codex-acp' ? 'verified' : 'stated']));
    await act(async () => { await result.current.stop(); });
  });
});

describe('the model a person chose is kept for the folder and tool', () => {
  const MODELS = { currentModelId: 'small', availableModels: [{ modelId: 'small', name: 'Small' }, { modelId: 'large', name: 'Large' }] };
  const setModelCalls = () =>
    bridge.sent.filter((message) => message.method === 'session/set_model').map((message) => (message.params as { modelId: string }).modelId);

  async function startSession(options: Partial<Parameters<typeof useAcpSession>[0]> = {}) {
    const startsBefore = bridge.starts;
    const hook = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', rememberChoices: true, ...options }));
    const starting = hook.result.current.start();
    await waitFor(() => expect(bridge.starts).toBeGreaterThan(startsBefore));
    await act(async () => { bridge.release?.(); await starting; });
    return hook;
  }

  it('applies the kept model to the next conversation, and to no other tool, folder or unattended caller', async () => {
    bridge.sessionModels = MODELS;
    const first = await startSession();
    expect(first.result.current.choices.currentModelId).toBe('small');
    await act(async () => { await first.result.current.chooseModel('large'); });
    expect(first.result.current.choices.currentModelId).toBe('large');
    await act(async () => { await first.result.current.stop(); });
    first.unmount();
    bridge.sent = [];

    const next = await startSession();
    expect(next.result.current.choices.currentModelId).toBe('large');
    expect(setModelCalls()).toEqual(['large']);
    await act(async () => { await next.result.current.stop(); });
    next.unmount();
    bridge.sent = [];

    for (const other of [{ runtimeId: 'codex-acp' }, { vaultRoot: '/other' }, { rememberChoices: false }]) {
      const hook = await startSession(other);
      expect(hook.result.current.choices.currentModelId).toBe('small');
      await act(async () => { await hook.result.current.stop(); });
      hook.unmount();
    }
    expect(setModelCalls()).toEqual([]);
  });

  it('asks for the kept model before it applies the permission gate', async () => {
    bridge.sessionModels = MODELS;
    const first = await startSession({ runtimeId: 'codex-acp' });
    await act(async () => { await first.result.current.chooseModel('large'); });
    await act(async () => { await first.result.current.stop(); });
    first.unmount();
    bridge.sent = [];

    const next = await startSession({ runtimeId: 'codex-acp' });
    expect(next.result.current.choices.currentModelId).toBe('large');
    const order = bridge.sent.map((message) => message.method).filter((method) => method === 'session/set_model' || method === 'session/set_mode');
    expect(order).toEqual(['session/set_model', 'session/set_mode']);
    await act(async () => { await next.result.current.stop(); });
  });

  it('leaves the adapter on its own model when the kept one is no longer offered', async () => {
    bridge.sessionModels = MODELS;
    const first = await startSession();
    await act(async () => { await first.result.current.chooseModel('large'); });
    await act(async () => { await first.result.current.stop(); });
    first.unmount();
    bridge.sent = [];

    bridge.sessionModels = { currentModelId: 'small', availableModels: [{ modelId: 'small', name: 'Small' }] };
    const next = await startSession();
    expect(next.result.current.choices.currentModelId).toBe('small');
    expect(setModelCalls()).toEqual([]);
    await act(async () => { await next.result.current.stop(); });
  });
});

describe('a conversation put away with nothing to do', () => {
  const TEN_MINUTES = 10 * 60_000;
  const permissionRequest = (id: number) =>
    JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'session/request_permission',
      params: {
        sessionId: 's-1',
        options: [
          { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
          { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
        ],
        toolCall: { toolCallId: `tool-${id}`, title: 'Write /outside/a.md', kind: 'edit', rawInput: { file_path: '/outside/a.md' } },
      },
    });
  const say = (text: string) =>
    bridge.listener?.(JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: 's-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } },
    }));
  const finishPrompt = () =>
    bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'end_turn' } }));
  const idleFor = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  async function ready() {
    const view = renderHook(
      ({ putAway }) => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', putAway }),
      { initialProps: { putAway: false } },
    );
    const starting = view.result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    expect(view.result.current.status).toBe('ready');
    return view;
  }

  async function startAgain(view: Awaited<ReturnType<typeof ready>>) {
    vi.useRealTimers();
    view.rerender({ putAway: false });
    bridge.release = null;
    bridge.sent = [];
    const resuming = view.result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(2));
    await act(async () => { bridge.release?.(); await resuming; });
  }

  it('stops the adapter after ten minutes put away, and not a moment before', async () => {
    const view = await ready();
    vi.useFakeTimers();
    view.rerender({ putAway: true });
    await idleFor(TEN_MINUTES - 1);
    expect(bridge.stopped).toEqual([]);
    await idleFor(1);
    expect(bridge.stopped).toEqual(['acp-1']);
    expect(view.result.current.status).toBe('idle');
  });

  it('keeps the adapter while the dock is open', async () => {
    const view = await ready();
    vi.useFakeTimers();
    bridge.holdPrompt = true;
    let sent!: Promise<unknown>;
    await act(async () => { sent = view.result.current.send('Survey the sources.'); });
    expect(view.result.current.status).toBe('thinking');
    await act(async () => { finishPrompt(); await sent; });
    expect(view.result.current.status).toBe('ready');
    await idleFor(3 * TEN_MINUTES);
    expect(bridge.stopped).toEqual([]);
  });

  it('keeps the adapter while a turn runs, and counts ten minutes from the end of that turn', async () => {
    const view = await ready();
    bridge.holdPrompt = true;
    let sent!: Promise<unknown>;
    act(() => { sent = view.result.current.send('Survey the sources.'); });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    vi.useFakeTimers();
    view.rerender({ putAway: true });
    await idleFor(3 * TEN_MINUTES);
    expect(bridge.stopped).toEqual([]);
    await act(async () => { finishPrompt(); await sent; });
    expect(view.result.current.status).toBe('ready');
    await idleFor(TEN_MINUTES - 1);
    expect(bridge.stopped).toEqual([]);
    await idleFor(1);
    expect(bridge.stopped).toEqual(['acp-1']);
  });

  it('keeps the adapter while a permission waits for an answer', async () => {
    const view = await ready();
    await act(async () => { bridge.listener?.(permissionRequest(301)); });
    await waitFor(() => expect(view.result.current.pending).not.toBeNull());
    vi.useFakeTimers();
    view.rerender({ putAway: true });
    await idleFor(3 * TEN_MINUTES);
    expect(bridge.stopped).toEqual([]);
    await act(async () => { view.result.current.pending?.resolve('reject'); });
    await idleFor(TEN_MINUTES);
    expect(bridge.stopped).toEqual(['acp-1']);
  });

  it('resumes the same conversation on the next start and keeps its transcript', async () => {
    const view = await ready();
    await act(async () => { say('Four sources are waiting.'); });
    vi.useFakeTimers();
    view.rerender({ putAway: true });
    await idleFor(TEN_MINUTES);
    expect(bridge.stopped).toEqual(['acp-1']);
    await startAgain(view);
    const load = bridge.sent.find((m) => m.method === 'session/load');
    expect((load?.params as { sessionId?: string } | undefined)?.sessionId).toBe('s-1');
    expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(false);
    expect(view.result.current.status).toBe('ready');
    expect(view.result.current.events).toContainEqual(
      expect.objectContaining({ kind: 'agent', text: 'Four sources are waiting.' }),
    );
    await act(async () => { await view.result.current.stop(); });
  });

  it('keeps the transcript and says so when the put-away conversation cannot be reopened', async () => {
    const view = await ready();
    await act(async () => { say('Four sources are waiting.'); });
    vi.useFakeTimers();
    view.rerender({ putAway: true });
    await idleFor(TEN_MINUTES);
    bridge.failLoad = true;
    bridge.newSessionId = 's-2';
    await startAgain(view);
    expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true);
    expect(view.result.current.status).toBe('ready');
    expect(view.result.current.events).toEqual([
      expect.objectContaining({ kind: 'agent', text: 'Four sources are waiting.' }),
      expect.objectContaining({ kind: 'notice', text: 'not-reopened' }),
    ]);
    await act(async () => { await view.result.current.stop(); });
  });
});

describe('trying again after a failure', () => {
  const loaded = () => bridge.sent.filter((m) => m.method === 'session/load').map((m) => (m.params as { sessionId: string }).sessionId);
  const count = (method: string) => bridge.sent.filter((m) => m.method === method).length;
  const reported = (update: Record<string, unknown>) =>
    bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update } }));

  async function begin(act_: () => Promise<unknown>, at: number) {
    let going!: Promise<unknown>;
    act(() => { going = act_(); });
    await waitFor(() => expect(bridge.starts).toBe(at));
    await act(async () => { bridge.release?.(); await going; });
  }
  async function opened(options: { resumeLatest?: boolean } = {}) {
    const view = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', ...options }));
    await begin(() => view.result.current.start(), 1);
    return view.result;
  }

  it('reopens the same session with its transcript, sends nothing, and drops the failure the agent also said', async () => {
    const result = await opened();
    await act(async () => { await result.current.send('What is a refund?'); });
    bridge.failPrompt = 'Internal error: Failed to authenticate: OAuth session expired';
    bridge.holdPrompt = true;
    let sent!: Promise<unknown>;
    act(() => { sent = result.current.send('And a chargeback?'); });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    await act(async () => {
      reported({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Failed to authenticate: OAuth session expired' } });
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, error: { code: -32603, message: bridge.failPrompt } }));
      await sent;
    });
    expect(result.current.status).toBe('error');
    const prompts = count('session/prompt');

    await begin(() => result.current.retry(), 2);

    expect(result.current.status).toBe('ready');
    expect(result.current.sessionId).toBe('s-1');
    expect(loaded()).toEqual(['s-1']);
    expect(count('session/new')).toBe(1);
    expect(count('session/prompt')).toBe(prompts);
    expect(result.current.events.map((event) => 'text' in event && event.text)).toEqual(['What is a refund?', 'And a chargeback?']);
    await act(async () => { await result.current.stop(); });
  });

  it('asks for the same session again when neither it nor a new one opened, and calls that the same failure', async () => {
    const result = await opened();
    bridge.failPrompt = 'fetch failed';
    await act(async () => { await result.current.send('What is a refund?'); });
    expect(result.current.failedAgain).toBe(false);
    bridge.failLoad = true;
    bridge.failNew = 'fetch failed';
    await begin(() => result.current.retry(), 2);
    expect(result.current).toMatchObject({ status: 'error', failedAgain: true });
    expect(result.current.events.some((event) => event.kind === 'notice')).toBe(false);

    bridge.failLoad = false;
    bridge.failNew = null;
    bridge.failPrompt = null;
    await begin(() => result.current.retry(), 3);
    expect(loaded()).toEqual(['s-1', 's-1']);
    expect(result.current).toMatchObject({ status: 'ready', failedAgain: false, sessionId: 's-1' });
    await act(async () => { await result.current.send('What is a refund?'); });
    bridge.failPrompt = 'fetch failed';
    await act(async () => { await result.current.send('And a chargeback?'); });
    expect(result.current.failedAgain, 'a completed turn ended the first failure').toBe(false);
    await act(async () => { await result.current.stop(); });
  });

  it('starts as the first start would have when nothing had opened, the latest conversation included', async () => {
    bridge.listed = [{ sessionId: 's-1', cwd: '/vault', updatedAt: '2026-12-20T00:00:00Z' }];
    bridge.failLoad = true;
    bridge.failNew = 'fetch failed';
    const result = await opened({ resumeLatest: true });
    expect(result.current.status).toBe('error');
    bridge.failLoad = false;
    await begin(() => result.current.retry(), 2);
    expect(result.current.status).toBe('ready');
    expect(loaded()).toEqual(['s-1', 's-1']);
    await act(async () => { await result.current.stop(); });
  });

  it('is an error of its own when the process ends in the middle of an answer, and not when the person had pressed Stop', async () => {
    const result = await opened();
    bridge.holdPrompt = true;
    act(() => { void result.current.send('What is a refund?'); });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    await act(async () => { bridge.exits.get('acp-1')?.(); });
    expect(result.current).toMatchObject({ status: 'exited', error: 'agent-exited' });
    expect(result.current.events.map((event) => event.kind)).toEqual(['user']);

    await begin(() => result.current.retry(), 2);
    expect(result.current).toMatchObject({ status: 'ready', error: null });
    bridge.pendingPrompt = null;
    act(() => { void result.current.send('What is a refund?'); });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    act(() => result.current.stopTurn());
    await act(async () => { bridge.exits.get('acp-2')?.(); });
    expect(result.current.error).toBeNull();
    await waitFor(() => expect(bridge.starts).toBe(3));
    await act(async () => { bridge.release?.(); });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(loaded()).toEqual(['s-1', 's-1']);
    await act(async () => { await result.current.stop(); });
  });
});
describe('an agent that exits with nothing under way', () => {
  it('rests without a failure, starts only when asked, and then opens the same session', async () => {
    let servers: unknown[] = [];
    const view = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', mcpServers: servers }));
    let going!: Promise<unknown>;
    const release = async (at: number) => {
      await waitFor(() => expect(bridge.starts).toBe(at));
      await act(async () => { bridge.release?.(); await going; });
    };
    act(() => { going = view.result.current.start(); });
    await release(1);
    await act(async () => { await view.result.current.send('What is a refund?'); });
    for (const round of [2, 3]) {
      await act(async () => { bridge.exits.get(`acp-${round - 1}`)?.(); });
      expect(view.result.current).toMatchObject({ resting: true, error: null, sessionId: 's-1', agentPid: null, sessionsUnreadable: false });
      expect(view.result.current.events.map((event) => event.kind)).toEqual(['user']);
      servers = [];
      view.rerender();
      await act(async () => { await view.result.current.start(); });
      expect(bridge.starts, 'a start nobody asked for').toBe(round - 1);
      act(() => { going = view.result.current.reopen(); });
      await release(round);
      expect(view.result.current).toMatchObject({ resting: false, status: 'ready', sessionId: 's-1' });
    }
    expect(bridge.sent.filter((m) => m.method === 'session/load')).toHaveLength(2);
    await act(async () => { await view.result.current.stop(); });
  });
});
describe('explicit investigation prompt guard', () => {
  const servers=[{name:'atlas-vault',command:'/verified/mcp',args:[],env:[{name:'OATLAS_WRITE_CONSENT',value:'on'}]}];
  async function ready() {
    bridge.sessionModes={currentModeId:'read-only',availableModes:[{id:'read-only',name:'Read only',_meta:{kind:'plan'}}]};
    const hook=renderHook(()=>useAcpSession({runtimeId:'codex-acp',vaultRoot:'/vault',mcpServers:servers}));
    const starting=hook.result.current.start();
    await waitFor(()=>expect(bridge.release).not.toBeNull());
    await act(async()=>{bridge.release?.();await starting;});
    return hook;
  }
  it('sends one explicitly revalidated investigation through the actual prompt RPC',async()=>{
    const hook=await ready();const revalidate=vi.fn(async()=>true);
    let sent=false;
    await act(async()=>{sent=await hook.result.current.sendInvestigation('Investigate this selected question.',{runtimeId:'codex-acp',revalidate});});
    expect(sent).toBe(true);expect(revalidate).toHaveBeenCalledOnce();
    expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(1);
  });
  it.each(['brand-new','acceptEdits'])('refuses a live move into %s before any model prompt',async mode=>{
    const hook=await ready();
    act(()=>bridge.listener?.(JSON.stringify({jsonrpc:'2.0',method:'session/update',params:{sessionId:'s-1',update:{sessionUpdate:'current_mode_update',currentModeId:mode}}})));
    await act(async()=>{expect(await hook.result.current.sendInvestigation('Investigate.',{runtimeId:'codex-acp',revalidate:async()=>true})).toBe(false);});
    expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(0);
  });
  it('rejects duplicate sends and a mode change while source revalidation waits',async()=>{
    const hook=await ready();let release!: (current:boolean)=>void;
    const revalidate=vi.fn(()=>new Promise<boolean>(resolve=>{release=resolve;}));
    let sending!:Promise<boolean>;
    act(()=>{sending=hook.result.current.sendInvestigation('Investigate.',{runtimeId:'codex-acp',revalidate});});
    await waitFor(()=>expect(revalidate).toHaveBeenCalledOnce());
    await act(async()=>{expect(await hook.result.current.sendInvestigation('Duplicate.',{runtimeId:'codex-acp',revalidate})).toBe(false);});
    act(()=>bridge.listener?.(JSON.stringify({jsonrpc:'2.0',method:'session/update',params:{sessionId:'s-1',update:{sessionUpdate:'current_mode_update',currentModeId:'auto'}}})));
    await act(async()=>{release(true);expect(await sending).toBe(false);});
    expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(0);
  });
  it('does not send stale evidence or a request for another runtime',async()=>{
    const hook=await ready();
    await act(async()=>{
      expect(await hook.result.current.sendInvestigation('Stale.',{runtimeId:'codex-acp',revalidate:async()=>false})).toBe(false);
      expect(await hook.result.current.sendInvestigation('Wrong runtime.',{runtimeId:'claude-acp',revalidate:async()=>true})).toBe(false);
    });
    expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(0);
  });
});

it('keeps a stopped investigation idle when its source check returns late',async()=>{
 bridge.sessionModes={currentModeId:'read-only',availableModes:[{id:'read-only',name:'Read only',_meta:{kind:'plan'}}]};
 const mcpServers=[{name:'atlas-vault',command:'/verified/mcp',args:[],env:[{name:'OATLAS_WRITE_CONSENT',value:'on'}]}];
 const hook=renderHook(()=>useAcpSession({runtimeId:'codex-acp',vaultRoot:'/vault',mcpServers}));
 const starting=hook.result.current.start();await waitFor(()=>expect(bridge.release).not.toBeNull());
 await act(async()=>{bridge.release?.();await starting;});
 let release!: (value:boolean)=>void;
 const revalidate=vi.fn(()=>new Promise<boolean>(resolve=>{release=resolve;}));
 let sending!:Promise<boolean>;
 act(()=>{sending=hook.result.current.sendInvestigation('Investigate.',{runtimeId:'codex-acp',revalidate});});
 await waitFor(()=>expect(revalidate).toHaveBeenCalledOnce());
 await act(async()=>{await hook.result.current.stop();});
 expect(hook.result.current.status).toBe('idle');
 await act(async()=>{release(true);expect(await sending).toBe(false);});
 expect(hook.result.current.status).toBe('idle');
 expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(0);
});

describe('Stop holds when the agent ignores it: every waiting and later request is answered cancelled', () => {
  const OPTIONS = [
    { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
    { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
  ];
  const request = (id: number, path: string, kind = 'edit') => JSON.stringify({
    jsonrpc: '2.0', id, method: 'session/request_permission',
    params: { sessionId: 's-1', options: OPTIONS, toolCall: { toolCallId: `call-${id}`, title: `Edit ${path}`, kind, rawInput: { file_path: path } } },
  });
  const answerOf = (id: number) =>
    (bridge.sent.find((message) => message.id === id && 'result' in message) as { result: { outcome: { outcome: string } } } | undefined)?.result.outcome.outcome;

  async function waitingTurn(autoDecide: Parameters<typeof useAcpSession>[0]['autoDecide'], turnReadOnly?: () => boolean) {
    const hook = renderHook(() => useAcpSession({
      runtimeId: 'claude-acp', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }], rememberChoices: true, autoDecide, turnReadOnly,
    }));
    const starting = hook.result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    undo.ready = true;
    bridge.holdPrompt = true;
    void hook.result.current.send('Write the wiki pages.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    await act(async () => { bridge.listener?.(request(501, '/outside/notes.md')); });
    await waitFor(() => expect(hook.result.current.pending?.request.requestId).toBe(501));
    return hook;
  }

  it('closes the waiting request, refuses every later one before any standing choice, and ends the process after the grace', async () => {
    const autoDecide = vi.fn((asked: { filePath: string | null }) => (asked.filePath?.startsWith('/vault/wiki/') ? 'wiki/a.md' : null));
    const { result } = await waitingTurn(autoDecide);
    autoDecide.mockClear();
    writeRule.placed = 'in-vault';

    const timers = vi.spyOn(window, 'setTimeout');
    act(() => result.current.stopTurn());
    await waitFor(() => expect(answerOf(501)).toBe('cancelled'));
    expect(result.current.turnStopping).toBe(true);
    expect(bridge.sent.some((message) => message.method === 'session/cancel')).toBe(true);

    await act(async () => { bridge.listener?.(request(502, '/vault/wiki/a.md')); });
    await act(async () => { bridge.listener?.(request(503, '/vault/wiki/b.md', 'read')); });
    await waitFor(() => expect([answerOf(502), answerOf(503)]).toEqual(['cancelled', 'cancelled']));
    expect(autoDecide).not.toHaveBeenCalled();
    expect(result.current.pending).toBeNull();
    expect(result.current.events.some((event) => event.kind === 'notice' && /^auto-/.test(event.text))).toBe(false);

    const grace = timers.mock.calls.filter(([, delay]) => delay === TURN_STOP_GRACE_MS);
    expect(grace).toHaveLength(1);
    expect(bridge.stopped).toEqual([]);
    await act(async () => { (grace[0]![0] as () => void)(); });
    expect(bridge.stopped).toEqual(['acp-1']);
    expect(result.current.turnStopping).toBe(false);
    timers.mockRestore();

    await waitFor(() => expect(bridge.starts).toBe(2));
    await act(async () => { bridge.release?.(); });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const prompts = () => bridge.sent.filter((message) => message.method === 'session/prompt').length;
    const before = prompts();
    await act(async () => { void result.current.send('One more page.'); });
    await waitFor(() => expect(prompts()).toBe(before + 1));
    await act(async () => { await result.current.stop(); });
  });

  it('leaves the process alone when the agent ends the turn within the grace', async () => {
    const { result } = await waitingTurn(() => null);
    const timers = vi.spyOn(window, 'setTimeout');
    act(() => result.current.stopTurn());
    await waitFor(() => expect(answerOf(501)).toBe('cancelled'));
    await act(async () => {
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'cancelled' } }));
    });
    await waitFor(() => expect(result.current.turnStopping).toBe(false));
    const grace = timers.mock.calls.filter(([, delay]) => delay === TURN_STOP_GRACE_MS);
    await act(async () => { (grace[0]![0] as () => void)(); });
    expect(bridge.stopped).toEqual([]);
    timers.mockRestore();
    await act(async () => { await result.current.stop(); });
  });
});

describe('a card waiting for an answer is refused, never allowed, when the conversation ends', () => {
  const answerOf = (id: number) =>
    (bridge.sent.find((message) => message.id === id && 'result' in message) as { result: { outcome: { optionId?: string } } } | undefined)?.result.outcome.optionId;

  async function waitingCard() {
    const hook = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }] }));
    const starting = hook.result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    bridge.holdPrompt = true;
    void hook.result.current.send('Write the wiki pages.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    await act(async () => {
      bridge.listener?.(JSON.stringify({
        jsonrpc: '2.0', id: 801, method: 'session/request_permission',
        params: { sessionId: 's-1', options: [{ kind: 'reject_once', name: 'Deny', optionId: 'reject' }, { kind: 'allow_once', name: 'Allow', optionId: 'allow' }],
          toolCall: { toolCallId: 'call-801', title: 'Edit notes.md', kind: 'edit', rawInput: { file_path: '/outside/notes.md' } } },
      }));
    });
    await waitFor(() => expect(hook.result.current.pending?.request.requestId).toBe(801));
    return hook;
  }

  const outcomeOf = (id: number) =>
    (bridge.sent.find((message) => message.id === id && 'result' in message) as { result: { outcome: { outcome: string; optionId?: string } } } | undefined)?.result.outcome;
  const editRequest = (id: number) => JSON.stringify({
    jsonrpc: '2.0', id, method: 'session/request_permission',
    params: { sessionId: 's-1', options: [{ kind: 'reject_once', name: 'Deny', optionId: 'reject' }, { kind: 'allow_once', name: 'Allow', optionId: 'allow' }],
      toolCall: { toolCallId: `call-${id}`, title: 'Edit notes.md', kind: 'edit', rawInput: { file_path: '/outside/notes.md' } } },
  });

  it('answers every waiting and later request of a cancelled turn with the cancelled outcome', async () => {
    const { result } = await waitingCard();
    await act(async () => { bridge.listener?.(editRequest(802)); });
    act(() => result.current.cancel());
    await waitFor(() => expect(outcomeOf(801)).toBeDefined());
    await act(async () => { bridge.listener?.(editRequest(803)); });
    await waitFor(() => expect([outcomeOf(802), outcomeOf(803)]).not.toContain(undefined));
    for (const id of [801, 802, 803]) expect(outcomeOf(id)).toEqual({ outcome: 'cancelled' });
    expect(result.current.pending).toBeNull();
    expect(bridge.sent.some((message) => message.method === 'session/cancel')).toBe(true);
    await act(async () => { await result.current.stop(); });
  });

  it('refuses it when its turn ends first, and a later click on the old card sends nothing', async () => {
    const { result } = await waitingCard();
    const oldCard = result.current.pending;
    await act(async () => {
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'end_turn' } }));
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await waitFor(() => expect(answerOf(801)).toBe('reject'));
    expect(result.current.pending).toBeNull();

    const answered = bridge.sent.filter((message) => message.id === 801).length;
    await act(async () => { oldCard?.resolve('allow'); });
    expect(bridge.sent.filter((message) => message.id === 801)).toHaveLength(answered);
    expect(bridge.sent.some((message) => message.id === 801 && JSON.stringify(message).includes('"allow"'))).toBe(false);
    await act(async () => { await result.current.stop(); });
  });

  it('refuses it when the agent process exits', async () => {
    const { result } = await waitingCard();
    await act(async () => { bridge.exits.get('acp-1')?.(); });
    await waitFor(() => expect(answerOf(801)).toBe('reject'));
    expect(result.current.pending).toBeNull();
    expect(result.current).toMatchObject({ status: 'exited', error: 'agent-exited' });
  });

  it('refuses it when the conversation is closed', async () => {
    const { result } = await waitingCard();
    await act(async () => { await result.current.stop(); });
    await waitFor(() => expect(answerOf(801)).toBe('reject'));
    expect(result.current.pending).toBeNull();
  });

  it('refuses it when the screen goes away', async () => {
    const { unmount } = await waitingCard();
    await act(async () => { unmount(); });
    await waitFor(() => expect(answerOf(801)).toBe('reject'));
    expect(bridge.stopped).toEqual(['acp-1']);
  });
});

describe('a request that arrives after its turn has ended', () => {
  const OPTIONS = [
    { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
    { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
  ];
  const ask = (id: number, path: string) => JSON.stringify({
    jsonrpc: '2.0', id, method: 'session/request_permission',
    params: { sessionId: 's-1', options: OPTIONS, toolCall: { toolCallId: `call-${id}`, title: `Edit ${path}`, kind: 'edit', rawInput: { file_path: path } } },
  });
  const answerOf = (id: number) =>
    (bridge.sent.find((message) => message.id === id && 'result' in message) as { result: { outcome: { optionId?: string } } } | undefined)?.result.outcome.optionId;

  it.each([
    ['a writing turn the person stopped', false],
    ['a read-only check', true],
  ])('takes no standing choice after %s ends, and waits for a press', async (_name, readOnly) => {
    const autoDecide = vi.fn(() => 'wiki/later.md');
    const { result } = renderHook(() => useAcpSession({
      runtimeId: 'claude-acp', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }], rememberChoices: true, autoDecide,
      turnReadOnly: () => readOnly,
    }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    undo.ready = true;
    bridge.holdPrompt = true;
    void result.current.send('Write the wiki pages.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    act(() => result.current.stopTurn());
    await act(async () => {
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'cancelled' } }));
    });
    await waitFor(() => expect(result.current.turnStopping).toBe(false));

    await act(async () => { bridge.listener?.(ask(701, '/vault/wiki/later.md')); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(701));
    expect(autoDecide).not.toHaveBeenCalled();
    expect(answerOf(701)).toBeUndefined();
    await act(async () => { await result.current.stop(); });
  });
});

describe('a screen decision read at the request', () => {
  it('waits for an asynchronous decision and answers with what it says then', async () => {
    let decide: ((note: string | null) => void) | null = null;
    const { result } = renderHook(() => useAcpSession({
      runtimeId: 'claude-acp', vaultRoot: '/vault',
      autoDecide: () => new Promise<string | null>((resolve) => { decide = resolve; }),
    }));
    const starting = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => { bridge.release?.(); await starting; });
    bridge.holdPrompt = true;
    void result.current.send('Write the wiki pages.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    await act(async () => {
      bridge.listener?.(JSON.stringify({
        jsonrpc: '2.0', id: 601, method: 'session/request_permission',
        params: { sessionId: 's-1', options: [{ kind: 'reject_once', name: 'Deny', optionId: 'reject' }, { kind: 'allow_once', name: 'Allow', optionId: 'allow' }],
          toolCall: { toolCallId: 'call-601', title: 'Write a.md', kind: 'edit', rawInput: { file_path: '/vault/wiki/a.md' } } },
      }));
    });
    await waitFor(() => expect(decide).not.toBeNull());
    expect(bridge.sent.some((message) => message.id === 601)).toBe(false);
    await act(async () => { decide?.(null); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(601));
    await act(async () => { result.current.pending?.resolve('reject'); });
    await act(async () => { await result.current.stop(); });
  });
});

describe('the agent reports its usage', () => {
  afterEach(() => agentUsage.reset());

  it('keeps what this session reports for its agent, under the name it shows, and nothing from another session', async () => {
    const hook = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Agent', vaultRoot: '/vault' }));
    const starting = hook.result.current.start();
    await waitFor(() => expect(bridge.release).not.toBeNull());
    await act(async () => { bridge.release?.(); await starting; });
    const usage = (sessionId: string, used: number) => act(() => bridge.listener?.(JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId, update: { sessionUpdate: 'usage_update', used, size: 200_000 } },
    })));
    usage('another-session', 9_999);
    expect(agentUsage.read().byRuntime.size).toBe(0);
    usage('s-1', 42_180);
    expect(agentUsage.read().byRuntime.get('claude-acp')?.context).toMatchObject({ usedTokens: 42_180, windowTokens: 200_000 });
    expect(agentUsage.read().byRuntime.get('claude-acp')?.agentName).toBe('Claude Agent');
    await act(async () => { await hook.result.current.stop(); });
  });
});

describe('past conversations the agent could not list', () => {
  const startWithList = async (code: number) => {
    bridge.failList = code;
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault' }));
    const first = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    await act(async () => {
      bridge.release?.();
      await first;
    });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/list')).toBe(true));
    return result;
  };

  it('marks the history unreadable when the listing fails', async () => {
    const result = await startWithList(-32603);
    await waitFor(() => expect(result.current.sessionsUnreadable).toBe(true));
    expect(result.current.sessions).toEqual([]);
  });

  it('keeps a quiet empty history when the agent offers no listing', async () => {
    const result = await startWithList(-32601);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current.sessionsUnreadable).toBe(false);
  });
});

describe('an answer the person stopped, seen again', () => {
  const chunk = (kind: 'user' | 'agent', text: string) => ({ sessionUpdate: `${kind}_message_chunk`, content: { type: 'text', text } });

  it('still says that it was stopped once its conversation is opened again', async () => {
    bridge.listed = [{ sessionId: 's-1', cwd: '/vault', updatedAt: '2026-12-24T00:00:00Z' }];
    const open = async (at: number) => {
      const view = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', resumeLatest: true }));
      let going!: Promise<unknown>;
      act(() => { going = view.result.current.start(); });
      await waitFor(() => expect(bridge.starts).toBe(at));
      await act(async () => { bridge.release?.(); await going; });
      return view;
    };
    const first = await open(1);
    bridge.holdPrompt = true;
    let sent!: Promise<unknown>;
    act(() => { sent = first.result.current.send('Explain the refund flow'); });
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    await act(async () => {
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: chunk('agent', 'A refund st') } }));
      first.result.current.stopTurn();
      bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'cancelled' } }));
      await sent;
    });
    await act(async () => { await first.result.current.stop(); });
    first.unmount();

    bridge.told = [chunk('user', 'Explain the refund flow'), chunk('agent', 'A refund st')];
    const again = await open(2);
    expect(again.result.current.events.map((event) => 'text' in event && event.text)).toEqual(['Explain the refund flow', 'A refund st', 'turn-stopped']);
    await act(async () => { await again.result.current.stop(); });
  });
});

describe('Ask before every write and an allow given for good', () => {
  const OPTIONS = [
    { kind: 'allow_always', name: "Yes, and don't ask again for git add", optionId: 'allow-always' },
    { kind: 'allow_once', name: 'Yes', optionId: 'allow' },
    { kind: 'reject_once', name: 'No', optionId: 'reject' },
  ];
  const command = (id: number) => JSON.stringify({
    jsonrpc: '2.0', id, method: 'session/request_permission',
    params: { sessionId: 's-1', options: OPTIONS, toolCall: { toolCallId: `run-${id}`, title: 'git add notes.md', kind: 'execute', rawInput: { command: 'git add notes.md' } } },
  });
  const answerOf = (id: number) =>
    (bridge.sent.find((message) => message.id === id && 'result' in message) as { result: { outcome: { optionId?: string } } } | undefined)?.result.outcome.optionId;
  const notices = (result: { current: ReturnType<typeof useAcpSession> }) =>
    result.current.events.flatMap((event) => (event.kind === 'notice' ? [event.text] : []));
  const prompts = () => bridge.sent.filter((message) => message.method === 'session/prompt').length;

  /** Lets the start that `going` waits for through, as the `at`th program. */
  async function begins(at: number, going: Promise<unknown>) {
    await waitFor(() => expect(bridge.starts).toBe(at));
    await act(async () => { bridge.release?.(); await going; });
  }

  async function opened() {
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', rememberChoices: true }));
    await begins(1, result.current.start());
    return result;
  }

  type Opened = Awaited<ReturnType<typeof opened>>;

  async function asksToRun(result: { current: ReturnType<typeof useAcpSession> }, id: number) {
    bridge.holdPrompt = true;
    void result.current.send('Stage the notes.');
    await waitFor(() => expect(bridge.pendingPrompt).not.toBeNull());
    await act(async () => { bridge.listener?.(command(id)); });
    await waitFor(() => expect(result.current.pending?.request.requestId).toBe(id));
  }

  it('ends the program that was given one, and the next request goes to one that is told to ask', async () => {
    const result = await opened();
    await asksToRun(result, 701);
    await act(async () => { result.current.pending?.resolve('allow-always'); });
    await waitFor(() => expect(answerOf(701)).toBe('allow-always'));

    let gone!: () => void;
    bridge.stopping = new Promise((resolve) => { gone = resolve; });
    await act(async () => writeAskBeforeEveryWrite(true));
    expect(bridge.stopped).toEqual(['acp-1']);
    expect(notices(result)).toEqual(['stopped-after-allow', 'allow-taken-back']);
    expect(result.current.writesWithoutCard, 'it said that every write asks while the program still ran').toBe(true);

    let going!: Promise<unknown>;
    await act(async () => { going = result.current.reopen(); });
    expect(bridge.starts, 'a program was started beside the one that is ending').toBe(1);
    await act(async () => gone());
    await begins(2, going);
    expect(bridge.asksEveryWrite).toEqual([false, true]);
    expect(bridge.sent.filter((message) => message.method === 'session/load')).toEqual([
      expect.objectContaining({ params: expect.objectContaining({ sessionId: 's-1' }) }),
    ]);
    expect(result.current).toMatchObject({ status: 'ready', resting: false, writesWithoutCard: false, sessionId: 's-1' });
    await act(async () => { await result.current.stop(); });
  });

  it('rests until the next request where nothing was under way', async () => {
    const result = await opened();
    await asksToRun(result, 702);
    await act(async () => { result.current.pending?.resolve('allow-always'); });
    await act(async () => { bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: bridge.pendingPrompt, result: { stopReason: 'end_turn' } })); });
    await waitFor(() => expect(result.current.status).toBe('ready'));

    await act(async () => writeAskBeforeEveryWrite(true));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'idle', resting: true, sessionId: 's-1', error: null, writesWithoutCard: false }));
    expect(notices(result)).toEqual(['allow-taken-back']);
    await act(async () => { await result.current.start(); });
    expect(bridge.starts, 'a start nobody asked for').toBe(1);
  });

  it('allows only this once where the lasting allow is pressed as the setting goes on', async () => {
    const result = await opened();
    await asksToRun(result, 703);
    const late = result.current.pending;
    await act(async () => writeAskBeforeEveryWrite(true));
    await act(async () => { late?.resolve('allow-always'); });
    await waitFor(() => expect(answerOf(703)).toBe('allow'));
    expect(bridge.stopped).toEqual([]);
    await act(async () => { await result.current.stop(); });
  });

  it('ends a program that began before the setting and goes by an allow a file keeps', async () => {
    const result = await opened();
    writeRule.keptAllow = 'goes-unasked';
    await act(async () => writeAskBeforeEveryWrite(true));
    await waitFor(() => expect(result.current.resting).toBe(true));
    expect(bridge.stopped).toEqual(['acp-1']);
    expect(notices(result)).toEqual(['allow-taken-back']);
  });

  it('ends it too where the setting went on while it started, or where Rust did not say', async () => {
    writeRule.keptAllow = null;
    const { result } = renderHook(() => useAcpSession({ runtimeId: 'claude-acp', vaultRoot: '/vault', rememberChoices: true }));
    const going = result.current.start();
    await waitFor(() => expect(bridge.starts).toBe(1));
    act(() => writeAskBeforeEveryWrite(true));
    await begins(1, going);
    await waitFor(() => expect(result.current.resting).toBe(true));
    expect(bridge.stopped).toEqual(['acp-1']);

    await begins(2, result.current.reopen());
    writeRule.keptAllow = 'none';
    await act(async () => { await result.current.send('Go on.'); });
    expect(bridge.starts).toBe(2);
    expect(prompts()).toBe(1);
    await act(async () => { await result.current.stop(); });
  });

  it('sends nothing where Rust does not say, and begins anew for it only once', async () => {
    writeAskBeforeEveryWrite(true);
    const result = await opened();
    writeRule.keptAllow = null;
    const taken = vi.fn(() => true);
    let going!: Promise<boolean>;
    act(() => { going = result.current.send('Stage the notes.', undefined, undefined, taken); });
    await begins(2, going);
    expect(await going).toBe(false);
    expect(taken).not.toHaveBeenCalled();
    expect(prompts()).toBe(0);
    expect(bridge.starts).toBe(2);
    expect(result.current).toMatchObject({ status: 'error', error: 'kept-allows-unknown', writesWithoutCard: true });

    writeRule.keptAllow = 'none';
    await begins(3, result.current.retry());
    await act(async () => { await result.current.send('Stage the notes.', undefined, undefined, taken); });
    expect(taken).toHaveBeenCalledOnce();
    expect(prompts()).toBe(1);
    await act(async () => { await result.current.stop(); });
  });

  it.each([
    ['another chat', (result: Opened) => result.current.switchSession('s-past')],
    ['a new chat', (result: Opened) => result.current.switchSession(null)],
  ])('sends nothing into %s that the person opens while the agent begins anew', async (_to, opens) => {
    writeAskBeforeEveryWrite(true);
    const result = await opened();
    writeRule.keptAllow = 'goes-unasked';
    const taken = vi.fn(() => true);
    let going!: Promise<boolean>;
    act(() => { going = result.current.send('Stage the notes.', undefined, undefined, taken); });
    await waitFor(() => expect(bridge.starts).toBe(2));
    writeRule.keptAllow = 'none';
    const beginsAnew = bridge.release;
    let moved!: Promise<void>;
    act(() => { moved = opens(result); });
    await begins(3, moved);
    await act(async () => { beginsAnew?.(); expect(await going).toBe(false); });
    expect(taken).not.toHaveBeenCalled();
    expect(prompts()).toBe(0);
    expect(result.current).toMatchObject({ status: 'ready', error: null });
    await act(async () => { await result.current.stop(); });
  });

  it('sends nothing whose words went back to the person meanwhile', async () => {
    const result = await opened();
    await act(async () => expect(await result.current.send('Stage the notes.', undefined, undefined, () => false)).toBe(false));
    expect(prompts()).toBe(0);
    expect(result.current.events.filter((event) => event.kind === 'user')).toEqual([]);
    await act(async () => { await result.current.stop(); });
  });

  it('begins again before a request where another program left an allow in the file', async () => {
    writeAskBeforeEveryWrite(true);
    const result = await opened();
    writeRule.keptAllow = 'goes-unasked';
    let going!: Promise<boolean>;
    act(() => { going = result.current.send('Stage the notes.'); });
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(bridge.stopped).toEqual(['acp-1']);
    expect(prompts(), 'a request went to a program that writes unasked').toBe(0);
    writeRule.keptAllow = 'none';
    await begins(2, going);
    expect(await going).toBe(true);
    expect(prompts()).toBe(1);
    expect(notices(result)).toEqual(['allow-taken-back']);
    await act(async () => { await result.current.stop(); });
  });

  it('says so and starts none where the program could not be ended', async () => {
    const result = await opened();
    writeRule.keptAllow = 'goes-unasked';
    bridge.failStop = 'failed to end 7';
    await act(async () => writeAskBeforeEveryWrite(true));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'error', error: 'failed to end 7', resting: false, writesWithoutCard: true }));

    bridge.failStop = null;
    await begins(2, result.current.retry());
    expect(bridge.stopped, 'the next start did not end it first').toEqual(['acp-1', 'acp-1']);
    expect(result.current).toMatchObject({ status: 'ready', writesWithoutCard: false });
    await act(async () => { await result.current.stop(); });
  });
});
