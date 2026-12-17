import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';

import type { CompileTurnEnd, CompileTurnRequest } from './compile-turn-protocol';

const runtime = vi.hoisted(() => {
  class FakeChannel {
    onmessage: (event: unknown) => void;
    constructor(onmessage: (event: unknown) => void) {
      this.onmessage = onmessage;
    }
  }
  return {
    run: (async () => null) as (command: string, args: Record<string, unknown>) => Promise<unknown>,
    invoke: vi.fn((command: string, args: Record<string, unknown> = {}) => runtime.run(command, args)),
    isTauri: vi.fn(() => true),
    Channel: FakeChannel,
  };
});
vi.mock('@tauri-apps/api/core', () => ({ invoke: runtime.invoke, isTauri: runtime.isTauri, Channel: runtime.Channel }));

import { runCompileTurn } from './run-compile-turn';

const TURN: CompileTurnRequest = {
  vaultPath: '/vault', baseUrl: 'http://127.0.0.1:11434/v1', model: 'local', brief: 'brief',
  targets: ['sources/a.md'], reviewPages: [], sources: [{ path: 'sources/a.md', format: 'md' }], pages: [],
};
const SENT: AgentTurnEvent = { seq: 1, kind: 'sent', roundsUsed: 1, sentChars: 10, auditCount: 1 };
const DONE: CompileTurnEnd = { kind: 'done', proposals: [] };
const commands = () => runtime.invoke.mock.calls.map(([command]) => command);

/** The app answering one turn: `end` settles it, and `say` speaks on its channel. */
function app() {
  let end!: (value: CompileTurnEnd) => void;
  let refuse!: (error: unknown) => void;
  const ended = new Promise<CompileTurnEnd>((resolve, reject) => { end = resolve; refuse = reject; });
  let say: (event: AgentTurnEvent) => void = () => { throw new Error('no turn is running'); };
  let started!: () => void;
  const running = new Promise<void>((resolve) => { started = resolve; });
  runtime.run = async (command, args) => {
    if (command === 'llm_chat_prepare') return 'ticket-1';
    if (command !== 'compile_turn') return true;
    const channel = args.events as { onmessage: (event: AgentTurnEvent) => void };
    say = (event) => channel.onmessage(event);
    started();
    return ended;
  };
  return { end, refuse, running, say: (event: AgentTurnEvent) => say(event) };
}

beforeEach(() => {
  runtime.invoke.mockClear();
  runtime.isTauri.mockReturnValue(true);
});
afterEach(() => { runtime.run = async () => null; });

describe('runCompileTurn', () => {
  it('sends the request under its ticket, hands on progress and answers with the end', async () => {
    const host = app();
    const onEvent = vi.fn();
    const ran = runCompileTurn({ turn: TURN, signal: new AbortController().signal, onEvent });
    await host.running;
    host.say(SENT);
    host.end(DONE);
    await expect(ran).resolves.toEqual(DONE);
    expect(onEvent).toHaveBeenCalledExactlyOnceWith(SENT);
    expect(runtime.invoke).toHaveBeenCalledWith('compile_turn', { requestId: 'ticket-1', turn: TURN, events: expect.anything() });
    expect(commands()).toEqual(['llm_chat_prepare', 'compile_turn']);
  });

  it('cancels the ticket once on Stop, says nothing more and still waits for the app to end', async () => {
    const host = app();
    const onEvent = vi.fn();
    const stop = new AbortController();
    const ran = runCompileTurn({ turn: TURN, signal: stop.signal, onEvent });
    await host.running;
    stop.abort();
    host.say(SENT);
    expect(runtime.invoke).toHaveBeenLastCalledWith('llm_chat_cancel', { requestId: 'ticket-1' });
    host.end({ kind: 'cancelled' });
    await expect(ran).resolves.toEqual({ kind: 'cancelled' });
    expect(onEvent).not.toHaveBeenCalled();
    expect(commands().filter((command) => command === 'llm_chat_cancel')).toHaveLength(1);
  });

  it('returns a ticket that arrives after Stop and starts nothing', async () => {
    let give!: (ticket: string) => void;
    runtime.run = (command) => command === 'llm_chat_prepare' ? new Promise((resolve) => { give = resolve; }) : Promise.resolve(true);
    const stop = new AbortController();
    const ran = runCompileTurn({ turn: TURN, signal: stop.signal, onEvent: vi.fn() });
    stop.abort();
    give('late');
    await expect(ran).rejects.toMatchObject({ name: 'AbortError' });
    expect(commands()).toEqual(['llm_chat_prepare', 'llm_chat_cancel']);
  });

  it('asks for no ticket when it is already stopped, and answers null in a browser', async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(runCompileTurn({ turn: TURN, signal: stop.signal, onEvent: vi.fn() })).rejects.toMatchObject({ name: 'AbortError' });
    runtime.isTauri.mockReturnValue(false);
    await expect(runCompileTurn({ turn: TURN, signal: new AbortController().signal, onEvent: vi.fn() })).resolves.toBeNull();
    expect(runtime.invoke).not.toHaveBeenCalled();
  });

  it('rejects with the code of a turn the app refused to start', async () => {
    const host = app();
    const ran = runCompileTurn({ turn: TURN, signal: new AbortController().signal, onEvent: vi.fn() });
    host.refuse('request-too-large: 262144');
    await expect(ran).rejects.toBe('request-too-large: 262144');
  });
});
