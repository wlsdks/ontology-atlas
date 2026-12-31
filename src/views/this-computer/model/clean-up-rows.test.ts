import { describe, expect, it } from 'vitest';

import type { CleanupItem, CleanupPlan, KeptReason, WhyOutputStays, WorktreeOnDisk, WorktreeRow } from '@/shared/contract/work-status';
import type { PortLine } from '@/widgets/work-monitor';

import { cleanUpRowsOf, mergedKeys, namesApart } from './clean-up-rows';

const GB = 1_000_000_000;
const REPOSITORY = '/Users/probe/shop';

const tree = (id: string, patch: Partial<WorktreeRow> = {}): WorktreeRow => ({
  id, path: `${REPOSITORY}/.claude/worktrees/${id}`, branch: `feat/${id}`, head: 'abc', mainCheckout: false, missing: false, standing: 'ahead', ahead: 1, lastCommitAt: 100, lastCommitAuthor: null, lock: null, agentProcesses: [], ...patch,
});
const MAIN = tree('main', { path: REPOSITORY, branch: 'main', mainCheckout: true, standing: 'base' });
const item = (key: string, branch: string | null, worktree: string | null): CleanupItem => ({ key, branch, sha: 'abc', worktree, place: null, lastCommitAt: null, isWithoutWork: false });
const plan = (remove: CleanupItem[], kept: [CleanupItem, KeptReason][] = []): CleanupPlan => ({ stopId: null, baseBranch: 'main', fetch: 'not-fetched', fetchedAt: null, remove, kept: kept.map(([each, reason]) => ({ item: each, reason })) });
const disk = (worktreeId: string, heldGb: number, cacheGb = 0, outputStays: WhyOutputStays | null = null): WorktreeOnDisk => ({ worktreeId, heldBytes: heldGb * GB, nodeModulesBytes: 0, wholeProfileBytes: cacheGb * GB, stayingOutputBytes: 0, outputStays });
const server = (folder: string, worktreeId: string | null = 'done') => ({ key: folder, folder, worktreeId, ports: [4173], server: { pid: 1 } }) as unknown as PortLine;
const rowsOf = (worktrees: WorktreeRow[], held: WorktreeOnDisk[], of: CleanupPlan, servers: PortLine[] = []) => cleanUpRowsOf({ worktrees, held, plan: of, servers, others: [], readingId: 'shown' });

describe('which group a worktree stands in', () => {
  it('puts each worktree in the first group that fits, the largest first, and joins a plan item by branch or by id', () => {
    const detached = tree('detached', { branch: null });
    const rows = rowsOf([MAIN, tree('small'), tree('large'), detached, tree('cached'), tree('kept')], [disk('main', 5), disk('small', 2, 1), disk('large', 9), disk('detached', 4), disk('cached', 8, 6), disk('kept', 3)],
      plan([item('branch:feat/small', 'feat/small', 'small'), item('branch:feat/large', 'feat/large', 'large'), item('worktree:detached', null, 'detached'), item('branch:old', 'old', null)],
        [[item('listed:0', 'main', 'shop'), { kind: 'main' }], [item('branch:feat/kept', 'feat/kept', 'kept'), { kind: 'uncommitted' }]]));
    expect(rows.merged.map(({ id }) => id)).toEqual(['large', 'detached', 'small']);
    expect(rows.cache.map(({ id }) => id)).toEqual(['cached']);
    expect(rows.kept.map(({ id, line }) => [id, line?.kind === 'word' && line.word])).toEqual([['main', 'main'], ['kept', 'uncommitted']]);
    expect(mergedKeys(rows)).toEqual(new Map([['branch:feat/large', true], ['worktree:detached', true], ['branch:feat/small', true], ['branch:old', false]]));
  });

  it('never calls a worktree merged that the plan does not name', () => {
    const rows = rowsOf([tree('unsaid', { standing: 'merged' })], [disk('unsaid', 9)], plan([]));
    expect(rows.merged).toEqual([]);
    expect(rows.kept[0]!.line).toMatchObject({ word: 'needsLook' });
  });

  it('says of a kept worktree first that it is in use, and those outside with changes stand last', () => {
    const outside = tree('outside', { path: '/Users/probe/elsewhere/outside', lastCommitAt: 900 });
    const rows = rowsOf([MAIN, outside, tree('old'), tree('busy')], [disk('main', 1), disk('outside', 1), disk('old', 1), disk('busy', 1, 0, 'just-used')],
      plan([], [[item('branch:feat/outside', 'feat/outside', 'outside'), { kind: 'uncommitted' }], [item('branch:feat/busy', 'feat/busy', 'busy'), { kind: 'not-seen-in-base' }]]));
    expect(rows.kept.map(({ id }) => id)).toEqual(['busy', 'main', 'old', 'outside']);
    expect(rows.kept[0]!.line).toMatchObject({ word: 'justUsed' });
  });

  it('says of a build cache that could not be judged so, and nothing of one too small', () => {
    const rows = rowsOf([MAIN, tree('unjudged'), tree('little')], [disk('main', 5, 0, 'untold'), disk('unjudged', 9, 0, 'untold'), disk('little', 1, 0, 'too-small')],
      plan([], [[item('listed:0', 'main', 'shop'), { kind: 'main' }], [item('branch:feat/unjudged', 'feat/unjudged', 'unjudged'), { kind: 'not-seen-in-base' }], [item('branch:feat/little', 'feat/little', 'little'), { kind: 'not-seen-in-base' }]]));
    expect(rows.kept.map(({ id, line }) => [id, line?.kind === 'word' && line.word])).toEqual([['main', 'untold'], ['unjudged', 'untold'], ['little', 'notSeenInBase']]);
  });

  it('takes a worktree outside the repository like any other, and says why one stays', () => {
    const away = (id: string) => tree(id, { path: `/Users/probe/elsewhere/${id}` });
    const rows = rowsOf([MAIN, away('gone'), away('task')], [disk('gone', 9), disk('task', 9, 8)],
      plan([item('branch:feat/gone', 'feat/gone', 'gone')], [[item('branch:feat/task', 'feat/task', 'task'), { kind: 'task' }]]));
    expect(rows.merged.map(({ id }) => id)).toEqual(['gone']);
    expect(rows.cache[0]!.line).toEqual({ kind: 'word', word: 'task', reason: { kind: 'task' } });
  });

  it('never says of one that goes without work that it was merged', () => {
    const rows = rowsOf([MAIN, tree('second')], [disk('second', 9)], plan([{ ...item('branch:feat/second', 'feat/second', 'second'), isWithoutWork: true }]));
    expect(rows.merged[0]!.line).toMatchObject({ word: 'noWork' });
  });

  it('parts what a worktree holds, with the build cache that stays apart from what goes', () => {
    const held = { ...disk('cached', 20, 6), nodeModulesBytes: 3 * GB, stayingOutputBytes: 4 * GB };
    expect(rowsOf([tree('cached')], [held], plan([])).cache[0]).toMatchObject({ bytes: 6 * GB, parts: { cacheBytes: 6 * GB, stayingCacheBytes: 4 * GB, nodeModulesBytes: 3 * GB, restBytes: 7 * GB } });
  });
});

