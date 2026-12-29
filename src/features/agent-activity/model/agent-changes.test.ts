import { describe, expect, it } from 'vitest';

import type { ActivityEntry, Heartbeat, WorkDecision } from '@/shared/contract/vault';
import type { AgentNotificationKind, FolderNotice } from '@/shared/lib/agent-activity/agent-notifications';
import { deriveAgentWorkSessions } from '@/shared/lib/agent-activity/agent-work-session';
import { deriveAgentChanges, type AgentChangesInput } from './agent-changes';

const NOW = Date.parse('2026-12-29T12:00:00.000Z');
const MINUTE = 60_000;

const line = (minutesAgo: number, agent: string | null = 'claude-code', slug = 'capabilities/a'): ActivityEntry => ({
  at: new Date(NOW - minutesAgo * MINUTE).toISOString(), tool: 'patch_concept', target: slug, summary: `patch_concept ${slug}`, agent, why: null,
});

const decision = (minutesAgo: number, overrides: Partial<WorkDecision> = {}): WorkDecision => ({
  id: `d${minutesAgo}`, updatedAt: new Date(NOW - minutesAgo * MINUTE).toISOString(), agent: 'claude-acp', request: '관계를 정리해줘',
  tool: 'add_relations', decision: 'allowed', result: 'completed', items: 1, appliedWithoutReview: false, ...overrides,
});

const beat = (overrides: Partial<Heartbeat>): Heartbeat => ({
  agent: 'codex-mcp-client', state: 'blocked', summary: '결제 도메인을 지워도 될까요', concept: 'domains/pay', files: [], nextStep: null, lastTool: null,
  byAtlas: false, updatedAt: new Date(NOW).toISOString(), staleAt: new Date(NOW + MINUTE).toISOString(), ...overrides,
});

const NOTHING_MUTED: ReadonlySet<AgentNotificationKind> = new Set();

function changes({ log = [], ...rest }: { log?: ActivityEntry[] } & Partial<Omit<AgentChangesInput, 'sessions'>>) {
  return deriveAgentChanges({ sessions: deriveAgentWorkSessions(log, NOW), notices: [], decisions: [], heartbeat: null, mutedKinds: NOTHING_MUTED, readAt: 0, ...rest });
}

describe('an agent that waits for the person', () => {
  it('is told when it is blocked outside this app, which no other place lists', () => {
    expect(changes({ heartbeat: beat({}) }).waiting).toEqual({ at: NOW, agent: 'Codex', summary: '결제 도메인을 지워도 될까요', slug: 'domains/pay' });
  });

  it.each([
    ['a conversation of this app, which Needs you lists', { byAtlas: true }],
    ['an agent that only works', { state: 'editing' as const }],
  ])('is not told for %s', (_, overrides) => {
    expect(changes({ heartbeat: beat(overrides) }).waiting).toBeNull();
  });
});

describe('the turns that changed the map', () => {
  it('are listed newest first, and counted as unseen after the last time everything was seen', () => {
    const log = [line(60), line(30), line(1)];
    const { rows, unseen } = changes({ log, readAt: NOW - 45 * MINUTE });
    expect(rows.map((row) => [row.kind === 'turn' && row.isRunning, row.isUnseen])).toEqual([[true, false], [false, true], [false, false]]);
    expect(unseen).toBe(1);
  });

  it('name every agent that wrote: those people know first, then the one with the most lines', () => {
    const [turn] = changes({ log: [line(31, 'my-scripts'), line(30, 'my-scripts'), line(29, 'my-scripts'), line(29, 'ontology-atlas-cli'), line(28), line(28)] }).rows;
    expect(turn!.agents).toEqual(['Claude Code', 'Atlas CLI', 'my-scripts']);
  });

  it('leave out the kinds a person muted, but keep a finished one that hurt the folder', () => {
    const log = [line(60), line(30), line(1)];
    const muted = new Set<AgentNotificationKind>(['task-start', 'task-end']);
    expect(changes({ log, mutedKinds: muted }).rows).toEqual([]);
    const hurt: FolderNotice = { id: 'n', taskId: `task:${NOW - 30 * MINUTE}`, kind: 'vault-problem', at: NOW, node: null, problems: { unresolvedEdges: 2, dependencyCycles: 0 } };
    expect(changes({ log, mutedKinds: muted, notices: [hurt] }).rows).toMatchObject([{ kind: 'turn', notices: [hurt] }]);
    expect(changes({ log, mutedKinds: new Set([...muted, 'vault-problem']), notices: [hurt] }).rows).toEqual([]);
  });
});

describe('what the person answered', () => {
  it('counts for the turn it stands beside, and never counts an automatic pass as an allow', () => {
    const { rows } = changes({ log: [line(30)], decisions: [decision(31), decision(30.5, { appliedWithoutReview: true }), decision(29, { decision: 'rejected', result: 'not-run' })] });
    expect(rows).toMatchObject([{ kind: 'turn', answers: { allowed: 1, rejected: 1, withoutReview: 1 } }]);
  });

  it('is not laid on the turn of another agent, nor on one far away', () => {
    const { rows } = changes({ log: [line(30, 'codex-mcp-client')], decisions: [decision(31), decision(90, { agent: 'codex-acp' })] });
    expect(rows.map((row) => (row.kind === 'turn' ? row.answers : row.decided.id))).toEqual([null, 'd31', 'd90']);
  });

  it('keeps a refusal as its own row, which is no news, and tells of a write that failed or that nobody was asked about', () => {
    const { rows, unseen } = changes({
      decisions: [
        decision(10, { decision: 'rejected', result: 'not-run' }),
        decision(11),
        decision(12, { result: 'failed' }),
        decision(13, { appliedWithoutReview: true }),
      ],
    });
    expect(rows.map((row) => [row.kind, row.isUnseen])).toEqual([['decision', false], ['decision', false], ['decision', true], ['decision', true]]);
    expect(unseen).toBe(2);
  });
});
