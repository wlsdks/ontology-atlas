import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentTurnEvent, AgentTurnRequest } from './agent-turn-protocol';

/** The app's runtime: commands answered by `run`, and each turn's channel kept so a test can speak on it. */
const runtime = vi.hoisted(() => {
  class FakeChannel {
    onmessage: (event: unknown) => void;
    constructor(onmessage: (event: unknown) => void) {
      this.onmessage = onmessage;
      runtime.channels.push(this);
    }
  }
  return {
    channels: [] as { onmessage: (event: unknown) => void }[],
    run: (async () => null) as (command: string, args: Record<string, unknown>) => Promise<unknown>,
    invoke: vi.fn((command: string, args: Record<string, unknown> = {}) => runtime.run(command, args)),
    isTauri: vi.fn(() => true),
    Channel: FakeChannel,
  };
});
vi.mock('@tauri-apps/api/core', () => ({ invoke: runtime.invoke, isTauri: runtime.isTauri, Channel: runtime.Channel }));

import { runAgentTurn } from './tauri-agent-turn';

const TURN: AgentTurnRequest = {
  conversationId: 'c1', vaultPath: '/vault', provider: 'anthropic', baseUrl: null, model: null,
  system: 'system', question: 'question', screenContextBlock: '<screen_context></screen_context>', construction: false,
};
const READ_CALL: AgentTurnEvent = { seq: 2, kind: 'toolCall', callId: 'toolu_1', name: 'get_concepts', args: { slugs: ['a'] }, gate: 'read', previews: false };
const RESULT: AgentTurnEvent = { seq: 3, kind: 'toolResult', callId: 'toolu_1', name: 'get_concepts', args: { slugs: ['a'] }, target: '1 slugs', sentChars: 10, outcome: 'ok', summary: 'get_concepts 1 slugs', applied: false };
const SENT: AgentTurnEvent = { seq: 1, kind: 'sent', roundsUsed: 1, sentChars: 100, auditCount: 1 };
const commands = () => runtime.invoke.mock.calls.map(([command]) => command);
const emit = (event: AgentTurnEvent) => runtime.channels.at(-1)!.onmessage(event);

/** `agent_turn` answers once `finish` is called, as the app does when the turn has ended. */
function appTurn() {
  const finish = Promise.withResolvers<null>();
  let ticket = 0;
  runtime.run = async (command) => {
    if (command === 'llm_chat_prepare') return `request-${++ticket}`;
    if (command === 'agent_turn') return ticket === 1 ? finish.promise : null;
    return true;
  };
  return finish;
}

beforeEach(() => {
  runtime.channels.length = 0;
  runtime.invoke.mockClear();
  runtime.isTauri.mockReturnValue(true);
});
afterEach(() => { vi.useRealTimers(); });

