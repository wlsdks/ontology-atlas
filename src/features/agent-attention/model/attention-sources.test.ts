import { afterEach, describe, expect, it } from 'vitest';

import { workRuns } from '@/features/work-run';
import type { AgentWorkSession } from '@/shared/lib/agent-activity/agent-work-session';

import { observeHostedRuns, observeLogSessions } from './attention-sources';

const FOLDER = 'local:launch';
const ROOT = '/Users/probe/launch';
const OPEN = { scope: FOLDER, name: 'launch' };
const asking = { kind: 'writing', label: null, target: 'wiki/a.md', asking: true, request: { action: 'edit' as const, target: 'wiki/a.md' } };
const working = { kind: 'reading', label: null, target: 'wiki/a.md', asking: false };

const states = () => observeHostedRuns(workRuns.read(), OPEN).map((task) => [task.state, task.agent, task.folderName]);

afterEach(() => workRuns.reset());

describe('observeHostedRuns over the real run store', () => {
  it('reads a turn waiting on a permission, then finished', () => {
    const id = workRuns.beginTurn({
      folder: FOLDER, folderName: 'launch', owner: `${ROOT}:claude-acp`, runtimeId: 'claude-acp', agent: 'Claude Agent', door: 'compile', request: '', startedAt: 1_000,
    });
    workRuns.observeTurnWork(id, asking, 1_500);
    expect(states()).toEqual([['waiting', 'Claude Agent', 'launch']]);
    workRuns.observeTurnWork(id, working, 1_600);
    workRuns.finishTurn(id, { outcome: 'completed', events: [], vaultRoot: ROOT }, 2_000);
    expect(states()).toEqual([['finished', 'Claude Agent', 'launch']]);
  });

  it('reads a failed turn as failed and a stopped one as quiet', () => {
    const failed = workRuns.beginTurn({
      folder: FOLDER, folderName: 'launch', owner: 'a', runtimeId: 'codex-acp', agent: 'Codex', door: 'settle', request: '', startedAt: 1_000,
    });
    workRuns.finishTurn(failed, { outcome: 'failed', events: [], vaultRoot: ROOT }, 2_000);
    const stopped = workRuns.beginTurn({
      folder: FOLDER, folderName: 'launch', owner: 'b', runtimeId: 'codex-acp', agent: 'Codex', door: 'settle', request: '', startedAt: 1_000,
    });
    workRuns.finishTurn(stopped, { outcome: 'cancelled', events: [], vaultRoot: ROOT }, 2_000);
    expect(states()).toEqual([['failed', 'Codex', 'launch'], ['quiet', 'Codex', 'launch']]);
  });

  it('names the open folder for a wiki check, which carries only its scope', () => {
    const id = workRuns.begin({ folder: FOLDER, owner: 'check', agent: 'Claude Agent', startedAt: 1_000 });
    workRuns.observeActivity(id, { kind: 'reading', label: null, target: null, asking: true });
    expect(states()).toEqual([['waiting', 'Claude Agent', 'launch']]);
    workRuns.finish(id, { kind: 'failed' }, 2_000);
    expect(states()).toEqual([['failed', 'Claude Agent', 'launch']]);
    expect(observeHostedRuns(workRuns.read(), { scope: 'local:other', name: 'other' })[0]?.folderName).toBeNull();
  });

  it('reads a mapping run that stopped on an agent error as failed', () => {
    workRuns.beginMapping({ folder: ROOT, folderName: 'launch', project: null, agent: 'Claude Agent', figures: null, startedAt: 1_000 });
    workRuns.observeMappingWork(ROOT, asking, 1_200);
    expect(states()).toEqual([['waiting', 'Claude Agent', 'launch']]);
    workRuns.endMappingBatch(ROOT, { outcome: { kind: 'failed', usageLimit: false }, figures: null, draft: false, at: 2_000 });
    expect(states()).toEqual([['failed', 'Claude Agent', 'launch']]);
  });
});

describe('observeLogSessions', () => {
  const session = (patch: Partial<AgentWorkSession>): AgentWorkSession => ({
    id: '1000', startAt: 1_000, endAt: 2_000, entryCount: 1, counts: { added: 1, edited: 0, removed: 0 },
    lastTarget: null, lastTool: null, agent: 'claude-code', done: false, ...patch,
  });

  it('reads a running session, and an ended one as finished only when it wrote', () => {
    const read = observeLogSessions([
      session({}),
      session({ id: '3000', done: true }),
      session({ id: '5000', done: true, counts: { added: 0, edited: 0, removed: 0 } }),
    ], 'launch');
    expect(read.map((task) => [task.state, task.agent, task.folderName, task.source])).toEqual([
      ['running', 'Claude Code', 'launch', 'log'],
      ['finished', 'Claude Code', 'launch', 'log'],
      ['quiet', 'Claude Code', 'launch', 'log'],
    ]);
  });
});
