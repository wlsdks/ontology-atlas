import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { waitFor } from '@/tests/helpers/wait-for';

import { useQuietTurn } from './use-quiet-turn';

/** What leaves for the agent program, what it may do and that it always ends: Rust's side is a stand-in. */

type Message = { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown };
interface Program {
  sent: Message[];
  /** Whether Atlas ended it. */
  ended: boolean;
  onMessage?: (line: string) => void;
  onStderr?: (line: string) => void;
  onExit?: (code: number | null) => void;
}

const native = vi.hoisted(() => ({
  programs: [] as unknown[],
  starts: 0,
  /** Holds each program's start until called. */
  holdStart: null as Promise<void> | null,
  /** The errors the program answers a method with. */
  refuse: {} as Record<string, string>,
}));
const programs = native.programs as Program[];
const programOf = (id: string) => programs[Number(id)];

vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  prepareAcpAdapter: async () => 'ready',
  startAcpSession: async () => {
    native.starts += 1;
    await native.holdStart;
    programs.push({ sent: [], ended: false });
    return String(programs.length - 1);
  },
  sendAcpLine: async (id: string, line: string) => {
    const program = programOf(id);
    const message = JSON.parse(line) as Message;
    program.sent.push(message);
    if (message.id === undefined || !message.method || message.method === 'session/prompt') return;
    const error = native.refuse[message.method];
    program.onMessage?.(JSON.stringify(error
      ? { jsonrpc: '2.0', id: message.id, error: { code: -32000, message: error } }
      : { jsonrpc: '2.0', id: message.id, result: message.method === 'session/new' ? { sessionId: 's' } : {} }));
  },
  listenToAcpSession: async (id: string, handlers: Partial<Program>) => {
    Object.assign(programOf(id), handlers);
    return () => undefined;
  },
  stopAcpSession: async (id: string) => {
    programOf(id).ended = true;
  },
}));

const methods = (program: Program) => program.sent.flatMap((message) => message.method ?? []);
const say = (program: Program, text: string, sessionId = 's') => program.onMessage?.(JSON.stringify({
  jsonrpc: '2.0',
  method: 'session/update',
  params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } },
}));
const answerPrompt = (program: Program, body: Record<string, unknown>) => {
  const prompt = program.sent.find((message) => message.method === 'session/prompt');
  program.onMessage?.(JSON.stringify({ jsonrpc: '2.0', id: prompt?.id, ...body }));
};

function page(runtimeId = 'claude-acp') {
  const lines: string[] = [];
  const hook = renderHook((props: { runtimeId: string; folder: string }) => useQuietTurn(props), {
    initialProps: { runtimeId, folder: '/shop' },
  });
  const ask = () => {
    let took = false;
    act(() => {
      took = hook.result.current.ask('Answer these', (line) => lines.push(line));
    });
    return took;
  };
  /** Asks and waits until the program holds the prompt. */
  const answering = async () => {
    ask();
    await waitFor(() => expect(hook.result.current.status).toBe('answering'));
    return programs[programs.length - 1];
  };
  return { ...hook, lines, ask, answering };
}

beforeEach(() => {
  programs.length = 0;
  native.starts = 0;
  native.holdStart = null;
  native.refuse = {};
});
afterEach(cleanup);

