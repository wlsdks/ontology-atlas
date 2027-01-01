import { describe, expect, it } from 'vitest';

import type { ChangedFile, WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import { FIXTURE_NOW_MS, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import type { ListRow } from '@/widgets/work-monitor';

import { boardOf, inHeldPlaces, type BoardAgent } from './board-lines';

const NOW = FIXTURE_NOW_MS;
const MINUTE = 60_000;

const treeOf = (number: number, patch: Partial<WorktreeRow> = {}): WorktreeRow => ({
  id: `feat-sample-${number}`, path: `/sample/repo/.claude/worktrees/feat-sample-${number}`, branch: `feat/sample-${number}`, head: 'abc1234', mainCheckout: false, missing: false,
  standing: 'noCommits', ahead: 0, lastCommitAt: null, lastCommitAuthor: null, lock: null, agentProcesses: [], ...patch,
});
const file = (path: string, minutesAgo = 1): ChangedFile => ({ path, changedAt: (NOW - minutesAgo * MINUTE) / 1000, isNew: false });
const activityOf = (files: ChangedFile[] = [], patch: Partial<WorktreeActivity> = {}) =>
  ({ uncommitted: files.length, files, removedFiles: [], commits: [], committedFiles: [], committedCount: 0, onBase: false, unpushed: 0, behind: 0, inBase: false, ...patch }) as unknown as WorktreeActivity;
const agentOf = (number: number, patch: Partial<RunningAgent> = {}, board: Partial<BoardAgent> = {}): BoardAgent => {
  const session = { ...sessionOf(number, patch), group: 'working' } as ListRow;
  return { row: { kind: 'session', key: session.key, session }, name: session.name, waits: null, goesOn: true, doing: 'works', hasFailed: false, changedFiles: null, left: null, ...board };
};
const step = (startedAgoMs: number, endedAgoMs: number | null) =>
  ({ tool: 'Edit', line: { words: ['a.ts'], kind: null, full: null, description: null, scriptLines: null }, startedAtMs: NOW - startedAgoMs, endedAtMs: endedAgoMs === null ? null : NOW - endedAgoMs, failed: false });

const boardWith = (read: { agents?: BoardAgent[]; worktrees?: WorktreeRow[]; activity?: Record<string, WorktreeActivity>; hasNoBase?: boolean }) =>
  boardOf({ agents: read.agents ?? [], worktrees: read.worktrees ?? [], activity: new Map(Object.entries(read.activity ?? {})), pulse: null, hasNoBase: read.hasNoBase ?? false, hasRemote: true, nowMs: NOW });
const shape = (read: Parameters<typeof boardWith>[0]) => Object.fromEntries(boardWith(read).map(({ key, lines }) => [key, lines.map(({ name, now }) => `${name}: ${now.is}`)]));

describe('boardOf', () => {
  it('puts who waits longest first, and one line for a worktree nobody works in', () => {
    expect(shape({
      agents: [agentOf(1, {}, { waits: { sinceMs: NOW - MINUTE } }), agentOf(2, {}, { waits: { sinceMs: NOW - 4 * MINUTE } }), agentOf(3, {}, { waits: { sinceMs: null } })],
      worktrees: [treeOf(1), treeOf(2), treeOf(3), treeOf(4, { standing: 'ahead', ahead: 2 }), treeOf(5, { standing: 'merged' }), treeOf(6)],
      activity: { 'feat-sample-4': activityOf(), 'feat-sample-5': activityOf(), 'feat-sample-6': activityOf() },
    })).toEqual({
      asks: ['Sample session 2: waits', 'Sample session 1: waits', 'Sample session 3: waits'],
      left: ['feat/sample-4: left'],
      unchanged: ['feat/sample-6: nothing'],
      merged: ['feat/sample-5: merged'],
    });
  });

  it('says an agent stands still once its newest step is old, and what it does while it is not', () => {
    const lately = agentOf(1, { recent: [step(30_000, null)] as RunningAgent['recent'] });
    const old = agentOf(2, { recent: [step(15 * MINUTE, 14 * MINUTE)] as RunningAgent['recent'] });
    const between = agentOf(3, { recent: [step(90_000, 60_000)] as RunningAgent['recent'] });
    const [works] = boardWith({ agents: [lately, old, between] });
    expect(works!.lines.map(({ name, now }) => [name, now])).toEqual([
      ['Sample session 2', { is: 'still', sinceMs: NOW - 14 * MINUTE }],
      ['Sample session 1', { is: 'does', does: 'edits' }],
      ['Sample session 3', { is: 'thinks' }],
    ]);
  });

  it('puts two at work on one file next to each other and names every other, also one that finished with the file uncommitted', () => {
    const files = [file('src/a.ts'), file('src/own.ts')];
    const read = { agents: [agentOf(1), agentOf(2), agentOf(3), agentOf(4, {}, { goesOn: false })], worktrees: [1, 2, 3, 4].map((number) => treeOf(number)), activity: { 'feat-sample-2': activityOf([file('src/b.ts')]), 'feat-sample-1': activityOf(files), 'feat-sample-3': activityOf([file('src/a.ts', 2)]), 'feat-sample-4': activityOf([file('src/a.ts')]) } };
    const [works, left] = boardWith(read);
    expect(works!.lines.map(({ key }) => key)).toEqual(['k1', 'k3', 'k2']);
    expect(works!.lines[0]!.meets).toEqual([
      { key: 'k3', name: 'Sample session 3', files: [{ path: 'src/a.ts', mineAtMs: NOW - MINUTE, theirsAtMs: NOW - 2 * MINUTE }] },
      { key: 'k4', name: 'Sample session 4', files: [{ path: 'src/a.ts', mineAtMs: NOW - MINUTE, theirsAtMs: NOW - MINUTE }] },
    ]);
    expect(works!.lines[0]!.now).toEqual({ is: 'meets', path: 'src/a.ts', at: { is: 'works' } });
    expect(left!.lines[0]).toMatchObject({ now: { is: 'left', files: 1 }, meets: [{ key: 'k1' }, { key: 'k3' }] });
  });

  it('takes a long command for work while it uses the processor, and for standing still once it does not', () => {
    const open = step(12 * MINUTE, null);
    const running = agentOf(1, { recent: [open] as RunningAgent['recent'] });
    const line = { kind: 'step', step: open, sinceMs: open.startedAtMs, tookMs: null, noCpuSinceMs: NOW - 7 * MINUTE } as unknown as RunningAgent['line'];
    const [works] = boardWith({ agents: [running, agentOf(2, { recent: [open], line } as Partial<RunningAgent>)] });
    expect(works!.lines.map(({ name, now }) => [name, now])).toEqual([['Sample session 2', { is: 'still', sinceMs: NOW - 7 * MINUTE }], ['Sample session 1', { is: 'does', does: 'edits' }]]);
  });

  it('never hides that one stands still behind a file it shares', () => {
    const still = agentOf(1, { recent: [step(26 * MINUTE, 25 * MINUTE)] as RunningAgent['recent'] });
    const [works] = boardWith({ agents: [still, agentOf(2)], worktrees: [treeOf(1), treeOf(2)], activity: { 'feat-sample-1': activityOf([file('a.ts', 25)]), 'feat-sample-2': activityOf([file('a.ts')]) } });
    expect(works!.lines[0]).toMatchObject({ key: 'k1', now: { is: 'still' }, meets: [{ key: 'k2' }] });
  });

  it('keeps that a waiting one waits, though it writes a file of another', () => {
    const [asks] = boardWith({ agents: [agentOf(1, {}, { waits: { sinceMs: NOW } }), agentOf(2)], worktrees: [treeOf(1), treeOf(2)], activity: { 'feat-sample-1': activityOf([file('a.ts')]), 'feat-sample-2': activityOf([file('a.ts')]) } });
    expect(asks!.lines[0]).toMatchObject({ now: { is: 'waits' }, meets: [{ key: 'k2' }] });
  });

  it('forgets a meeting once one of the two wrote it over an hour ago', () => {
    const [works] = boardWith({ agents: [agentOf(1), agentOf(2)], worktrees: [treeOf(1), treeOf(2)], activity: { 'feat-sample-1': activityOf([file('a.ts', 61)]), 'feat-sample-2': activityOf([file('a.ts')]) } });
    expect(works!.lines.map(({ meets }) => meets)).toEqual([[], []]);
  });

  it('leaves the project\'s own folder out unless it holds work, and calls no unread worktree unchanged', () => {
    const main = treeOf(9, { mainCheckout: true, standing: 'base', branch: 'main' });
    expect(shape({ worktrees: [main, treeOf(1)], activity: { 'feat-sample-9': activityOf(), 'feat-sample-1': activityOf([], { uncommitted: null }) } })).toEqual({ left: ['feat/sample-1: unread'] });
    expect(shape({ worktrees: [main], activity: { 'feat-sample-9': activityOf([file('a.ts')]) } })).toEqual({ onBase: ['main: left'] });
  });

  it('says that a worktree has nothing to be compared with only where Git named no base', () => {
    const read = { worktrees: [treeOf(1, { standing: 'unknown', ahead: null })], activity: { 'feat-sample-1': activityOf() } };
    expect(shape({ ...read, hasNoBase: true })).toEqual({ left: ['feat/sample-1: noBase'] });
    expect(shape({ ...read, hasNoBase: false })).toEqual({ left: ['feat/sample-1: unread'] });
    expect(shape({ ...read, activity: { 'feat-sample-1': activityOf([], { uncommitted: null }) }, hasNoBase: true })).toEqual({ left: ['feat/sample-1: unread'] });
  });

  it('calls no task of another project unchanged before its files were counted', () => {
    const rests = (changedFiles: number | null) => shape({ agents: [agentOf(1, {}, { goesOn: false, changedFiles })] });
    expect(rests(null)).toEqual({ left: ['Sample session 1: unread'] });
    expect(rests(0)).toEqual({ unchanged: ['Sample session 1: nothing'] });
  });

  it('says of a task of another project what the list says is left', () => {
    const rests = (left: BoardAgent['left']) => boardWith({ agents: [agentOf(1, {}, { goesOn: false, left })] }).map(({ key, lines }) => [key, lines[0]!.now]);
    expect(rests({ is: 'pushed', count: 1 })).toEqual([['left', { is: 'left', commits: 1, files: 0, isPushed: true }]]);
    expect(rests({ is: 'here', count: 2 })).toEqual([['left', { is: 'left', commits: 2, files: 0, isPushed: false }]]);
    expect(rests({ is: 'uncommitted', count: 3 })).toEqual([['left', { is: 'left', commits: 0, files: 3, isPushed: null }]]);
    expect(rests({ is: 'merged' })).toEqual([['merged', { is: 'merged' }]]);
    expect(rests({ is: 'unchanged' })).toEqual([['unchanged', { is: 'nothing' }]]);
  });

  it('tells that a session\'s subagent works in a worktree of nobody else', () => {
    expect(shape({ agents: [agentOf(1, { worktreeIds: ['feat-sample-1', 'feat-sample-2'] })], worktrees: [treeOf(1), treeOf(2)] })).toEqual({ works: ['Sample session 1: works', 'feat/sample-2: subagentOf'] });
  });

  it('calls a branch merged that stands in the base with other commits, unless files are left in it', () => {
    const squashed = treeOf(1, { standing: 'ahead', ahead: 3 });
    expect(shape({ worktrees: [squashed], activity: { 'feat-sample-1': activityOf([], { inBase: true }) } })).toEqual({ merged: ['feat/sample-1: merged'] });
    expect(boardWith({ worktrees: [squashed], activity: { 'feat-sample-1': activityOf([file('a.ts')], { inBase: true }) } })[0]!.lines[0]!.now).toEqual({ is: 'left', commits: 0, files: 1, isPushed: true });
  });
});

describe('inHeldPlaces', () => {
  it('keeps every line where the hand found it, says what is true of it now, and puts a new one last', () => {
    const before = boardWith({ agents: [agentOf(1), agentOf(2)] });
    const places = before.map(({ key, lines }) => ({ key, lines: lines.map((line) => line.key) }));
    const after = boardWith({ agents: [agentOf(3), agentOf(2, {}, { waits: { sinceMs: NOW } }), agentOf(1, {}, { hasFailed: true })] });
    expect(after.map(({ key }) => key)).toEqual(['asks', 'failed', 'works']);
    const held = inHeldPlaces(after, places);
    expect(held.map(({ key, lines }) => [key, lines.map(({ name, now }) => `${name}: ${now.is}`)])).toEqual([
      ['works', ['Sample session 1: failed', 'Sample session 2: waits', 'Sample session 3: works']],
    ]);
  });

  it('lets a line go that ended meanwhile', () => {
    const places = [{ key: 'works' as const, lines: ['gone'] }];
    expect(inHeldPlaces(boardWith({}), places)).toEqual([]);
  });
});