describe('what a worktree says beside a build cache that goes', () => {
  const NONE = { paths: [], more: 0 };
  const lineBeside = (reason: KeptReason) => rowsOf([MAIN, tree('done', { standing: 'merged' })], [disk('done', 9, 8)], plan([], [[item('branch:feat/done', 'feat/done', 'done'), reason]])).cache[0]!.line;

  it.each<[KeptReason, string]>([
    [{ kind: 'files', ...NONE }, 'files'], [{ kind: 'filtered', ...NONE }, 'terminalOnly'], [{ kind: 'put-back' }, 'putBack'], [{ kind: 'unchecked' }, 'needsLook'], [{ kind: 'commits-in-log-only' }, 'commitsInLogOnly'],
  ])('is why its folder stays: %o', (reason, word) => {
    expect(lineBeside(reason)).toEqual({ kind: 'word', word, reason });
  });

  it.each(['agent', 'terminal', 'program'] as const)('is nothing of the %s at work there', (kind) => {
    expect(lineBeside({ kind })).toBeNull();
  });
});

describe('the server that keeps a merged worktree', () => {
  const merged = tree('done', { standing: 'merged' });
  const held = [disk('done', 9, 8)];
  const kept = (kind: 'program' | 'terminal') => plan([], [[item('branch:feat/done', 'feat/done', 'done'), { kind }]]);

  it('is offered where it is the one thing that does', () => {
    expect(rowsOf([MAIN, merged], held, kept('program'), [server('done/web')]).cache[0]).toMatchObject({ server: { key: 'done/web' }, line: { kind: 'server' } });
  });

  it('is offered beside a server of another folder of that name', () => {
    const other = tree('other', { path: '/Users/probe/elsewhere/done' });
    expect(rowsOf([MAIN, merged, other], held, kept('program'), [server('elsewhere/done', 'other'), server('done')]).cache[0]).toMatchObject({ server: { key: 'done' } });
  });

  it.each([
    ['a terminal keeps it', [MAIN, merged], kept('terminal'), [server('done')]],
    ['it is not merged', [MAIN, tree('done')], kept('program'), [server('done')]],
    ['two servers run there', [MAIN, merged], kept('program'), [server('done'), server('done/web')]],
    ['the one of its folder name runs in another project', [MAIN, merged], kept('program'), [server('done', null)]],
  ])('is not offered when %s', (_, worktrees, of, servers) => {
    expect(rowsOf(worktrees, held, of, servers).cache[0]!.server).toBeNull();
  });
});

it('tells two folders of one name apart by the folders above them', () => {
  expect(namesApart(['/a/one/source', '/a/two/source', '/a/search'])).toEqual(['one/source', 'two/source', 'search']);
});