describe('runAgentTurn', () => {
  it('answers null where there is no app', async () => {
    runtime.isTauri.mockReturnValue(false);
    expect(await runAgentTurn({ turn: TURN, signal: new AbortController().signal, onEvent: vi.fn() })).toBeNull();
    expect(runtime.invoke).not.toHaveBeenCalled();
  });

  it('hands the events over one at a time in order, and sends a gate answer under the turn\'s ticket', async () => {
    const finish = appTurn();
    const seen: string[] = [];
    const gate = Promise.withResolvers<{ kind: 'read'; send: boolean }>();
    const ended = runAgentTurn({
      turn: TURN,
      signal: new AbortController().signal,
      onEvent: async (event) => {
        seen.push(`start:${event.kind}`);
        const answer = event.kind === 'toolCall' ? await gate.promise : undefined;
        seen.push(`end:${event.kind}`);
        return answer;
      },
    });
    await vi.waitFor(() => expect(runtime.channels).toHaveLength(1));
    expect(runtime.invoke).toHaveBeenCalledWith('agent_turn', { requestId: 'request-1', turn: TURN, events: runtime.channels[0] });
    emit(SENT);
    emit(READ_CALL);
    emit(RESULT);
    await vi.waitFor(() => expect(seen).toEqual(['start:sent', 'end:sent', 'start:toolCall']));
    gate.resolve({ kind: 'read', send: true });
    emit({ seq: 4, kind: 'done' });
    finish.resolve(null);
    expect(await ended).toBe('ended');
    expect(seen).toEqual(['start:sent', 'end:sent', 'start:toolCall', 'end:toolCall', 'start:toolResult', 'end:toolResult', 'start:done', 'end:done']);
    expect(runtime.invoke).toHaveBeenCalledWith('agent_turn_gate', { requestId: 'request-1', callId: 'toolu_1', answer: { kind: 'read', send: true } });
  });

  it('drops a repeated event and anything after the end', async () => {
    const finish = appTurn();
    const onEvent = vi.fn();
    const ended = runAgentTurn({ turn: TURN, signal: new AbortController().signal, onEvent });
    await vi.waitFor(() => expect(runtime.channels).toHaveLength(1));
    emit(SENT);
    emit(SENT);
    emit({ seq: 2, kind: 'done' });
    emit({ ...RESULT, seq: 3 });
    finish.resolve(null);
    await ended;
    expect(onEvent.mock.calls.map(([event]) => (event as AgentTurnEvent).kind)).toEqual(['sent', 'done']);
  });

  it('refuses the call when deciding its gate failed, so nothing is read or written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const finish = appTurn();
    const ended = runAgentTurn({
      turn: TURN,
      signal: new AbortController().signal,
      onEvent: (event) => { if (event.kind === 'toolCall') throw new Error('policy unreadable'); },
    });
    await vi.waitFor(() => expect(runtime.channels).toHaveLength(1));
    emit({ ...READ_CALL, seq: 1, gate: 'write', name: 'patch_concept' });
    emit({ seq: 2, kind: 'done' });
    finish.resolve(null);
    await ended;
    expect(runtime.invoke).toHaveBeenCalledWith('agent_turn_gate', { requestId: 'request-1', callId: 'toolu_1', answer: { kind: 'write', apply: false, mayPreview: false } });
  });

  it('starts nothing when Stop comes before the ticket, and cancels that ticket', async () => {
    const ticket = Promise.withResolvers<string>();
    runtime.run = async (command) => (command === 'llm_chat_prepare' ? ticket.promise : true);
    const controller = new AbortController();
    const ended = runAgentTurn({ turn: TURN, signal: controller.signal, onEvent: vi.fn() }).then(() => null, (error: unknown) => error);
    await vi.waitFor(() => expect(commands()).toContain('llm_chat_prepare'));
    controller.abort();
    ticket.resolve('request-1');
    expect(await ended).toMatchObject({ name: 'AbortError' });
    expect(runtime.invoke).toHaveBeenCalledWith('llm_chat_cancel', { requestId: 'request-1' });
    expect(commands()).not.toContain('agent_turn');
  });

  it('cancels the ticket on Stop, and starts the next turn on that vault only once the stopped one has ended', async () => {
    const finish = appTurn();
    const controller = new AbortController();
    const stopped = runAgentTurn({ turn: TURN, signal: controller.signal, onEvent: vi.fn() });
    await vi.waitFor(() => expect(runtime.channels).toHaveLength(1));
    controller.abort();
    const next = runAgentTurn({ turn: TURN, signal: new AbortController().signal, onEvent: vi.fn() });
    await vi.waitFor(() => expect(runtime.invoke).toHaveBeenCalledWith('llm_chat_cancel', { requestId: 'request-1' }));
    expect(commands().filter((command) => command === 'llm_chat_prepare')).toHaveLength(1);

    emit({ seq: 1, kind: 'cancelled' });
    finish.resolve(null);
    expect(await stopped).toBe('ended');
    await vi.waitFor(() => expect(runtime.channels).toHaveLength(2));
    emit({ seq: 1, kind: 'done' });
    expect(await next).toBe('ended');
  });

  it('rejects a turn the app answered without its last event, rather than running forever', async () => {
    vi.useFakeTimers();
    runtime.run = async (command) => (command === 'llm_chat_prepare' ? 'request-1' : null);
    const ended = runAgentTurn({ turn: TURN, signal: new AbortController().signal, onEvent: vi.fn() }).then(() => null, (error: unknown) => error);
    await vi.runAllTimersAsync();
    expect(await ended).toMatchObject({ message: 'agent-turn-unfinished' });
  });
});
