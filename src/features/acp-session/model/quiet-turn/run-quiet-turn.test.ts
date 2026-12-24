import { beforeEach, describe, expect, it, vi } from 'vitest';


import { AGENT_EXITED } from '../trouble/acp-trouble';
import { quietTurnSaving } from './quiet-session';
import { runQuietTurn, type QuietTurnEnd } from './run-quiet-turn';

const waitFor = (check: () => void) => vi.waitFor(check, { interval: 1 });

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

/** One turn, and what it told. */
function turn(runtimeId = 'claude-acp') {
  const lines: string[] = [];
  const diagnostics: string[] = [];
  const ends: QuietTurnEnd[] = [];
  const controller = new AbortController();
  let isAnswering = false;
  const over = runQuietTurn({ runtimeId, folder: '/shop', prompt: 'Answer these' }, {
    onDownload: () => undefined,
    onAnswering: () => { isAnswering = true; },
    onLine: (line) => lines.push(line),
    onDiagnostic: (line) => diagnostics.push(line),
    onEnd: (end) => ends.push(end),
  }, controller.signal);
  /** The program, once it holds the prompt. */
  const answering = async () => {
    await waitFor(() => expect(isAnswering).toBe(true));
    return programs[programs.length - 1];
  };
  return { lines, diagnostics, ends, over, answering, stop: () => controller.abort() };
}

beforeEach(() => {
  programs.length = 0;
  native.starts = 0;
  native.holdStart = null;
  native.refuse = {};
});

describe('runQuietTurn', () => {
  it('opens one new session with no tools, servers or settings files and nothing saved', async () => {
    const program = await turn().answering();

    expect(methods(program)).toEqual(['initialize', 'session/new', 'session/prompt']);
    expect(program.sent[1].params).toEqual({
      cwd: '/shop',
      mcpServers: [],
      _meta: { claudeCode: { options: {
        tools: [], settingSources: [], strictMcpConfig: true, persistSession: false, verbatimPrompts: true,
      } } },
    });
    expect(program.sent[2].params?.prompt).toEqual([{ type: 'text', text: 'Answer these' }]);
    expect(quietTurnSaving('claude-acp')).toBe('nothing-saved');
  });

  it('hands over whole lines, the last one when the answer ends, then ends the program', async () => {
    const { lines, ends, over, answering } = turn();
    const program = await answering();

    say(program, '{"id":1}\n{"i');
    say(program, 'other conversation\n', 'another');
    expect(lines).toEqual(['{"id":1}']);
    say(program, 'd":2}');
    answerPrompt(program, { result: { stopReason: 'end_turn' } });

    await over;
    expect(ends).toEqual([{ outcome: 'finished' }]);
    expect(lines).toEqual(['{"id":1}', '{"id":2}']);
    expect(program.ended).toBe(true);
  });

  it('refuses a permission request, a read inside the folder too', async () => {
    const program = await turn().answering();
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

  it('says no more once stopped, ends its program, and leaves another turn its own', async () => {
    const first = turn();
    const stopped = await first.answering();
    first.stop();
    say(stopped, 'late\n');
    await first.over;
    expect(first.ends).toEqual([{ outcome: 'stopped' }]);
    expect(first.lines).toEqual([]);
    expect(stopped.ended).toBe(true);

    const second = turn();
    const program = await second.answering();
    expect(program).not.toBe(stopped);
    expect(program.ended).toBe(false);
    say(program, 'new\n');
    expect(second.lines).toEqual(['new']);
  });

  it('ends a program that was still starting when it was stopped, and asks it nothing', async () => {
    let letStart = () => {};
    native.holdStart = new Promise((resolve) => {
      letStart = resolve;
    });
    const { over, stop } = turn();
    await waitFor(() => expect(native.starts).toBe(1));
    stop();
    letStart();
    await over;
    expect(programs[0].ended).toBe(true);
    expect(programs[0].sent).toEqual([]);
  });

  it('keeps the program\'s own words when it refuses, and hands over no half line', async () => {
    const { lines, diagnostics, ends, over, answering } = turn();
    const program = await answering();
    program.onStderr?.('billing note');
    say(program, 'usage limit rea');
    answerPrompt(program, { error: { code: -32603, message: 'usage limit reached' } });
    await over;
    expect(ends).toEqual([{ outcome: 'failed', error: expect.stringContaining('usage limit reached') }]);
    expect(diagnostics.at(-1)).toBe('billing note');
    expect(lines).toEqual([]);
    expect(program.ended).toBe(true);
  });

  it('fails when the answer was cut short or the program exits', async () => {
    const short = turn();
    answerPrompt(await short.answering(), { result: { stopReason: 'max_tokens' } });
    await short.over;
    expect(short.ends).toEqual([{ outcome: 'failed', error: 'answer-cut-short:max_tokens' }]);

    const gone = turn();
    (await gone.answering()).onExit?.(1);
    await gone.over;
    expect(gone.ends).toEqual([{ outcome: 'failed', error: AGENT_EXITED }]);
  });

  it('promises nothing for another program, gates it, and asks it to drop the conversation', async () => {
    const { over, answering } = turn('codex-acp');
    const program = await answering();
    expect(quietTurnSaving('codex-acp')).toBe('not-known');
    answerPrompt(program, { result: { stopReason: 'end_turn' } });
    await over;
    expect(program.ended).toBe(true);
    expect(methods(program)).toEqual(['initialize', 'session/new', 'session/set_mode', 'session/prompt', 'session/delete']);
    expect(program.sent[1].params).toEqual({ cwd: '/shop', mcpServers: [] });
  });

  it('asks nothing of a program that would not take its gate', async () => {
    native.refuse = { 'session/set_mode': 'no such mode' };
    const { ends, over } = turn('codex-acp');
    await over;
    expect(ends[0].outcome).toBe('failed');
    expect(programs[0].ended).toBe(true);
    expect(methods(programs[0])).not.toContain('session/prompt');
  });
});
