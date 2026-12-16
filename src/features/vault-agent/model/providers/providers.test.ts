// Fixture-based normalization contract: update fixtures with the adapter, never the adapter alone.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { agentToolsFrom, bridgeToolsFromSurface } from '@/tests/helpers/vault-agent-bridge-tools';

import { openaiAdapter as adapter } from './openai';
import type { TurnAssembly } from './provider-adapter';

/*
 * The OpenAI-shaped adapter, which Compile's local model still speaks. The panel's adapters run in
 * Rust (`src-tauri/src/llm/agent_turn/provider/`).
 */

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/llm-providers');

function fixture(name: string): string {
  return readFileSync(join(FIXTURES, `${name}.json`), 'utf-8');
}

const AGENT_TOOLS = agentToolsFrom(bridgeToolsFromSurface());

function assembly(overrides: Partial<TurnAssembly> = {}): TurnAssembly {
  return {
    model: 'test-model',
    system: '너는 이 볼트의 의미 계층을 설계하는 에이전트다.',
    userText: '이 노드에 빠진 관계 이어줘',
    screenContextBlock: '<screen_context>결제 처리</screen_context>',
    exchanges: [],
    tools: AGENT_TOOLS,
    ...overrides,
  };
}

describe('the OpenAI adapter folds into the common shape', () => {
  it('reads a text-only response as one chunk carrying citations', () => {
    const result = adapter.parseResponse(fixture('openai-text'));
    expect(result.stop).toBe('end');
    expect(result.toolCalls).toHaveLength(0);
    expect(result.text).toContain('[[capabilities/payment]]');
  });

  it('normalizes tool calls to the same name and arguments fields', () => {
    const result = adapter.parseResponse(fixture('openai-tool'));
    expect(result.stop).toBe('tool');
    expect(result.toolCalls[0].name).toBe('get_concept');
    expect(result.toolCalls[0].args).toEqual({ slug: 'capabilities/payment' });
    // An empty id leaves nowhere to send the result back to.
    expect(result.toolCalls[0].id).toBeTruthy();
  });

  it('returns an error or block as a degraded result, not a silent empty answer', () => {
    const result = adapter.parseResponse(fixture('openai-error'));
    expect(['error', 'refusal']).toContain(result.stop);
    expect(result.errorMessage).toBeTruthy();
  });

  it('sends the full tool list in a parseable JSON request body', () => {
    const body = adapter.buildBody(assembly());
    const parsed = JSON.parse(body) as Record<string, unknown>;
    expect(JSON.stringify(parsed)).toContain('get_concept');
    expect(JSON.stringify(parsed)).toContain('이 노드에 빠진 관계 이어줘');
    // Screen context is injected automatically every turn — the model need not call for it.
    expect(JSON.stringify(parsed)).toContain('screen_context');
  });

  it('echoes the raw assistant turn back unchanged', () => {
    const first = adapter.parseResponse(fixture('openai-tool'));
    const body = adapter.buildBody(
      assembly({
        exchanges: [
          {
            assistant: first.raw,
            toolResults: [
              {
                id: first.toolCalls[0].id,
                name: 'get_concept',
                content: '{"slug":"capabilities/payment"}',
                isError: false,
              },
            ],
          },
        ],
      }),
    );
    expect(body).toContain('capabilities/payment');
    expect(() => JSON.parse(body)).not.toThrow();
  });

  it('catches malformed OpenAI arguments before execution', () => {
    // Its arguments arrive as a string, so the model can emit truncated JSON.
    const result = adapter.parseResponse(fixture('openai-tool'));
    expect(result.toolCalls[1].name).toBe('find_backlinks');
    expect(result.toolCalls[1].argsInvalid).toBe(true);
  });
});

describe('malformed provider response boundaries', () => {
  it.each(['null', '[]', '42', '"text"', '{'])('returns a diagnostic for invalid root %s', (body) => {
    const result = adapter.parseResponse(body);
    expect(result).toMatchObject({ stop: 'error', text: '', toolCalls: [], raw: null });
    expect(result.errorMessage).toContain('invalid-provider-response');
  });

  it.each([
    [{ choices: [{ message: null }] }],
    [{ choices: [{ message: { tool_calls: [null] } }] }],
    [{ choices: [{ message: { tool_calls: [{ function: { name: 4 } }] } }] }],
  ])('rejects malformed nested response %j', (body) => {
    const result = adapter.parseResponse(JSON.stringify(body));
    expect(result).toMatchObject({ stop: 'error', text: '', toolCalls: [], raw: null });
    expect(result.errorMessage).toContain('invalid-provider-response');
  });
});
