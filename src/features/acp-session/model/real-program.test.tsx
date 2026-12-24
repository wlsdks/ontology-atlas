import { readFileSync } from 'node:fs';
import path from 'node:path';

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';
import { waitFor } from '@/tests/helpers/wait-for';

/**
 * What a person sees when the pinned Claude adapter does what it did when it was recorded
 * (`turn-engine/tests/goldens/README.md`, "Real programs").
 */

interface Message { id?: unknown; method?: string; params?: Record<string, unknown>; result?: unknown }

const program = vi.hoisted(() => ({
  sent: [] as Message[],
  hear: null as ((line: string) => void) | null,
  exit: null as (() => void) | null,
  prompt: null as unknown,
  /** What `session/new` and `session/load` say the conversation is in; null states no modes. */
  openedIn: null as string | null,
  /** How `session/set_mode` is answered; `another` takes the call and names the mode it stayed in. */
  setMode: 'ok' as 'ok' | 'refused' | 'another' | 'silent',
}));
const undo = vi.hoisted(() => ({ ready: true, store: false, scans: [] as Array<{ scan: string; atWork: boolean }> }));

vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  prepareAcpAdapter: async () => 'ready',
  startAcpSession: async () => 'acp-1',
  acpSessionPid: () => 1,
  acpFixAgentStart: async () => null,
  acpPermissionVerdict: async () => 'allow-inside-vault',
  stopAcpSession: async () => {},
  listenToAcpSession: async (_id: string, handlers: { onMessage: (line: string) => void; onExit: () => void }) => {
    program.hear = handlers.onMessage;
    program.exit = handlers.onExit;
    return () => { program.hear = null; };
  },
  sendAcpLine: async (_id: string, line: string) => {
    const message = JSON.parse(line) as Message;
    program.sent.push(message);
    if (message.id === undefined || message.method === undefined) return;
    if (message.method === 'session/prompt') {
      program.prompt = message.id;
      return;
    }
    if (message.method === 'session/set_mode') {
      if (program.setMode === 'silent') return;
      const isRefused = program.setMode === 'refused';
      const told = program.setMode === 'another' ? 'bypassPermissions' : String(message.params?.modeId);
      queueMicrotask(() => {
        if (!isRefused) program.hear?.(movedTo(told));
        program.hear?.(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...(isRefused ? { error: { code: -32603, message: 'no' } } : { result: null }) }));
      });
      return;
    }
    const isOpening = message.method === 'session/new' || message.method === 'session/load';
    const result = isOpening ? openedAs(program.openedIn) : message.method === 'session/list' ? { sessions: [] } : {};
    queueMicrotask(() => program.hear?.(JSON.stringify({ jsonrpc: '2.0', id: message.id, result })));
  },
}));
vi.mock('@/shared/lib/agent-undo', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/agent-undo')>(),
  isUndoReady: () => undo.ready,
  isAgentUndoAvailable: () => undo.store,
  isTrackedByUndo: async () => true,
}));
vi.mock('@/shared/lib/agent-undo/tauri-agent-undo', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/agent-undo/tauri-agent-undo')>(),
  beginUndoTurnNative: async () => ({ turnId: 'undo-1' }),
  closeUndoGroupNative: async (...args: unknown[]) => { undo.scans.push({ scan: 'group', atWork: (args[4] as { atWork: boolean }).atWork }); },
  endUndoTurnNative: async (...args: unknown[]) => { undo.scans.push({ scan: 'end', atWork: (args[4] as { atWork: boolean }).atWork }); },
}));
vi.mock('use-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));

import { subscribeToUndoChanges } from '@/shared/lib/agent-undo';

import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

import { useAcpSession, type UseAcpSessionOptions } from './use-acp-session';

const RECORDINGS = 'src-tauri/crates/turn-engine/tests/goldens/programs/claude-agent-acp-0.119.2';
const ROOT = '/work/lamps';

const recorded = (recording: string, line: number) =>
  readFileSync(path.join(process.cwd(), RECORDINGS, `${recording}.trace`), 'utf8').split('\n')[line - 1]!.slice(2);

/** The recorded answer to a load, its modes included, with another one as the current. */
function openedAs(modeId: string | null) {
  if (modeId === null) return { sessionId: 'session-1' };
  const { result } = JSON.parse(recorded('loaded-after-the-kill', 8)) as { result: { modes: object } };
  return { ...result, modes: { ...result.modes, currentModeId: modeId } };
}

/** The recorded word of a move: the program tells one only in its options. */
const movedTo = (modeId: string) => recorded('mode-narrowed-in-the-turn', 2).replaceAll('"currentValue":"acceptEdits"', `"currentValue":"${modeId}"`);

/** The lines `from` to `to` of a recording, by its line numbers; those Atlas sent there are left out. */
async function told(recording: string, from: number, to = from) {
  const lines = readFileSync(path.join(process.cwd(), RECORDINGS, `${recording}.trace`), 'utf8').split('\n').slice(from - 1, to);
  await act(async () => {
    for (const line of lines.filter((sent) => sent.startsWith('< '))) {
      const message = JSON.parse(line.slice(2)) as Message;
      const isPromptAnswer = message.method === undefined;
      program.hear?.(JSON.stringify(isPromptAnswer ? { ...message, id: program.prompt } : message));
    }
  });
}

const withdraw = (requestId: unknown) => act(async () => {
  program.hear?.(JSON.stringify({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId } }));
});

