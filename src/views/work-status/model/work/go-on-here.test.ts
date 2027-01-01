import { expect, it, vi } from 'vitest';

import type { WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import { goesOnHereOf } from '@/widgets/work-monitor';
import { sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { goOnHere, type pressGoOn } from './go-on-here';

type Answer = Awaited<ReturnType<typeof pressGoOn>>;
const pressing = (answer: Answer) => vi.fn(async (_pid: number, _repository: string, _task: string) => answer);

const { agent } = sessionOf(1);
const beside = { id: agent.worktreeId, mainCheckout: false, missing: false, branch: 'feat/sample-1' } as WorktreeRow;

it('names the program of a session that can go on here, also after it ended', () => {
  expect(goesOnHereOf({ ...agent, pid: null }, [beside], true)).toEqual({ pid: 301, in: 'worktree' });
});

it.each([
  ['Codex, whose conversation no list names', { tool: 'codex' as const }, [beside], true],
  ['one that only ran a command here', { isVisitor: true }, [beside], true],
  ['a worktree that is gone', {}, [{ ...beside, missing: true }], true],
  ['a list that is switched off', {}, [beside], false],
])('offers nothing for %s', (_, patch, worktrees, isListRead) => {
  expect(goesOnHereOf({ ...agent, ...patch }, worktrees, isListRead)).toBeNull();
});

it('tells that a worktree on no branch gets one, and that the own folder gets a terminal', () => {
  const inOf = (patch: Partial<WorktreeRow>) => goesOnHereOf(agent, [{ ...beside, ...patch }], true)?.in;
  expect(inOf({ branch: null })).toBe('worktreeWithoutBranch');
  expect(inOf({ mainCheckout: true })).toBe('ownFolder');
});

/** A desk whose list holds the task once it is read after the press, or never. */
const deskOf = (press: ReturnType<typeof pressing>, isListed: boolean) => {
  let tasks: { id: string }[] | null = null;
  return {
    read: () => ({ tasks }),
    refresh: async () => void (tasks = isListed ? [{ id: press.mock.calls[0]![2] }] : []),
  };
};
const runs = { code: 'ended-session-runs', class: 'not-now', retry: { kind: 'never' }, requestId: 'r' } as const;

it('opens the task that the list tells of, also where the answer of the press was lost', async () => {
  const press = pressing({ kind: 'unknown' });
  expect(await goOnHere(301, '/code/shop', deskOf(press, true), press)).toEqual({ is: 'task', task: press.mock.calls[0]![2] });
  expect(press.mock.calls.map(([pid, repository]) => [pid, repository])).toEqual([[301, '/code/shop']]);
});

it('tells the terminal of the own folder, in which no task stands', async () => {
  const did = { kind: 'in-own-folder', folder: '/code/shop', terminal: 't9' } as const;
  const press = pressing({ kind: 'ok', value: [{ kind: 'done', did }] });
  expect(await goOnHere(301, '/code/shop', deskOf(press, false), press)).toEqual({ is: 'ownFolder', folder: '/code/shop', terminal: 't9' });
});

it.each<[Answer, object]>([
  [{ kind: 'failed', failure: runs }, { is: 'failed', failure: runs }],
  [{ kind: 'ok', value: [{ kind: 'not-done', failure: runs }] }, { is: 'failed', failure: runs }],
  [{ kind: 'ok', value: [{ kind: 'unknown' }] }, { is: 'unknown' }],
  [{ kind: 'unknown' }, { is: 'unknown' }],
])('says why no task stands there: %j', async (answer, said) => {
  const press = pressing(answer);
  expect(await goOnHere(301, '/code/shop', deskOf(press, false), press)).toEqual(said);
});
