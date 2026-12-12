import { describe, expect, it, vi } from 'vitest';

import type { LlmChatEcho } from '@/shared/lib/llm-connection/tauri-llm';

import { runTurn, startTurn, type AgentLoopDeps, AUDIT_BLOCKED_PREFIX, CLOUD_MODEL_REFUSED, CLOUD_MODEL_UNCONFIRMED, TIMED_OUT_PREFIX } from './agent-loop';
import { anthropicAdapter } from './providers/anthropic';
import { localAdapter } from './providers/local';
import { PROVIDER_ADAPTERS } from './providers';
import { EMPTY_SCREEN_CONTEXT } from './screen-context.fixture';
import { bridgeToolsFromSurface } from '@/tests/helpers/vault-agent-bridge-tools';
import type { ToolExecution } from './agent-tools/agent-tool';
import { agentToolsFrom } from './agent-tools/mcp-tool-executor';
import { AGENT_ROUND_CAP, AGENT_TOOL_CALLS_PER_ROUND } from './agent-turn';

const AGENT_TOOLS = agentToolsFrom(bridgeToolsFromSurface());

const NOTICES: AgentLoopDeps['notices'] = {
  roundCap: '여기까지 하고 정리할게요',
  noToolCall: ({ round, cap }) => `${round}/${cap}번째에서 도구를 한 번도 안 부르고 멈췄어요`,
  aborted: '여기까지 읽었어요',
  networkFailed: '연결에 실패했어요',
  timedOut: '로컬 모델이 60초 안에 답하지 못했어요',
  rateLimited: '지금은 호출 한도예요',
  rejected: '키가 거부됐어요',
  auditBlocked: '기록을 남길 수 없어 보내지 않았어요',
  cloudModel: 'Ollama 서버에서 도는 모델이라 보내지 않았어요',
  cloudModelUnconfirmed: '이 컴퓨터에서 도는 모델인지 확인하지 못해 보내지 않았어요',
  providerRefused: '이 요청은 거절됐어요',
  failed: '실패했어요',
};

type Send = AgentLoopDeps['send'];

function echo(body: unknown, status = 200): LlmChatEcho {
  return {
    status,
    body: JSON.stringify(body),
    host: 'api.anthropic.com',
    durationMs: 10,
    loggedAt: '2026-07-26T00:00:00.000Z',
  };
}

const TEXT_ONLY = {
  content: [{ type: 'text', text: '[[capabilities/payment]] 를 읽었어요.' }],
  stop_reason: 'end_turn',
};

const TOOL_CALL = {
  content: [
    {
      type: 'tool_use',
      id: 'toolu_1',
      name: 'get_concept',
      input: { slug: 'capabilities/payment' },
    },
  ],
  stop_reason: 'tool_use',
};

const OPENAI_TEXT_ONLY = {
  choices: [
    {
      message: { role: 'assistant', content: '먼저 구조를 살펴보겠습니다.' },
      finish_reason: 'stop',
    },
  ],
};

