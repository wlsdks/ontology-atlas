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
}));
const undo = vi.hoisted(() => ({ ready: true }));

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
    const opened = { sessionId: 'session-1' };
    const result = message.method === 'session/new' ? opened : message.method === 'session/list' ? { sessions: [] } : {};
    queueMicrotask(() => program.hear?.(JSON.stringify({ jsonrpc: '2.0', id: message.id, result })));
  },
}));
vi.mock('@/shared/lib/agent-undo', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/agent-undo')>(),
  isUndoReady: () => undo.ready,
  isTrackedByUndo: async () => true,
}));
vi.mock('use-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));

import { useAcpSession, type UseAcpSessionOptions } from './use-acp-session';

const RECORDINGS = 'src-tauri/crates/turn-engine/tests/goldens/programs/claude-agent-acp-0.119.2';
const ROOT = '/work/lamps';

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
  undo.ready = true;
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