const answersTo = (id: unknown) => program.sent.filter((message) => message.id === id && message.method === undefined);

async function opened(options: Partial<UseAcpSessionOptions> = {}) {
  const receipts: AcpWorkReceipt[] = [];
  const view = renderHook(() => useAcpSession({
    runtimeId: 'claude-acp', vaultRoot: ROOT, mcpServers: [{ name: 'atlas-vault' }],
    onWorkReceipt: (receipt) => receipts.push(receipt), ...options,
  }));
  await act(async () => { await view.result.current.start(); });
  const ask = async (text = 'Go.') => {
    act(() => { void view.result.current.send(text); });
    await waitFor(() => expect(program.prompt).not.toBeNull());
  };
  const notices = () => view.result.current.events.flatMap((event) => (event.kind === 'notice' ? [event.text] : []));
  return { chat: view.result, receipts, ask, notices };
}

afterEach(async () => {
  await act(async () => { cleanup(); });
  program.sent = [];
  program.hear = null;
  program.exit = null;
  program.prompt = null;
  program.openedIn = null;
  program.setMode = 'ok';
  undo.ready = true;
  undo.store = false;
  undo.scans = [];
  window.localStorage.clear();
  vi.useRealTimers();
});

describe('the program takes its question back', () => {
  it('closes the card, says so, and turns a late Allow into nothing: no answer, no receipt', async () => {
    const { chat, receipts, ask, notices } = await opened();
    await ask();
    await told('tool-server-calls', 2, 20);
    await waitFor(() => expect(chat.current.pending?.request.toolName).toBe('mcp__atlas-vault__add_concept'));
    const card = chat.current.pending;

    await withdraw(1);
    expect(chat.current.pending).toBeNull();
    expect(notices()).toEqual(['question-withdrawn']);

    await act(async () => { card?.resolve('allow-once'); });
    expect(receipts).toEqual([]);
    expect(answersTo(1)).toEqual([]);
    expect(chat.current.approvedOntologyWrite).toBeNull();
  });

  it('closes a card that came after the turn had its answer', async () => {
    const { chat, ask, notices } = await opened();
    await ask();
    await told('card-with-no-turn-open', 2, 12);
    await told('card-with-no-turn-open', 25, 27);
    expect(chat.current.status).toBe('ready');
    await told('card-with-no-turn-open', 28, 33);
    await waitFor(() => expect(chat.current.pending?.request.filePath).toBe('/work/lamps/after.txt'));
    const card = chat.current.pending;

    await told('card-with-no-turn-open', 35, 37);
    expect(chat.current.pending).toBeNull();
    expect(notices()).toContain('question-withdrawn');
    await act(async () => { card?.resolve('allow-once'); });
    expect(answersTo(1)).toEqual([]);
  });

  it('never shows a card taken back while it waited behind another', async () => {
    const { chat, ask, notices } = await opened();
    await ask();
    await told('two-writes-in-one-message', 2, 11);
    await told('two-writes-in-one-message', 15);
    await waitFor(() => expect(chat.current.pending?.request.filePath).toBe('/work/lamps/one.txt'));

    await withdraw(1);
    expect(chat.current.pending?.request.filePath).toBe('/work/lamps/one.txt');
    await act(async () => { chat.current.pending?.resolve('reject'); });
    await waitFor(() => expect(answersTo(0)).toHaveLength(1));
    expect(chat.current.pending).toBeNull();
    expect(answersTo(1)).toEqual([]);
    expect(notices()).toEqual([]);
  });

  it('sends no Allow that was pressed and not yet sent, and leaves no receipt of it', async () => {
    const { chat, receipts, ask } = await opened({ approvalSettleMs: 600 });
    await ask();
    await told('tool-server-calls', 2, 20);
    await waitFor(() => expect(chat.current.pending).not.toBeNull());
    vi.useFakeTimers();
    act(() => { chat.current.pending?.resolve('allow-once'); });
    await withdraw(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(answersTo(1)).toEqual([]);
    expect(receipts).toEqual([]);
    expect(chat.current.approvedOntologyWrite).toBeNull();
  });
});

describe('a Stop on the heels of an Allow', () => {
  it('says the write may have happened, never that it failed or that nothing was written', async () => {
    const { chat, ask, notices } = await opened();
    await ask();
    await told('cancel-on-the-heels-of-allow', 2, 6);
    await waitFor(() => expect(chat.current.pending).not.toBeNull());
    await act(async () => { chat.current.pending?.resolve('allow-once'); });
    await waitFor(() => expect(answersTo(2)).toHaveLength(1));
    act(() => { chat.current.stopTurn(); });
    await told('cancel-on-the-heels-of-allow', 9, 11);

    expect(chat.current.status).toBe('ready');
    expect(chat.current.events).toContainEqual(expect.objectContaining({ text: 'stopped-after-allow', detail: 'three.txt', may: 'written' }));
    expect(chat.current.events).toContainEqual(expect.objectContaining({ kind: 'tool', status: 'cancelled' }));
    await ask('And now?');
    expect(notices()).toContain('turn-stopped');
    expect(notices()).not.toContain('turn-stopped-before-answer');
  });

  it.each([
    ['before', false],
    ['after', true],
  ])('records a map write as stopped, not failed, when the program reports it %s the turn has its answer', async (_when, isLate) => {
    const { chat, receipts, ask } = await opened();
    await ask();
    await told('tool-server-calls', 2, 20);
    await waitFor(() => expect(chat.current.pending).not.toBeNull());
    await act(async () => { chat.current.pending?.resolve('allow-once'); });
    await waitFor(() => expect(receipts).toHaveLength(1));
    act(() => { chat.current.stopTurn(); });
    expect(chat.current.events).toContainEqual(expect.objectContaining({ text: 'stopped-after-allow', detail: 'add_concept', concept: 'lamp', may: 'written' }));

    const failed = () => act(async () => {
      program.hear?.(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session-1', update: {
        sessionUpdate: 'tool_call_update', toolCallId: 'tool-3', status: 'failed', _meta: { claudeCode: { nonExecutionKind: 'user-rejected' } },
      } } }));
    });
    if (!isLate) await failed();
    await told('cancel-on-the-heels-of-allow', 11);
    if (isLate) await failed();
    expect(receipts.map((receipt) => receipt.result)).toEqual(['pending', 'cancelled']);
    expect(chat.current.events).toContainEqual(expect.objectContaining({ kind: 'tool', id: 'tool-3', status: 'cancelled' }));
  });

  it('closes the record of an allowed write when the program ends without a word of it', async () => {
    const { chat, receipts, ask, notices } = await opened();
    await ask();
    await told('tool-server-calls', 2, 20);
    await waitFor(() => expect(chat.current.pending).not.toBeNull());
    await act(async () => { chat.current.pending?.resolve('allow-once'); });
    await waitFor(() => expect(receipts).toHaveLength(1));
    await act(async () => { program.exit?.(); });
    expect(receipts.map((receipt) => receipt.result)).toEqual(['pending', 'cancelled']);
    expect(notices()).toContain('stopped-after-allow');
  });

  it('still reads the folder for the undo after a call the program says failed, and shows what it found', async () => {
    undo.store = true;
    const moved = vi.fn();
    const stopListening = subscribeToUndoChanges(moved);
    const { chat, ask } = await opened({ undoableTurns: true });
    await ask();
    await told('cancel-on-the-heels-of-allow', 2, 6);
    await waitFor(() => expect(chat.current.pending).not.toBeNull());
    await act(async () => { chat.current.pending?.resolve('allow-once'); });
    await waitFor(() => expect(answersTo(2)).toHaveLength(1));
    undo.scans = [];
    act(() => { chat.current.stopTurn(); });
    await told('cancel-on-the-heels-of-allow', 9, 11);
    await waitFor(() => expect(moved).toHaveBeenCalledWith('session-1'));
    expect(undo.scans[0]).toEqual({ scan: 'group', atWork: true });
    expect(undo.scans.at(-1)?.scan).toBe('end');
    stopListening();
  });

  it('says nothing of a write that had ended, or of a read', async () => {
    const { chat, ask, notices } = await opened();
    await ask();
    await told('tool-server-calls', 2, 20);
    await waitFor(() => expect(chat.current.pending).not.toBeNull());
    await act(async () => { chat.current.pending?.resolve('allow-once'); });
    await told('tool-server-calls', 22, 23);
    act(() => { chat.current.stopTurn(); });
    expect(notices()).toEqual([]);
  });
});

