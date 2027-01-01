import { describe, expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import type { RunningAgent, RunningAsk } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../monitor-view';
import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '../monitor.fixture';
import { agentDoingOf, inHeldOrder, seenDoing, sessionKeysOf, workRowsOf, type WorkRow } from './work-rows';

const task = (id: string, sample: number, startedAt: number): StartedTask => ({ ...startedTask, id, startedAt, folder: `/sample/repo/.claude/worktrees/feat-sample-${sample}` });
const asks = (agoMs: number | null): Partial<RunningAgent> => ({
  group: 'needsYou',
  state: 'waitingApproval',
  ask: { kind: 'outside', tool: 'claudeCode', waitsFor: 'approval', sinceMs: agoMs === null ? null : FIXTURE_NOW_MS - agoMs, step: null, question: null, push: null, terminal: null, folder: '/sample/repo' } as unknown as RunningAsk,
});
const read = (sessions: MonitorSession[]) => {
  const keys = [...new Set(sessions.map(({ agent }) => agent.group))];
  return {
    sessions,
    selected: null,
    board: { counts: { agents: sessions.length, subagents: 0, worktrees: sessions.length }, groups: keys.map((key) => ({ key, agents: sessions.map(({ agent }) => agent).filter(({ group }) => group === key) })) },
    inTasks: monitorOf().inTasks,
    switches: { ...monitorOf().switches, list: true },
    nowMs: FIXTURE_NOW_MS,
    worktrees: sessions.map(({ agent }) => ({ id: agent.worktreeId!, path: agent.folder! }) as WorktreeRow),
  };
};

describe('workRowsOf', () => {
  it('puts who waits longest first, a task or an agent outside, and the rest from the newest start', () => {
    const { rows, elsewhere } = workRowsOf([task('old', 1, 10), task('new', 2, 30), task('asks', 3, 20)], read([sessionOf(1), sessionOf(2), sessionOf(3, asks(60_000)), sessionOf(4, asks(120_000)), sessionOf(5)]), {});
    expect(rows.map(({ key }) => key)).toEqual(['k4', 'asks', 'new', 'old']);
    expect(elsewhere.map(({ key }) => key)).toEqual(['k5']);
  });

  it('calls no agent of Atlas\u2019s own chat one of the other terminals, yet shows it while it waits', () => {
    const { rows, elsewhere, inside } = workRowsOf([], read([sessionOf(1, { terminal: 'atlas' }), sessionOf(2, { terminal: 'ghostty' }), sessionOf(3), sessionOf(4, { ...asks(1000), terminal: 'atlas' })]), {});
    expect(elsewhere.map(({ key }) => key)).toEqual(['k2', 'k3']);
    expect(inside.map(({ key }) => key)).toEqual(['k1']);
    expect(rows.map(({ key }) => key)).toEqual(['k4']);
  });

  it('shows one question of the chat once, by the row that can answer it', () => {
    const here = { worktreeId: 'main', folder: '/sample/repo' };
    const inChat = sessionOf(1, { ...asks(1000), ...here, tool: 'atlas', pid: null, key: 'chat:s' });
    const itsAgent = sessionOf(2, { ...asks(1000), ...here, terminal: 'atlas' });
    const another = sessionOf(3, { ...asks(1000), terminal: 'atlas' });
    const outside = sessionOf(4, { ...asks(1000), ...here });
    expect(workRowsOf([], read([inChat, itsAgent, another, outside]), {}).rows.map(({ key }) => key)).toEqual(['k1', 'k3', 'k4']);
  });

  it('puts a wait of unknown age after those with a time, however long ago its agent last gave a sign', () => {
    const unknown = sessionOf(1, { ...asks(null), lastSignAtMs: FIXTURE_NOW_MS - 600_000 });
    expect(workRowsOf([], read([unknown, sessionOf(2, asks(1000))]), {}).rows.map(({ key }) => key)).toEqual(['k2', 'k1']);
  });

  it('gives a task whichever agent of its folder needs the person, and lists none of them twice', () => {
    const inOneFolder = { worktreeId: 'feat-sample-1', folder: '/sample/repo/.claude/worktrees/feat-sample-1' };
    const { rows, elsewhere } = workRowsOf([task('one', 1, 10)], read([sessionOf(1), sessionOf(2, { ...asks(1000), ...inOneFolder })]), {});
    expect(rows).toHaveLength(1);
    expect(rows[0]!.session?.key).toBe('k2');
    expect(elsewhere).toEqual([]);
  });

  it('takes no agent that only visits a task folder for the task, stopped or running, and lists it nowhere', () => {
    const inOneFolder = { worktreeId: 'feat-sample-1', folder: '/sample/repo/.claude/worktrees/feat-sample-1' };
    const visitor = sessionOf(1, { isVisitor: true, state: 'finished', group: 'finished', isListed: false });
    expect(workRowsOf([task('one', 1, 10)], read([visitor]), {})).toEqual({ rows: [expect.objectContaining({ key: 'one', session: null })], elsewhere: [], inside: [] });
    const own = sessionOf(2, inOneFolder);
    const { rows, elsewhere } = workRowsOf([task('one', 1, 10)], read([visitor, own]), {});
    expect(rows.map(({ session }) => session?.key)).toEqual(['k2']);
    expect(elsewhere).toEqual([]);
  });

  it('lets an agent that has just ended wait no more, and shows one read there later', () => {
    const rowEnded = (agoMs: number) => workRowsOf([task('one', 1, 10)], read([sessionOf(1, asks(60_000))]), { one: FIXTURE_NOW_MS - agoMs });
    expect(rowEnded(1000)).toEqual({ rows: [expect.objectContaining({ key: 'one', session: null })], elsewhere: [], inside: [] });
    expect(rowEnded(10_000).rows[0]!.session?.key).toBe('k1');
  });

  it('puts a task of another repository in front while it waits, and lists its session nowhere else', () => {
    const { board, sessions } = read([sessionOf(1, { ...asks(60_000), worktreeId: 'away', folder: '' })]);
    const { rows, elsewhere } = workRowsOf([task('here', 8, 30), task('away', 9, 10)], { ...read([]), inTasks: { board, sessions } }, {});
    expect(rows.map(({ key }) => key)).toEqual(['away', 'here']);
    expect(rows[0]!.session?.agent.ask).not.toBeNull();
    expect(elsewhere).toEqual([]);
  });

  it('counts as sessions of a task its own and those that ended in its folder, no visitor and nothing of Atlas', () => {
    const there = { worktreeId: 'feat-sample-1', folder: '/sample/repo/.claude/worktrees/feat-sample-1' };
    const over = { endedAtMs: FIXTURE_NOW_MS - 5000 };
    const monitor = read([sessionOf(1), sessionOf(2, there, over), sessionOf(3, { ...there, isVisitor: true }, over), sessionOf(4, { ...there, tool: 'atlas' }, over), sessionOf(5, there), sessionOf(6, {}, over)]);
    const keysOf = (session: WorkRow['session']) => sessionKeysOf({ kind: 'task', key: 'one', task: task('one', 1, 10), session, here: [] }, monitor);
    expect(keysOf({ ...monitor.sessions[0]!, group: 'working' })).toEqual(['k1', 'k2']);
    expect(keysOf(null)).toEqual(['k2']);
  });

  it('keeps the session on show listed after it ended, and says so, but no other', () => {
    const ended = sessionOf(2, {}, { endedAtMs: FIXTURE_NOW_MS - 5000 });
    const monitor = { ...read([sessionOf(1)]), sessions: [sessionOf(1), ended] };
    expect(workRowsOf([], monitor, {}).elsewhere.map(({ key }) => key)).toEqual(['k1']);
    expect(workRowsOf([], { ...monitor, selected: ended }, {}).elsewhere).toMatchObject([{ key: 'k1' }, { key: 'k2', agent: { pid: null, line: { kind: 'ended', endedAtMs: FIXTURE_NOW_MS - 5000 } } }]);
    const { rows, elsewhere } = workRowsOf([task('two', 2, 10)], { ...monitor, selected: ended, worktrees: [{ id: 'feat-sample-2', path: '/sample/repo/.claude/worktrees/feat-sample-2' } as WorktreeRow] }, {});
    expect(rows).toEqual([expect.objectContaining({ key: 'two', session: null, here: ['k2'] })]);
    expect(elsewhere.map(({ key }) => key)).toEqual(['k1']);
  });

  it('keeps the newest ended session of each worktree listed, where it can go on here, and every one of the own folder', () => {
    const over = (agoMs: number) => ({ endedAtMs: FIXTURE_NOW_MS - agoMs });
    const at = (sample: number) => ({ worktreeId: `feat-sample-${sample}`, folder: `/sample/repo/.claude/worktrees/feat-sample-${sample}` });
    const runs = sessionOf(1);
    const ended = [sessionOf(2, {}, over(9000)), sessionOf(3, at(2), over(5000)), sessionOf(4, at(1), over(5000)), sessionOf(5, { tool: 'codex' }, over(5000)), sessionOf(6, { terminal: 'atlas' }, over(5000)), sessionOf(7, {}, over(5000))];
    const worktrees = [1, 2, 5, 6].map((sample) => ({ id: `feat-sample-${sample}`, path: at(sample).folder, mainCheckout: false, missing: false, branch: `feat/sample-${sample}` }) as WorktreeRow);
    const monitor = { ...read([runs]), sessions: [runs, ...ended], worktrees: [...worktrees, { id: 'feat-sample-7', path: '/sample/repo', mainCheckout: true, missing: false, branch: 'main' } as WorktreeRow] };
    const elsewhere = (tasks: StartedTask[], over = {}) => workRowsOf(tasks, { ...monitor, ...over }, {}).elsewhere;
    expect(elsewhere([])).toMatchObject([{ key: 'k1' }, { key: 'k3', group: 'idle', agent: { line: { kind: 'ended', endedAtMs: FIXTURE_NOW_MS - 5000 } } }, { key: 'k7' }]);
    const visits = sessionOf(8, { ...at(2), isVisitor: true });
    expect(elsewhere([], { ...read([runs, visits]), worktrees, sessions: [runs, visits, ...ended] }).map(({ key }) => key), 'one that only ran a command there').toEqual(['k1', 'k8', 'k3']);
    expect(elsewhere([], { selected: ended[0] }).map(({ key }) => key), 'an older one is open').toEqual(['k1', 'k2', 'k3', 'k7']);
    expect(elsewhere([], { selected: ended[1] }).map(({ key }) => key), 'itself is open').toEqual(['k1', 'k3', 'k7']);
    expect(elsewhere([task('two', 2, 10)]).map(({ key }) => key), 'it went on as a task').toEqual(['k1', 'k7']);
    const inMain = (number: number, over = {}) => sessionOf(number, { worktreeId: 'feat-sample-7', folder: '/sample/repo' }, over);
    expect(elsewhere([], { ...read([runs, inMain(9)]), worktrees: monitor.worktrees, sessions: [runs, inMain(9), ...ended, inMain(10, over(7000))] }).map(({ key }) => key), 'beside another agent at work there').toEqual(['k1', 'k9', 'k3', 'k7', 'k10']);
    expect(elsewhere([], { switches: { ...monitor.switches, list: false } }).map(({ key }) => key)).toEqual(['k1']);
  });

  it('lists a task Monitor has not read yet', () => {
    expect(workRowsOf([task('one', 9, 10)], read([]), {}).rows).toEqual([expect.objectContaining({ key: 'one', session: null })]);
  });
});

it('keeps each row where it was under the hand, and a new one last', () => {
  const { rows } = workRowsOf([task('a', 1, 10), task('b', 2, 30), task('c', 3, 20)], read([]), {});
  expect(inHeldOrder(rows, ['a', 'c']).map(({ key }) => key)).toEqual(['a', 'c', 'b']);
});

describe('agentDoingOf', () => {
  const row = (session: Partial<RunningAgent> | null, over: Partial<StartedTask> = {}) =>
    ({ kind: 'task', key: 'a', task: { ...startedTask, ...over }, session: session && { ...sessionOf(1, session), group: 'working' } }) as Extract<WorkRow, { kind: 'task' }>;
  const nothing = new Set<string>();

  it('calls an agent working only once the list of Claude Code names its session', () => {
    expect(agentDoingOf(row({ isListed: false, state: 'working' }), nothing, 'read')).toBe('starts');
    expect(agentDoingOf(row({ isListed: true, state: 'working' }), nothing, 'read')).toBe('works');
    expect(agentDoingOf(row({ isListed: true, state: 'finished' }), nothing, 'read')).toBe('rests');
  });

  it('claims no start where the list is off, is never read or named the session before', () => {
    const unlisted = row({ isListed: false, state: 'working' });
    expect(agentDoingOf(unlisted, nothing, 'off')).toBe('runs');
    expect(agentDoingOf(unlisted, nothing, 'unsupported')).toBe('runs');
    expect(agentDoingOf(unlisted, new Set(['t1']), 'read')).toBe('runs');
  });

  it('hears nothing of an agent 12 seconds after it was opened, however the list is read, and starts it no second time', () => {
    for (const list of ['read', 'noSession', 'notFound', 'pending', 'refused'] as const) {
      const does = agentDoingOf(row(null), nothing, list);
      expect([11_999, 12_000, 60_000].map((nowMs) => seenDoing(does, 0, nowMs)), list).toEqual(['starts', 'unheard', 'unheard']);
    }
    expect(seenDoing('works', 0, 60_000)).toBe('works');
  });
});
