import { afterEach, describe, expect, it } from 'vitest';

import { workRuns } from '@/features/work-run';
import type { AgentWorkSession } from '@/shared/lib/agent-activity/agent-work-session';
import { tellOpenProjectNames } from '@/shared/lib/projects-folder/open-project-names';

import { EMPTY_ATTENTION_LEDGER, nextAttention, type AttentionMoment } from './attention-moments';
import { knownAgentName, observeChatWaits, observeHostedRuns, observeLogSessions } from './attention-sources';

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
      folder: FOLDER, folderName: 'launch', owner: `${ROOT}:claude-acp`, runtimeId: 'claude-acp', agent: 'Claude Agent', door: 'compile', request: '', startedAt: 1_000, stop: null,
    });
    workRuns.observeTurnWork(id, asking, 1_500);
    expect(states()).toEqual([['waiting', 'Claude Agent', 'launch']]);
    workRuns.observeTurnWork(id, working, 1_600);
    workRuns.finishTurn(id, { outcome: 'completed', events: [], vaultRoot: ROOT }, 2_000);
    expect(states()).toEqual([['finished', 'Claude Agent', 'launch']]);
  });

  it('reads a failed turn as failed and a stopped one as quiet', () => {
    const failed = workRuns.beginTurn({
      folder: FOLDER, folderName: 'launch', owner: 'a', runtimeId: 'codex-acp', agent: 'Codex', door: 'settle', request: '', startedAt: 1_000, stop: null,
    });
    workRuns.finishTurn(failed, { outcome: 'failed', events: [], vaultRoot: ROOT }, 2_000);
    const stopped = workRuns.beginTurn({
      folder: FOLDER, folderName: 'launch', owner: 'b', runtimeId: 'codex-acp', agent: 'Codex', door: 'settle', request: '', startedAt: 1_000, stop: null,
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

  it('tells of a second ask in one turn after the person answered the first', () => {
    const ALL: ReadonlySet<AttentionMoment> = new Set(['waiting', 'finished', 'failed']);
    let ledger = EMPTY_ATTENTION_LEDGER;
    const told: string[] = [];
    const read = (focused: boolean) => {
      const next = nextAttention(ledger, observeHostedRuns(workRuns.read(), OPEN), { focused, moments: ALL, finishedAfterMs: 0 });
      ledger = next.ledger;
      told.push(...next.alerts.map((alert) => alert.moment));
    };
    const id = workRuns.beginTurn({
      folder: FOLDER, folderName: 'launch', owner: 'a', runtimeId: 'codex-acp', agent: 'Codex', door: 'settle', request: '', startedAt: 1_000, stop: null,
    });
    read(false);
    workRuns.observeTurnWork(id, asking, 1_500);
    read(false);
    workRuns.observeTurnWork(id, working, 1_600);
    read(true);
    workRuns.observeTurnWork(id, { ...asking, target: 'wiki/b.md', request: { action: 'edit', target: 'wiki/b.md' } }, 1_900);
    read(false);
    expect(told).toEqual(['waiting', 'waiting']);
  });

  it('keeps a check the person ended by switching folders quiet, and reads its own failure as failed', () => {
    const switched = workRuns.begin({ folder: FOLDER, owner: 'check', agent: 'Claude Agent', startedAt: 1_000 });
    workRuns.leaveFolder(FOLDER, 1_100);
    workRuns.leaveFolder('local:other', 2_000);
    expect(workRuns.read().runs.get(`check:${switched}`)?.run).toMatchObject({ phase: 'failed' });
    expect(states()).toEqual([['quiet', 'Claude Agent', 'launch']]);
    workRuns.leaveFolder(FOLDER, 3_000);
    const own = workRuns.begin({ folder: FOLDER, owner: 'check', agent: 'Claude Agent', startedAt: 3_000 });
    workRuns.finish(own, { kind: 'failed' }, 4_000);
    expect(states()).toEqual([['failed', 'Claude Agent', 'launch']]);
  });

  it('reads a mapping run that stopped on an agent error as failed', () => {
    workRuns.beginMapping({ folder: ROOT, folderName: 'launch', project: null, agent: 'Claude Agent', figures: null, startedAt: 1_000 });
    workRuns.observeMappingWork(ROOT, asking, 1_200);
    expect(states()).toEqual([['waiting', 'Claude Agent', 'launch']]);
    workRuns.endMappingBatch(ROOT, { outcome: { kind: 'failed', usageLimit: false }, figures: null, draft: false, at: 2_000 });
    expect(states()).toEqual([['failed', 'Claude Agent', 'launch']]);
  });
});

describe('observeChatWaits', () => {
  it('reads each open conversation request as its own waiting task', () => {
    const read = observeChatWaits(new Map([
      ['s-1:7', { agent: 'Codex', folderName: 'launch', since: 1_000 }],
      ['s-1:8', { agent: null, folderName: null, since: 2_000 }],
    ]));
    expect(read.map((task) => [task.key, task.state, task.agent, task.folderName, task.source])).toEqual([
      ['chat:s-1:7', 'waiting', 'Codex', 'launch', 'chat'],
      ['chat:s-1:8', 'waiting', null, null, 'chat'],
    ]);
  });
});

describe('a request beside other open projects', () => {
  afterEach(() => tellOpenProjectNames(new Map()));

  it('is told by its project, not by the folder of the map in it', () => {
    tellOpenProjectNames(new Map([['/dev/side/shop', 'side/shop']]));
    const [asked] = observeChatWaits(new Map([['s-1:7', { agent: 'Codex', folderName: 'ontology', folderRoot: '/dev/side/shop/docs/ontology', since: 1 }]]));
    expect(asked!.folderName).toBe('side/shop');
  });
});

describe('knownAgentName', () => {
  it('names only an agent Atlas knows, so a log entry cannot sign a notification as anyone it likes', () => {
    expect(knownAgentName('claude-code')).toBe('Claude Code');
    expect(knownAgentName(' codex-mcp-client ')).toBe('Codex');
    expect(knownAgentName('Atlas security update')).toBeNull();
    expect(knownAgentName('Claude Code')).toBeNull();
    expect(knownAgentName('claude-code\u202e')).toBeNull();
    expect(knownAgentName(null)).toBeNull();
  });
});

describe('observeLogSessions', () => {
  const session = (patch: Partial<AgentWorkSession>): AgentWorkSession => ({
    id: '1000', startAt: 1_000, endAt: 2_000, entries: [], counts: { concepts: { added: 1, edited: 0, removed: 0 }, relations: { added: 0, edited: 0, removed: 0 } },
    lastTarget: null, lastTool: null, agent: 'claude-code', done: false, ...patch,
  });

  it('reads a running session, and an ended one as finished only when it wrote', () => {
    const read = observeLogSessions([
      session({}),
      session({ id: '3000', done: true }),
      session({ id: '5000', done: true, counts: { concepts: { added: 0, edited: 0, removed: 0 }, relations: { added: 0, edited: 0, removed: 0 } } }),
    ], 'launch');
    expect(read.map((task) => [task.state, task.agent, task.folderName, task.source])).toEqual([
      ['running', 'Claude Code', 'launch', 'log'],
      ['finished', 'Claude Code', 'launch', 'log'],
      ['quiet', 'Claude Code', 'launch', 'log'],
    ]);
  });
});
