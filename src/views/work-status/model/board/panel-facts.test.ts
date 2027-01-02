import { describe, expect, it } from 'vitest';

import type { StepKind, TrailStep } from '@/shared/contract/work-status';
import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import type { ListRow } from '@/widgets/work-monitor';
import { FIXTURE_NOW_MS, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import type { BoardLine } from './board-lines';
import { changedFilesOf, changedFoldersOf } from './changed-folders';
import { BARS, hourBarsOf } from './hour-bars';
import { WORK_STEPS, workStepsOf } from './work-steps';
import { workStoryOf } from './work-story';

const NOW = FIXTURE_NOW_MS;
const MINUTE = 60_000;
const activityOf = (patch: Partial<WorktreeActivity> = {}) => ({ uncommitted: 0, unpushed: 0, onBase: false, files: [], removedFiles: [], committedFiles: [], commits: [], ...patch }) as unknown as WorktreeActivity;
const lineOf = (worktree: Partial<WorktreeRow>, patch: Partial<BoardLine> = {}): BoardLine =>
  ({ key: 'k1', group: 'works', name: 'One', now: { is: 'works' }, agent: null, worktree: { missing: false, standing: 'ahead', ahead: 1, ...worktree } as WorktreeRow, meets: [], talks: [], counts: 'steps', hour: [], sinceMs: null, ...patch });
const isAt = (line: BoardLine, activity: WorktreeActivity | undefined, hasRemote = true) => {
  const steps = workStepsOf(line, activity, hasRemote);
  return steps && (WORK_STEPS.find((step) => steps[step] === 'now') ?? 'over');
};

describe('workStepsOf', () => {
  it('follows the work from its first change to the merge', () => {
    expect(isAt(lineOf({ standing: 'noCommits', ahead: 0 }), activityOf())).toBe('change');
    expect(isAt(lineOf({}), activityOf({ uncommitted: 2, unpushed: 1 }))).toBe('change');
    expect(isAt(lineOf({}), activityOf({ unpushed: 1 }))).toBe('push');
    expect(isAt(lineOf({}), activityOf())).toBe('merge');
    expect(isAt(lineOf({ standing: 'merged', ahead: 0 }, { group: 'merged' }), activityOf())).toBe('over');
  });

  it('goes from the change to the merge where no remote is set', () => {
    expect(isAt(lineOf({}), activityOf({ unpushed: 1 }), false)).toBe('merge');
    expect(Object.keys(workStepsOf(lineOf({}), activityOf({ unpushed: 1 }), false)!)).toEqual(['start', 'change', 'merge']);
  });

  it('stands at the push an agent asks for, whatever files are left', () => {
    const session = { ...sessionOf(1, { ask: { kind: 'outside', push: { count: 1, remote: 'origin' } } as never }), group: 'needsYou' } as ListRow;
    const agent = { row: { kind: 'session', key: 'k1', session }, name: 'One', waits: { sinceMs: NOW }, goesOn: true, doing: 'works', hasFailed: false, changedFiles: null, left: null } as const;
    expect(isAt(lineOf({}, { agent }), activityOf({ uncommitted: 3, unpushed: 1 }))).toBe('push');
  });

  it('has no way to tell of on the base itself, or before Git was read', () => {
    expect(isAt(lineOf({ standing: 'base' }), activityOf())).toBeNull();
    expect(isAt(lineOf({}), undefined)).toBeNull();
  });
});

describe('hourBarsOf', () => {
  it('draws the same work as high in every row, and no bar before the agent came', () => {
    const bars = hourBarsOf([{ atMs: NOW - 10 * MINUTE, count: 6 }, { atMs: NOW, count: 500 }], NOW, { fromMs: NOW - 20 * MINUTE, toMs: NOW });
    expect(bars).toHaveLength(BARS);
    expect(bars.filter((bar) => bar === null)).toHaveLength(BARS - 11);
    expect(bars.at(-6)).toBe(0.5);
    expect(bars.at(-1)).toBe(1);
  });

  it('ends with the last thing that happened where nobody works, and is empty where nothing was seen', () => {
    expect(hourBarsOf([{ atMs: NOW - 30 * MINUTE, count: 1 }], NOW, { fromMs: null, toMs: null }).filter((bar) => bar !== null)).toHaveLength(1);
    expect(hourBarsOf([], NOW, { fromMs: null, toMs: null }).every((bar) => bar === null)).toBe(true);
  });
});

it('counts each changed file once, in its folder past the top `src`', () => {
  const paths = changedFilesOf(activityOf({ files: [{ path: 'src/views/git/a.ts', changedAt: 1, isNew: false }], removedFiles: ['src/views/git/ui/b.ts'], committedFiles: ['src/views/git/a.ts', 'README.md', 'docs/x/y/z.md'] })).map(({ path }) => path);
  expect(changedFoldersOf(paths)).toEqual([{ name: 'views/git', files: 2 }, { name: '', files: 1 }, { name: 'docs/x', files: 1 }]);
});

describe('workStoryOf', () => {
  const stepOf = (minutesAgo: number, words: string[], kind: StepKind | null = null, failed = false): TrailStep =>
    ({ seq: -minutesAgo, tool: 'Bash', line: { words, kind, description: null, scriptLines: null }, startedAtMs: NOW - minutesAgo * MINUTE - 1000, endedAtMs: NOW - minutesAgo * MINUTE, failed, behind: null, endIsProof: false });

  it('tells commits, tests, pushes, subagents and the start, newest first, the same one after another once', () => {
    const session = { ...sessionOf(1, { startedAtMs: NOW - 41 * MINUTE, allSubagents: [{ startedAtMs: NOW - 20 * MINUTE, task: 'Check the rules' }] as never }), group: 'working' } as ListRow;
    const line = lineOf({}, { agent: { row: { kind: 'session', key: 'k1', session }, name: 'One', waits: null, goesOn: true, doing: 'works', hasFailed: false, changedFiles: null, left: null } });
    const steps = [stepOf(9, ['vitest'], 'test', true), stepOf(8, ['vitest'], 'test', true), stepOf(7, ['ls']), stepOf(6, ['vitest'], 'test'), stepOf(1, ['git', 'push', '-u', 'origin', 'x']), { ...stepOf(0, ['vitest'], 'test'), endedAtMs: null }];
    const story = workStoryOf(line, activityOf({ commits: [{ hash: 'a1', subject: 'feat: one', at: (NOW - 4 * MINUTE) / 1000 }] }), steps);
    expect(story.map(({ is, atMs }) => [is, (NOW - atMs) / MINUTE])).toEqual([['pushed', 1], ['commit', 4], ['tested', 6], ['tested', 8], ['handedOn', 20], ['started', 41]]);
    expect(story[3]).toMatchObject({ hasFailed: true, times: 2 });
  });

  it('tells the last steps too where little else happened, alike ones with nothing between as one, without the one shown above', () => {
    const session = { ...sessionOf(1, { startedAtMs: NOW - 41 * MINUTE }), group: 'working' } as ListRow;
    const line = lineOf({}, { agent: { row: { kind: 'session', key: 'k1', session }, name: 'One', waits: null, goesOn: true, doing: 'works', hasFailed: false, changedFiles: null, left: null } });
    const steps = [stepOf(9, ['cat', 'b']), stepOf(8, ['vitest'], 'test'), stepOf(6, ['cat', 'a']), stepOf(5, ['ls']), stepOf(4, ['cat', 'a']), stepOf(3, ['node', 'x.mjs']), stepOf(1, ['ls'])];
    const story = workStoryOf(line, activityOf(), steps, steps[6]!.startedAtMs);
    expect(story.map((event) => [event.is, 'others' in event ? event.others : null, (NOW - event.atMs) / MINUTE])).toEqual([['did', 0, 3], ['did', 1, 4], ['tested', null, 8], ['did', 0, 9], ['started', null, 41]]);
  });

  it('tells no commit of the base as the work of whoever stands on it, and no push that failed', () => {
    expect(workStoryOf(lineOf({ standing: 'base' }), activityOf({ onBase: true, commits: [{ hash: 'a1', subject: 'x', at: 1 }] }), [stepOf(1, ['git', 'push'], null, true)])).toEqual([]);
  });
});
