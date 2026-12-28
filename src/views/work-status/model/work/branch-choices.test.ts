import { describe, expect, it } from 'vitest';

import type { ListedRefs, LocalBranch, RemoteBranch } from '@/shared/contract/git-history';
import type { WorktreeRow } from '@/shared/contract/work-status';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { branchChoicesOf, branchesNamed, branchOffered, canBeChosen } from './branch-choices';

const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T09:00:00Z`;
const local = (name: string, day: number, more: Partial<LocalBranch> = {}): LocalBranch => ({ name, hash: name, subject: `about ${name}`, committedAt: at(day), upstream: null, isCurrent: false, openIn: null, openInWorktreeId: null, ...more });
const remote = (name: string, day: number): RemoteBranch => ({ name, hash: name, subject: `about ${name}`, committedAt: at(day) });
const inTree = (folder: string) => ({ openIn: folder, openInWorktreeId: folder.split('/').at(-1)! });
const refsOf = (branches: LocalBranch[], remotes: ListedRefs['remotes'] = [], worktrees: ListedRefs['worktrees'] = []) => ({ branches, remotes, worktrees }) as unknown as ListedRefs;
const alone = { tasks: [], waiting: new Set<string>(), worktrees: [] };
const treeWith = (path: string, standsHere: boolean) => ({ id: path.split('/').at(-1)!, path, agentProcesses: [{ pid: 7, tool: 'claudeCode', startedAt: 1, standsHere, terminal: null }] }) as unknown as WorktreeRow;

describe('the branches a worktree can start on', () => {
  it('lists them by their last commit, and one that is here and on origin once', () => {
    const choices = branchChoicesOf(refsOf([local('old', 1), local('login', 5)], [{ name: 'origin', branches: [remote('login', 6), remote('pay', 3)], leftOut: 0 }]), alone);
    expect(choices.map(({ reference }) => reference)).toEqual(['refs/heads/login', 'refs/remotes/origin/pay', 'refs/heads/old']);
    expect(choices.map((choice) => choice.remote)).toEqual([null, 'origin', null]);
  });

  it('says how far a branch is from the one it follows, and nothing where Git did not count', () => {
    const [behind, uncounted] = branchChoicesOf(refsOf([
      local('login', 5, { upstream: { kind: 'held', name: 'origin/login', apart: { ahead: 0, behind: 4 } } }),
      local('pay', 4, { upstream: { kind: 'held', name: 'origin/pay', apart: null } }),
    ]), alone);
    expect(behind!.apart).toEqual({ from: 'origin', ahead: 0, behind: 4 });
    expect(uncounted!.apart).toBeNull();
  });

  it('tells a free worktree, one with a task and one where an agent of another program works', () => {
    const task = { ...startedTask, id: 'a', folder: '/shop-login' };
    const branches = [local('login', 9, inTree('/shop-login')), local('pay', 8, inTree('/shop-pay')), local('mail', 7, inTree('/shop-mail')), local('ran', 6, inTree('/shop-ran'))];
    const beside = { tasks: [task], waiting: new Set<string>(), worktrees: [treeWith('/shop-login', true), treeWith('/shop-pay', true), treeWith('/shop-ran', false)] };
    expect(branchChoicesOf(refsOf(branches), beside).map(({ stand }) => stand)).toEqual([
      { is: 'worktree', folder: '/shop-mail' },
      { is: 'worktree', folder: '/shop-ran' },
      { is: 'task', task: 'a', agent: 'runs' },
      { is: 'outside', folder: '/shop-pay', worktree: 'shop-pay' },
    ]);
    const [, , waits] = branchChoicesOf(refsOf(branches), { ...beside, waiting: new Set(['a']) });
    expect(waits!.stand).toMatchObject({ agent: 'waits' });
    const [, , rests] = branchChoicesOf(refsOf(branches), { ...beside, tasks: [{ ...task, terminals: [] }] });
    expect(rests!.stand).toMatchObject({ agent: 'rests' });
  });

  it('lets nobody choose the open branch, the main checkout’s, or one whose worktree is gone', () => {
    const gone = { id: 'gone', path: '/shop-gone', folderName: 'shop-gone', branch: 'lost', hash: null, isThis: false, isMissing: true };
    const choices = branchChoicesOf(refsOf([local('here', 9, { isCurrent: true }), local('main', 8, { openIn: '/shop', openInWorktreeId: 'main' }), local('lost', 7, inTree('/shop-gone')), local('login', 1)], [], [gone]), alone);
    expect(choices.filter(canBeChosen).map(({ name }) => name)).toEqual(['login']);
  });

  it('lists first what a new worktree can be made of, here or on the remote, and last what no press can use', () => {
    const choices = branchChoicesOf(refsOf([local('here', 9, { isCurrent: true }), local('login', 8, inTree('/shop-login')), local('mail', 7, inTree('/shop-mail')), local('pay', 5)], [{ name: 'origin', branches: [remote('new', 6)], leftOut: 0 }]), { ...alone, worktrees: [treeWith('/shop-login', true)] });
    expect(choices.map(({ name }) => name)).toEqual(['new', 'pay', 'mail', 'login', 'here']);
  });

  it('offers first the newest branch here that has no worktree', () => {
    const choices = branchChoicesOf(refsOf([local('login', 9, inTree('/shop-login')), local('mail', 7, inTree('/shop-mail')), local('pay', 5)], [{ name: 'origin', branches: [remote('new', 8)], leftOut: 0 }]), { ...alone, worktrees: [treeWith('/shop-login', true)] });
    expect(branchOffered(choices)?.name).toBe('pay');
    expect(branchOffered([])).toBeNull();
  });

  it('finds a branch by any part of its name, whatever the case', () => {
    const choices = branchChoicesOf(refsOf([local('fix/Coupon', 2), local('pay', 1)]), alone);
    expect(branchesNamed(choices, ' coup').map(({ name }) => name)).toEqual(['fix/Coupon']);
  });
});