describe('the program asks with no turn open', () => {
  it('shows the card of a file write that a turn would have applied, and refuses a write of the map', async () => {
    const { chat, receipts, ask, notices } = await opened({ rememberChoices: true });
    await ask();
    await told('card-with-no-turn-open', 2, 12);
    await told('card-with-no-turn-open', 25, 27);
    expect(chat.current.status).toBe('ready');

    // The same card, for a Markdown file: in a turn it would apply without one.
    const [card] = readFileSync(path.join(process.cwd(), RECORDINGS, 'card-with-no-turn-open.trace'), 'utf8').split('\n').slice(31, 32);
    await act(async () => { program.hear?.(card.slice(2).replaceAll('after.txt', 'after.md')); });
    await waitFor(() => expect(chat.current.pending?.request.filePath).toBe('/work/lamps/after.md'));
    expect(answersTo(1)).toEqual([]);
    expect(notices()).not.toContain('applied-without-review');
    await act(async () => { chat.current.pending?.resolve('reject'); });
    await waitFor(() => expect(answersTo(1)).toHaveLength(1));

    program.sent = [];
    await told('tool-server-calls', 20);
    await waitFor(() => expect(answersTo(1)).toEqual([expect.objectContaining({ result: { outcome: { outcome: 'selected', optionId: 'reject' } } })]));
    expect(chat.current.pending).toBeNull();
    expect(receipts).toEqual([]);
  });
});

