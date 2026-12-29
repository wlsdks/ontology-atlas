import { describe, expect, it } from 'vitest';

import type { AgentWorkSession } from '@/shared/lib/agent-activity/agent-work-session';
import { heartbeatStatus } from '@/tests/helpers/agent-heartbeat';
import { deriveAgentWorkProjection } from './agent-work-projection';

const NOW = Date.parse('2026-08-22T00:00:00.000Z');

function session(overrides: Partial<AgentWorkSession> = {}): AgentWorkSession {
  return {
    id: 'task:1',
    startAt: NOW - 60_000,
    endAt: NOW - 10_000,
    entries: [],
    counts: { concepts: { added: 0, edited: 1, removed: 0 }, relations: { added: 0, edited: 0, removed: 0 } },
    lastTarget: 'capabilities/agent-runtime',
    lastTool: 'patch_concept',
    agent: 'codex-mcp-client',
    done: false,
    ...overrides,
  };
}

const heartbeat = (stale = false) =>
  heartbeatStatus({
    agent: 'codex-acp', state: 'verifying', summary: '관계 편집 흐름을 확인해줘', concept: 'capabilities/reviewed-ontology-writing',
    nextStep: '변경 결과 확인', lastTool: 'validate_vault', updatedAt: new Date(NOW - 1_000).toISOString(),
  }, stale);

describe('deriveAgentWorkProjection', () => {
  it('lets a fresh heartbeat win over the actual live step, goal and target', () => {
    expect(deriveAgentWorkProjection(heartbeat(), [session()], NOW)).toMatchObject({
      mode: 'live',
      agentName: 'Codex',
      phase: 'verifying',
      summary: '관계 편집 흐름을 확인해줘',
      targetSlug: 'capabilities/reviewed-ontology-writing',
      nextStep: '변경 결과 확인',
    });
  });

  it('lets an in-app talk event win over the current state without waiting for the next sidecar poll', () => {
    expect(
      deriveAgentWorkProjection(heartbeat(), [session()], NOW, {
        rawAgentName: 'codex-acp',
        phase: 'editing',
        summary: '관계 변경안을 준비하고 있어요',
        targetSlug: 'capabilities/contextual-editing',
        lastTool: 'add_relation',
        updatedAt: NOW,
      }),
    ).toMatchObject({
      mode: 'live',
      agentName: 'Codex',
      phase: 'editing',
      summary: '관계 변경안을 준비하고 있어요',
      targetSlug: 'capabilities/contextual-editing',
      lastTool: 'add_relation',
      updatedAt: NOW,
    });
  });

  it('does not assert work in progress when there is only a recent write and no heartbeat', () => {
    expect(deriveAgentWorkProjection(null, [session()], NOW)).toMatchObject({
      mode: 'recent-write',
      agentName: 'Codex',
      phase: null,
      targetSlug: 'capabilities/agent-runtime',
    });
  });

  it('leaves work that went quiet as completed', () => {
    expect(deriveAgentWorkProjection(null, [session({ done: true })], NOW)).toMatchObject({
      mode: 'completed',
      agentName: 'Codex',
    });
  });
});