describe('useQuietTurn', () => {
  it('opens one new session with no tools, servers or settings files and nothing saved', async () => {
    const { result, answering } = page();
    const program = await answering();

    expect(methods(program)).toEqual(['initialize', 'session/new', 'session/prompt']);
    expect(program.sent[1].params).toEqual({
      cwd: '/shop',
      mcpServers: [],
      _meta: { claudeCode: { options: {
        tools: [], settingSources: [], strictMcpConfig: true, persistSession: false, verbatimPrompts: true,
      } } },
    });
    expect(program.sent[2].params?.prompt).toEqual([{ type: 'text', text: 'Answer these' }]);
    expect(result.current.saving).toBe('nothing-saved');
  });

  it('hands over whole lines, the last one when the answer ends, then ends the program', async () => {
    const { result, lines, answering } = page();
    const program = await answering();

    act(() => say(program, '{"id":1}\n{"i'));
    act(() => say(program, 'other conversation\n', 'another'));
    expect(lines).toEqual(['{"id":1}']);
    act(() => say(program, 'd":2}'));
    act(() => answerPrompt(program, { result: { stopReason: 'end_turn' } }));

    await waitFor(() => expect(result.current.status).toBe('finished'));
    expect(lines).toEqual(['{"id":1}', '{"id":2}']);
    await waitFor(() => expect(program.ended).toBe(true));
  });

  it('refuses a permission request, a read inside the folder too', async () => {
    const { answering } = page();
    const program = await answering();
    program.onMessage?.(JSON.stringify({
      jsonrpc: '2.0',
      id: 90,
      method: 'session/request_permission',
      params: {
        sessionId: 's',
        toolCall: { toolCallId: 't', title: 'Read', kind: 'read', rawInput: { file_path: '/shop/a.md' } },
        options: [{ optionId: 'yes', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }],
      },
    }));
    await waitFor(() => expect(program.sent.find((message) => message.id === 90)?.result)
      .toEqual({ outcome: { outcome: 'selected', optionId: 'no' } }));
  });

  it('stops at once, says no more, and lets the next turn start in a program of its own', async () => {
    const { result, lines, answering, ask } = page();
    const first = await answering();
    expect(ask()).toBe(false);

    act(() => result.current.stop());
    expect(result.current.status).toBe('stopped');
    act(() => say(first, 'late\n'));
    await waitFor(() => expect(first.ended).toBe(true));

    const next = await answering();
    expect(next).not.toBe(first);
    expect(next.ended).toBe(false);
    act(() => say(next, 'new\n'));
    expect(lines).toEqual(['new']);
  });

  it('ends the program when the page goes', async () => {
    const { answering, unmount } = page();
    const program = await answering();
    unmount();
    await waitFor(() => expect(program.ended).toBe(true));
  });

  it('ends a program that was still starting when the page went, and asks it nothing', async () => {
    let letStart = () => {};
    native.holdStart = new Promise((resolve) => {
      letStart = resolve;
    });
    const { result, ask, unmount } = page();
    ask();
    expect(result.current.status).toBe('starting');
    await waitFor(() => expect(native.starts).toBe(1));
    unmount();
    letStart();
    await waitFor(() => expect(programs[0]?.ended).toBe(true));
    expect(programs[0].sent).toEqual([]);
  });

  it('stops for another folder and starts that one clean', async () => {
    const { result, rerender, answering } = page();
    const program = await answering();
    rerender({ runtimeId: 'claude-acp', folder: '/other' });
    expect(result.current.status).toBe('idle');
    await waitFor(() => expect(program.ended).toBe(true));
  });

  it('keeps the program\'s own words when it refuses, and hands over no half line', async () => {
    const { result, lines, answering } = page();
    const program = await answering();
    act(() => {
      for (let line = 1; line <= 12; line += 1) program.onStderr?.(`[session/create] step ${line}`);
      program.onStderr?.('billing note');
      say(program, 'usage limit rea');
      answerPrompt(program, { error: { code: -32603, message: 'usage limit reached' } });
    });
    await waitFor(() => expect(result.current.status).toBe('failed'));
    expect(result.current.trouble).toMatchObject({ kind: 'limit' });
    expect(result.current.trouble?.diagnostics.at(-1)).toBe('billing note');
    expect(result.current.trouble?.detail).toContain('usage limit reached');
    expect(lines).toEqual([]);
    await waitFor(() => expect(program.ended).toBe(true));
  });

  it('fails when the answer was cut short or the program exits', async () => {
    const { result, answering } = page();
    const first = await answering();
    act(() => answerPrompt(first, { result: { stopReason: 'max_tokens' } }));
    await waitFor(() => expect(result.current.trouble?.detail).toBe('answer-cut-short:max_tokens'));

    const second = await answering();
    act(() => second.onExit?.(1));
    await waitFor(() => expect(result.current.trouble?.kind).toBe('exited'));
  });

  it('promises nothing for another program, gates it, and asks it to drop the conversation', async () => {
    const { result, answering } = page('codex-acp');
    const program = await answering();
    expect(result.current.saving).toBe('not-known');
    act(() => answerPrompt(program, { result: { stopReason: 'end_turn' } }));
    await waitFor(() => expect(program.ended).toBe(true));
    expect(methods(program)).toEqual(['initialize', 'session/new', 'session/set_mode', 'session/prompt', 'session/delete']);
    expect(program.sent[1].params).toEqual({ cwd: '/shop', mcpServers: [] });
  });

  it('asks nothing of a program that would not take its gate', async () => {
    native.refuse = { 'session/set_mode': 'no such mode' };
    const { result, ask } = page('codex-acp');
    ask();
    await waitFor(() => expect(result.current.status).toBe('failed'));
    await waitFor(() => expect(programs[0].ended).toBe(true));
    expect(methods(programs[0])).not.toContain('session/prompt');
  });
});