const methods = () => program.sent.flatMap(({ method, params }) => (method === 'session/set_mode' ? [`${method} ${String(params?.modeId)}`] : method ? [method] : []));
const hear = (line: string) => act(async () => { program.hear?.(line); });

describe('a conversation loaded again is in the mode the person last saw before a prompt goes out', () => {
  it('sets a mode that asks when the program brings back one that never does', async () => {
    const { chat, ask } = await opened({ rememberChoices: true });
    program.openedIn = 'bypassPermissions';
    program.sent = [];
    await act(async () => { await chat.current.switchSession('session-1'); });
    expect(chat.current.choices.currentModeId).toBe('default');
    program.prompt = null;
    await ask();
    const said = methods();
    expect(said.indexOf('session/set_mode default')).toBeGreaterThan(said.indexOf('session/load'));
    expect(said.indexOf('session/set_mode default')).toBeLessThan(said.indexOf('session/prompt'));
  });

  it('sets the plan mode the person had chosen, which the program forgot', async () => {
    program.openedIn = 'default';
    const { chat } = await opened({ rememberChoices: true });
    await act(async () => { await chat.current.chooseMode('plan'); });
    program.sent = [];
    await act(async () => { await chat.current.switchSession('session-1'); });
    expect(methods()).toContain('session/set_mode plan');
    expect(chat.current.choices.currentModeId).toBe('plan');
  });

  it.each(['refused', 'another'] as const)('sends no prompt and says why when the answer to that is %s', async (answer) => {
    const { chat } = await opened({ rememberChoices: true });
    program.openedIn = 'bypassPermissions';
    program.setMode = answer;
    await act(async () => { await chat.current.switchSession('session-1'); });
    expect(chat.current.status).toBe('error');
    expect(chat.current.error).toBe('gate-mode-failed:default');
    await act(async () => { await chat.current.send('Go on.'); });
    expect(methods()).not.toContain('session/prompt');
  });

  it('sends no prompt while the answer is still missing', async () => {
    const { chat } = await opened({ rememberChoices: true });
    program.openedIn = 'bypassPermissions';
    program.setMode = 'silent';
    act(() => { void chat.current.switchSession('session-1'); });
    await waitFor(() => expect(methods()).toContain('session/set_mode default'));
    await act(async () => { await chat.current.send('Go on.'); });
    expect(chat.current.status).toBe('starting');
    expect(methods()).not.toContain('session/prompt');
  });
});