function openAiTool(name: string, args: Record<string, unknown> = {}) {
  return {
    choices: [
      {
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [
            {
              id: `call_${name}`,
              type: 'function',
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        },
        finish_reason: 'tool_calls',
      },
    ],
  };
}

function okExecution(overrides: Partial<ToolExecution> = {}): ToolExecution {
  return {
    content: '{"slug":"capabilities/payment"}',
    isError: false,
    outcome: 'ok',
    target: 'capabilities/payment',
    summary: '읽음: capabilities/payment',
    readSlugs: ['capabilities/payment'],
    vaultChars: 120,
    ...overrides,
  };
}

function deps(overrides: Partial<AgentLoopDeps> = {}): AgentLoopDeps {
  return {
    adapter: anthropicAdapter,
    send: vi.fn<Send>(async () => echo(TEXT_ONLY)),
    execute: vi.fn(async () => okExecution()),
    tools: [],
    system: 'system',
    model: 'test-model',
    notices: NOTICES,
    ...overrides,
  };
}

describe('startTurn responds in the pressed frame', () => {
  it('returns a turn with the user bubble synchronously without waiting for the network', () => {
    const turn = startTurn({ text: '이 노드 고쳐줘', screenContext: EMPTY_SCREEN_CONTEXT });
    expect(turn.status).toBe('sending');
    expect(turn.events).toHaveLength(1);
    expect(turn.events[0]).toMatchObject({ kind: 'user', text: '이 노드 고쳐줘' });
    // Screen context is echoed into the bubble — what the agent saw always stays on screen.
    expect(turn.events[0]).toHaveProperty('screenContext');
  });
});

describe('runTurn', () => {
  it('corrects a local model once and then fails explicitly when it skips required reads', async () => {
    const send = vi.fn<Send>(async () => echo(OPENAI_TEXT_ONLY));
    const d = deps({
      adapter: localAdapter,
      send,
      tools: AGENT_TOOLS,
      model: 'qwen3:8b',
    });

    const result = await runTurn(
      d,
      startTurn({ text: '구조를 감사해줘', screenContext: EMPTY_SCREEN_CONTEXT }),
      { signal: new AbortController().signal },
    );

    expect(send).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(send.mock.calls[1]![0].body) as {
      messages: Array<{ role: string; content?: string }>;
    };
    expect(retryBody.messages.at(-1)).toEqual({
      role: 'user',
      content:
        'Call list_concepts now with kind "domain", summary true, and limit 12. A project row alone cannot support a whole-map structure audit. Do not answer.',
    });
    expect(result.turn.status).toBe('failed');
    expect(result.turn.events.some((event) => event.kind === 'assistant')).toBe(false);
    expect(result.turn.events.at(-1)).toMatchObject({
      code: 'failed',
      text: expect.stringContaining(
        'skipped or mis-scoped the required list_concepts evidence read twice',
      ),
    });
  });

  it('advances to the next evidence step when a local model does the required read after correction', async () => {
    const candidates = [
      'domains/agent-experience',
      'domains/graph-modeling',
      'domains/local-vault-management',
    ];
    const responses = [
      OPENAI_TEXT_ONLY,
      openAiTool('list_concepts', { kind: 'domain', summary: true, limit: 12 }),
      openAiTool('get_concepts', { slugs: candidates, body: 'full' }),
      {
        choices: [
          {
            message: {
              role: 'assistant',
              content:
                '[[domains/agent-experience]], [[domains/graph-modeling]], [[domains/local-vault-management]]를 확인했습니다.',
            },
            finish_reason: 'stop',
          },
        ],
      },
    ];
    const send = vi.fn<Send>(async () => echo(responses.shift()));
    const execute = vi.fn(async (call) => {
      if (call.name === 'list_concepts') {
        return okExecution({
          content: JSON.stringify({
            census: { total: 112, byKind: { domain: 8, capability: 49, element: 54 }, referencedOnlyTotal: 0 },
            nodes: candidates.map((slug) => ({ slug })),
          }),
          target: call.name,
          summary: `읽음: ${call.name}`,
          readSlugs: [],
        });
      }
      return okExecution({
        content: JSON.stringify({
          concepts: candidates.map((slug) => ({ ok: true, slug })),
        }),
        target: call.name,
        summary: `읽음: ${call.name}`,
        readSlugs: candidates,
      });
    });

    const result = await runTurn(
      deps({ adapter: localAdapter, send, execute, tools: AGENT_TOOLS, model: 'qwen3:8b' }),
      startTurn({ text: '구조를 감사해줘', screenContext: EMPTY_SCREEN_CONTEXT }),
      { signal: new AbortController().signal },
    );

    expect(result.turn.status).toBe('done');
    expect(send).toHaveBeenCalledTimes(4);
    expect(execute.mock.calls.map(([call]) => call.name)).toEqual([
      'list_concepts',
      'get_concepts',
    ]);
  });

  it('finishes in one round trip when no tool is called', async () => {
    const d = deps();
    const result = await runTurn(d, startTurn({ text: '뭐가 이상해?', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: new AbortController().signal,
    });
    expect(result.turn.status).toBe('done');
    expect(result.turn.roundsUsed).toBe(1);
    expect(result.turn.auditCount).toBe(1);
    expect(d.send).toHaveBeenCalledTimes(1);
  });

  it('footer totals count measured characters, not estimates', async () => {
    const send = vi.fn<Send>(async () => echo(TEXT_ONLY));
    const d = deps({ send });
    const result = await runTurn(d, startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: new AbortController().signal,
    });
    const sentBody = send.mock.calls[0]![0].body;
    expect(result.turn.sentChars).toBe(sentBody.length);
    expect(send.mock.calls[0]![0].scope.promptChars).toBe(sentBody.length);
  });

  it('stops at the six round-trip cap and adds one closing call', async () => {
    // The cap stops a model that calls tools endlessly.
    const send = vi.fn<Send>(async () => echo(TOOL_CALL));
    const d = deps({ send });
    const result = await runTurn(d, startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: new AbortController().signal,
    });
    expect(result.turn.roundsUsed).toBe(AGENT_ROUND_CAP);
    expect(send).toHaveBeenCalledTimes(AGENT_ROUND_CAP + 1);
    expect(result.turn.events.at(-1)).toMatchObject({ code: 'round-cap' });
  });

  it('the closing answer after the cap still goes through provider review', async () => {
    let sendCount = 0;
    const send = vi.fn<Send>(async () => {
      sendCount += 1;
      return sendCount <= AGENT_ROUND_CAP ? echo(TOOL_CALL) : echo(TEXT_ONLY);
    });
    const adapter = {
      ...anthropicAdapter,
      reviewResponse: (
        _turn: Parameters<NonNullable<typeof localAdapter.reviewResponse>>[0],
        response: Parameters<NonNullable<typeof localAdapter.reviewResponse>>[1],
      ) =>
        response.toolCalls.length > 0
          ? ({ action: 'accept' } as const)
          : ({
              action: 'retry',
              expectedTool: 'closing-quality',
              message: 'closing answer failed review',
            } as const),
    };
    const result = await runTurn(
      deps({ send, adapter }),
      startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }),
      { signal: new AbortController().signal },
    );
    expect(send).toHaveBeenCalledTimes(AGENT_ROUND_CAP + 1);
    expect(result.turn.status).toBe('failed');
    expect(result.turn.events.some((event) => event.kind === 'assistant')).toBe(false);
  });

  it('stops in place on abort and leaves a summary row', async () => {
    const controller = new AbortController();
    const send = vi.fn<Send>(async () => {
      controller.abort();
      return echo(TOOL_CALL);
    });
    const d = deps({ send });
    const result = await runTurn(d, startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: controller.signal,
    });
    expect(result.turn.status).toBe('aborted');
    expect(result.turn.events.at(-1)).toMatchObject({ code: 'aborted' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('makes zero round trips when started with an already aborted signal', async () => {
    const controller = new AbortController();
    controller.abort();
    const d = deps();
    const result = await runTurn(d, startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: controller.signal,
    });
    expect(d.send).not.toHaveBeenCalled();
    expect(result.turn.status).toBe('aborted');
  });

  it.each([200, 429])('ignores a response with HTTP %i received after cancellation', async (httpStatus) => {
    const controller = new AbortController();
    const send = vi.fn<Send>(async () => {
      controller.abort();
      return echo(TEXT_ONLY, httpStatus);
    });
    const d = deps({ send });
    const result = await runTurn(d, startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: controller.signal,
    });
    expect(result.turn.status).toBe('aborted');
    expect(result.turn.events.at(-1)).toMatchObject({ code: 'aborted' });
    expect(result.turn.events.some((event) => event.kind === 'assistant')).toBe(false);
    expect(result.turn.auditCount).toBe(1);
    expect(result.turn.sentChars).toBe(send.mock.calls[0]![0].body.length);
    expect(d.execute).not.toHaveBeenCalled();
  });

  it.each(['answer', 'rejection'])('cancels a closing call before its late %s arrives', async (outcome) => {
    const controller = new AbortController();
    let calls = 0;
    const send = vi.fn<Send>(async () => {
      if (++calls === 1) return echo(TOOL_CALL);
      controller.abort();
      if (outcome === 'rejection') throw new Error('closed bridge');
      return echo(TEXT_ONLY);
    });
    const result = await runTurn(deps({ send, roundCap: 1 }), startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: controller.signal,
    });
    expect(result.turn.status).toBe('aborted');
    expect(result.turn.events.at(-1)).toMatchObject({ code: 'aborted' });
    expect(result.turn.events.some((event) => event.kind === 'assistant')).toBe(false);
    expect(result.readSlugs).toEqual(['capabilities/payment']);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('settles tool rows only after the round trip ends', async () => {
    // Nothing is marked read before it is sent.
    const progress: string[] = [];
    let call = 0;
    const send = vi.fn<Send>(async () => {
      call += 1;
      return echo(call === 1 ? TOOL_CALL : TEXT_ONLY);
    });
    await runTurn(deps({ send }), startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: new AbortController().signal,
      onProgress: (turn) => {
        progress.push(turn.events.map((event) => event.kind).join(','));
      },
    });
    expect(progress[0]).toBe('user');
    expect(progress.some((line) => line.includes('toolLine'))).toBe(true);
  });

  it('records the nodes read and tool names of this turn in the transfer scope', async () => {
    let call = 0;
    const send = vi.fn<Send>(async () => {
      call += 1;
      return echo(call === 1 ? TOOL_CALL : TEXT_ONLY);
    });
    await runTurn(deps({ send }), startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: new AbortController().signal,
    });
    const secondScope = send.mock.calls[1]![0].scope;
    expect(secondScope.nodes).toEqual(['capabilities/payment']);
    expect(secondScope.tools).toEqual([
      { name: 'get_concept', target: 'capabilities/payment' },
    ]);
    expect(secondScope.vaultChars).toBe(120);
  });

  it('ends a 429 with guidance and no automatic retry', async () => {
    const send = vi.fn<Send>(async () => echo({}, 429));
    const d = deps({ send });
    const result = await runTurn(d, startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: new AbortController().signal,
    });
    expect(result.turn.events.at(-1)).toMatchObject({ code: 'rate-limited' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('treats an audit log failure as a refused transfer', async () => {
    const send = vi.fn<Send>(async () => {
      // The shape `llm.rs` emits: a code, then Rust's own copy.
      throw new Error(`${AUDIT_BLOCKED_PREFIX}감사 기록을 남기지 못했어요: EACCES`);
    });
    const result = await runTurn(
      deps({ send }),
      startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }),
      { signal: new AbortController().signal },
    );
    expect(result.turn.events.at(-1)).toMatchObject({ code: 'audit-blocked' });
  });

  it.each([
    [CLOUD_MODEL_REFUSED, 'cloud-model'],
    [`${CLOUD_MODEL_UNCONFIRMED}: 500`, 'cloud-model-unconfirmed'],
  ])('reports a refused cloud model as such, not as a connection failure (%s)', async (error, code) => {
    const send = vi.fn<Send>(async () => {
      throw error;
    });
    const result = await runTurn(
      deps({ send }),
      startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }),
      { signal: new AbortController().signal },
    );
    expect(result.turn.events.at(-1)).toMatchObject({ code });
  });

  it('does not report a generation timeout as a connection failure', async () => {
    const send = vi.fn<Send>(async () => {
      throw new Error(`${TIMED_OUT_PREFIX}모델이 제한 시간 안에 응답하지 않았어요`);
    });
    const result = await runTurn(
      deps({ send }),
      startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }),
      { signal: new AbortController().signal },
    );
    expect(result.turn.events.at(-1)).toMatchObject({
      code: 'timed-out',
      text: NOTICES.timedOut,
    });
  });

  it('answers a tool call that threw with its code alone and keeps the turn going', async () => {
    let call = 0;
    const send = vi.fn<Send>(async () => { call += 1; return echo(call === 1 ? TOOL_CALL : TEXT_ONLY); });
    const execute = vi.fn(async () => { throw new Error('tools-timed-out: tools/call {"secret":"server text"}'); });
    const result = await runTurn(deps({ send, execute }), startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: new AbortController().signal,
    });
    expect(result.turn.status).toBe('done');
    const second = send.mock.calls[1]![0].body;
    expect(second).toContain(JSON.stringify(JSON.stringify({ error: 'tools-timed-out' })).slice(1, -1));
    expect(second).not.toContain('server text');
  });

  it('runs at most the round limit of tool calls and answers the rest unrun', async () => {
    const many = {
      content: Array.from({ length: AGENT_TOOL_CALLS_PER_ROUND + 2 }, (_, index) => ({
        type: 'tool_use', id: `toolu_${index}`, name: 'get_concepts', input: { slugs: ['capabilities/payment'] },
      })),
      stop_reason: 'tool_use',
    };
    let call = 0;
    const send = vi.fn<Send>(async () => { call += 1; return echo(call === 1 ? many : TEXT_ONLY); });
    const execute = vi.fn(async () => okExecution());
    await runTurn(deps({ send, execute }), startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: new AbortController().signal,
    });
    expect(execute).toHaveBeenCalledTimes(AGENT_TOOL_CALLS_PER_ROUND);
    expect(send.mock.calls[1]![0].body.split('too_many_tool_calls_this_round').length - 1).toBe(2);
  });

  it('marks an answer produced without any read as unread', async () => {
    const send = vi.fn<Send>(async () =>
      echo({ content: [{ type: 'text', text: '그냥 제 생각인데요' }], stop_reason: 'end_turn' }),
    );
    const result = await runTurn(
      deps({ send }),
      startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }),
      { signal: new AbortController().signal },
    );
    const assistant = result.turn.events.find((event) => event.kind === 'assistant');
    expect(assistant).toMatchObject({ grounding: 'unread' });
  });

  /** An early exit must not look like a normal completion. */
  it('leaves a notice mirroring the cap notice when a turn stops without calling any tool', async () => {
    const send = vi.fn<Send>(async () =>
      echo({ content: [{ type: 'text', text: '아마 그럴 거예요' }], stop_reason: 'end_turn' }),
    );
    const result = await runTurn(
      deps({ send }),
      startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }),
      { signal: new AbortController().signal },
    );
    const notice = result.turn.events.find((event) => event.kind === 'notice');
    expect(notice).toMatchObject({ code: 'no-tool-call' });
    expect(notice).toMatchObject({ text: `1/${AGENT_ROUND_CAP}번째에서 도구를 한 번도 안 부르고 멈췄어요` });
  });

  it('adds no such notice when the turn finishes normally after using tools', async () => {
    // A normal finish after tools gets no notice.
    const send = vi
      .fn<Send>()
      .mockResolvedValueOnce(echo(TOOL_CALL))
      .mockResolvedValueOnce(echo(TEXT_ONLY));
    const result = await runTurn(
      deps({ send }),
      startTurn({ text: 'x', screenContext: EMPTY_SCREEN_CONTEXT }),
      { signal: new AbortController().signal },
    );
    expect(
      result.turn.events.filter(
        (event) => event.kind === 'notice' && event.code === 'no-tool-call',
      ),
    ).toHaveLength(0);
  });
});

describe('malformed response recovery', () => {
  it.each(['openai', 'local', 'anthropic', 'gemini'] as const)('%s finishes a malformed round without executing tools', async (provider) => {
    const d = deps({ adapter: PROVIDER_ADAPTERS[provider], send: vi.fn(async () => echo(null)) });
    const progress: string[] = [];
    const result = await runTurn(d, startTurn({ text: 'Read the current evidence', screenContext: EMPTY_SCREEN_CONTEXT }), {
      signal: new AbortController().signal,
      onProgress: turn => progress.push(turn.status),
    });
    expect(result.turn.status).toBe('failed');
    expect(progress.at(-1)).toBe('failed');
    expect(result.turn.auditCount).toBe(1);
    expect(d.send).toHaveBeenCalledTimes(1);
    expect(d.execute).not.toHaveBeenCalled();
    expect(result.turn.events.at(-1)).toMatchObject({ kind: 'notice', code: 'failed', text: expect.stringContaining('invalid-provider-response') });
  });
});