describe('Ask before every write holds against the program\'s own mode', () => {
  it('moves the program in the middle of a turn, and holds only once the program answered', async () => {
    program.openedIn = 'default';
    const { chat, ask, notices } = await opened({ rememberChoices: true });
    await ask();
    await hear(movedTo('acceptEdits'));
    expect(chat.current.choices.currentModeId).toBe('acceptEdits');
    expect(notices()).toEqual(['mode-moved']);

    program.setMode = 'silent';
    await act(async () => { writeAskBeforeEveryWrite(true); });
    expect(methods().at(-1)).toBe('session/set_mode default');
    expect(chat.current.writesWithoutCard).toBe(true);

    const call = program.sent.findLast((message) => message.method === 'session/set_mode');
    await hear(movedTo('default'));
    await hear(JSON.stringify({ jsonrpc: '2.0', id: call?.id, result: null }));
    expect(chat.current.writesWithoutCard).toBe(false);
    expect(notices()).toEqual(['mode-moved', 'mode-set-back']);
  });

  it('says so when the program refuses, and sends it nothing more until it asks', async () => {
    program.openedIn = 'default';
    const { chat, ask, notices } = await opened({ rememberChoices: true });
    await ask();
    await hear(movedTo('acceptEdits'));
    program.setMode = 'refused';
    await act(async () => { writeAskBeforeEveryWrite(true); });
    expect(notices()).toEqual(['mode-moved', 'mode-not-set-back']);
    expect(chat.current.writesWithoutCard).toBe(true);

    await told('mode-narrowed-in-the-turn', 62);
    await waitFor(() => expect(chat.current.status).toBe('ready'));
    program.sent = [];
    await act(async () => { await chat.current.send('Go on.'); });
    expect(methods()).not.toContain('session/prompt');
    expect(chat.current.error).toBe('gate-mode-failed:default');
  });

  it('sets the program back when it leaves the asking mode by itself, once and not in a circle', async () => {
    writeAskBeforeEveryWrite(true);
    program.openedIn = 'default';
    const { ask, notices } = await opened({ rememberChoices: true });
    await ask();
    await hear(movedTo('acceptEdits'));
    await waitFor(() => expect(notices()).toEqual(['mode-set-back']));
    await hear(movedTo('acceptEdits'));
    await waitFor(() => expect(notices()).toEqual(['mode-set-back', 'mode-not-set-back']));
    expect(methods().filter((said) => said.startsWith('session/set_mode'))).toHaveLength(1);
  });

  it('starts a new conversation in an asking mode, and offers no mode nobody has checked', async () => {
    writeAskBeforeEveryWrite(true);
    program.openedIn = 'acceptEdits';
    const { chat } = await opened({ rememberChoices: true });
    expect(methods()).toContain('session/set_mode default');
    expect(chat.current.choices.currentModeId).toBe('default');

    await hear(movedTo('turbo'));
    await waitFor(() => expect(chat.current.choices.currentModeId).toBe('default'));
    expect(chat.current.choices.modes.map((mode) => mode.id)).toEqual(['default', 'plan']);
    program.sent = [];
    await act(async () => { await chat.current.chooseMode('turbo'); });
    expect(methods()).toEqual([]);
  });
});
