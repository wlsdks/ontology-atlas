import { cleanup, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../messages/en.json';
import type { CleanupItem, CleanupKept, CleanupPlan, CleanupRemoved } from '@/shared/contract/work-status';
import { IDLE_CLEANUP, applyPutBack, applyRemoval, keptGroups, remainingMinutes, rowsOf, type CleanupState } from '../model/cleanup-run';
import { CleanupDialog } from './CleanupDialog';

const item = (index: number, worktree = true): CleanupItem => ({
  key: `branch:feat/slice-${index}`,
  branch: `feat/slice-${index}`,
  sha: `${index}`.padStart(2, '0') + 'abcdef0123456789',
  worktree: worktree ? `feat-slice-${index}` : null,
  place: worktree ? `.claude/worktrees/feat-slice-${index}` : null,
  lastCommitAt: '2025-12-17T19:33:20Z',
  isWithoutWork: false,
});

const kept: CleanupKept[] = [
  { item: { ...item(20), key: 'branch:feat/lens-a', branch: 'feat/lens-a' }, reason: { kind: 'in-other', branch: 'integration/lens' } },
  { item: { ...item(21), key: 'branch:feat/lens-b', branch: 'feat/lens-b' }, reason: { kind: 'in-other', branch: 'integration/lens' } },
  { item: { ...item(22), key: 'branch:feat/shell', branch: 'feat/shell' }, reason: { kind: 'terminal' } },
  { item: { ...item(23), key: 'branch:feat/notes', branch: 'feat/notes' }, reason: { kind: 'files', paths: ['notes'], more: 0 } },
];

const plan = (count: number, fetch: CleanupPlan['fetch'] = 'fetched', fetchedAt: string | null = '2026-12-20T07:40:00Z'): CleanupPlan => ({
  stopId: 'stop',
  baseBranch: 'main',
  fetch,
  fetchedAt,
  remove: Array.from({ length: count }, (_, index) => item(index, index !== count - 1)),
  kept,
});

const gone = (freed: Partial<CleanupRemoved> = {}) => ({ kind: 'done', did: { left: 'nothing', freeBeforeBytes: null, freeAfterBytes: null, ...freed } }) as const;
const notDone = <Code extends string>(code: Code) => ({ kind: 'not-done', failure: { code, class: 'changed', retry: { kind: 'never' } } }) as const;

const actions = { onConfirm: vi.fn(), onHide: vi.fn(), onPutBack: vi.fn(), onClose: vi.fn() };

function show(state: CleanupState) {
  render(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <CleanupDialog state={state} actions={actions} />
    </IntlProvider>,
  );
  return screen.queryByTestId('work-status-cleanup-dialog')!;
}

/** Eleven planned, the first three removed one minute each, the fourth removing. */
function removingThreeOfEleven(): CleanupState {
  const planned = plan(11);
  let state: CleanupState = { ...IDLE_CLEANUP, phase: 'removing', open: true, plan: planned, rows: rowsOf(planned) };
  for (let index = 0; index < 3; index += 1) {
    state = applyRemoval(state, { n: index, became: null }, index * 60_000);
    state = applyRemoval(state, { n: index, became: gone() }, (index + 1) * 60_000);
  }
  return applyRemoval(state, { n: 3, became: null }, 180_000);
}

describe('CleanupDialog', () => {
  it('fetching says it checks origin and offers Hide', () => {
    const dialog = show({ ...IDLE_CLEANUP, phase: 'fetching', open: true });
    expect(dialog).toHaveTextContent('Cleaning up');
    expect(screen.getByTestId('cleanup-fetch')).toHaveTextContent('Checking origin for what main holds…');
    expect(screen.getByTestId('cleanup-hide')).toBeInTheDocument();
  });

  it('the first press shows the plan, its kept groups, and Cancel holds the focus', () => {
    const planned = plan(3);
    const dialog = show({ ...IDLE_CLEANUP, phase: 'confirm', open: true, plan: planned, rows: rowsOf(planned) });
    expect(dialog).toHaveTextContent('Remove these worktrees and branches?');
    expect(dialog).toHaveTextContent('found 3 worktrees and branches whose work origin/main already holds, or that nobody used for a day');
    expect(screen.getByTestId('cleanup-confirm')).toHaveTextContent('Remove 3');
    expect(screen.getByTestId('cleanup-cancel')).toHaveFocus();
    expect(within(screen.getByTestId('cleanup-rows')).getAllByText('Waiting')).toHaveLength(3);
    expect(screen.getByText('Branch only')).toBeInTheDocument();
    expect(screen.getByTestId('cleanup-kept')).toHaveTextContent('4 kept');
  });

  it('with nothing to remove it names every worktree it kept under why', () => {
    const { lastCommitAt, sha } = item(1);
    const stays = (branch: string | null, worktree: string, kind: 'main' | 'base' | 'no-work'): CleanupKept => ({ item: { key: worktree, branch, sha, worktree, place: worktree, lastCommitAt, isWithoutWork: false }, reason: { kind } });
    const planned = { ...plan(0), kept: [stays('fix/old-merged', 'old-merged', 'no-work'), stays('main', 'second', 'base'), stays('main', 'shop', 'main')] };
    show({ ...IDLE_CLEANUP, phase: 'nothing', open: true, plan: planned });
    const list = screen.getByTestId('cleanup-kept');
    expect(list).toHaveTextContent('3 kept');
    expect([...list.querySelectorAll('[data-kept-group]')].map(group => [group.querySelector('h4')!.textContent, group.querySelector('li')!.textContent])).toEqual([
      ['No commit of its own. It can go once nobody used it for a day.1', 'fix/old-merged'],
      ['It is on main itself1', 'second'],
      ['The main checkout, which cleaning up never removes1', 'main'],
    ]);
  });

  it('removing counts what went, says the time left once one item ended, and pulses only the working row', () => {
    show(removingThreeOfEleven());
    expect(screen.getByTestId('cleanup-progress')).toHaveTextContent('3 of 11 removed · About 8 min left');
    const rows = screen.getByTestId('cleanup-rows');
    expect(rows.querySelectorAll('[data-cleanup-row="removed"]')).toHaveLength(3);
    expect(rows).toHaveTextContent('Removed · 00abcde');
    const working = rows.querySelector('[data-cleanup-row="removing"]')!;
    expect(working).toHaveTextContent('Removing…');
    expect(rows.querySelectorAll('.motion-run-pulse')).toHaveLength(1);
    expect(working.querySelector('.motion-run-pulse')).not.toBeNull();
    expect(screen.queryByTestId('cleanup-kept')).toBeNull();
    expect(screen.getByTestId('cleanup-hide')).toBeInTheDocument();
  });

  it('a hidden run draws no dialog and no pulse', () => {
    show({ ...removingThreeOfEleven(), open: false });
    expect(screen.queryByTestId('work-status-cleanup-dialog')).toBeNull();
    expect(document.querySelector('.motion-run-pulse')).toBeNull();
  });

  it('done shows the freed space, a changed row, the kept groups, Put back and Close, and no pulse', () => {
    const planned = plan(2);
    let state: CleanupState = { ...IDLE_CLEANUP, phase: 'removing', open: true, plan: planned, rows: rowsOf(planned) };
    state = applyRemoval(state, { n: 0, became: gone({ freeBeforeBytes: 1_000_000_000, freeAfterBytes: 15_300_000_000 }) }, 1);
    state = applyRemoval(state, { n: 1, became: notDone('cleanup-changed') }, 2);
    show({ ...state, phase: 'done' });
    expect(screen.getByText('Cleaned up')).toBeInTheDocument();
    expect(screen.getByTestId('cleanup-freed')).toHaveTextContent('About 14.3 GB of disk space freed');
    expect(screen.getByTestId('cleanup-rows')).toHaveTextContent('Changed after Atlas checked it');
    const groups = screen.getByTestId('cleanup-kept');
    expect(groups.querySelectorAll('[data-kept-group]')).toHaveLength(3);
    expect(groups).toHaveTextContent('In integration/lens, which is not in origin/main yet2');
    expect(groups).toHaveTextContent('A terminal is open in its folder. Close it, then clean up again.');
    expect(groups).toHaveTextContent('Git ignores files here that your main checkout does not have: notes.');
    expect(screen.getByTestId('cleanup-put-back')).toBeInTheDocument();
    expect(screen.getByTestId('cleanup-close')).toBeInTheDocument();
    expect(document.querySelector('.motion-run-pulse')).toBeNull();
  });

  it('nothing to clean shows the kept groups and Close only', () => {
    const dialog = show({ ...IDLE_CLEANUP, phase: 'nothing', open: true, plan: { ...plan(0), remove: [] } });
    expect(dialog).toHaveTextContent('Nothing to clean up yet');
    expect(screen.queryByTestId('cleanup-rows')).toBeNull();
    expect(screen.getByTestId('cleanup-kept')).toBeInTheDocument();
    expect(screen.queryByTestId('cleanup-put-back')).toBeNull();
    expect(screen.getByTestId('cleanup-close')).toBeInTheDocument();
  });

  it('a failed fetch names when origin was last fetched', () => {
    show({ ...IDLE_CLEANUP, phase: 'nothing', open: true, plan: plan(0, 'failed', '2026-12-20T07:28:00Z') });
    expect(screen.getByTestId('cleanup-fetch')).toHaveTextContent('Atlas could not reach origin, so it used main as last fetched at 7:28');
  });

  it('without an origin the plan says it used the local base, and claims no check of origin', () => {
    const planned = plan(3, 'no-remote', null);
    show({ ...IDLE_CLEANUP, phase: 'confirm', open: true, plan: planned, rows: rowsOf(planned) });
    expect(screen.getByTestId('cleanup-fetch').textContent).toBe('This repository has no origin, so Atlas used your local main.');
  });

  it('putting back reports a taken name and the count put back', () => {
    const planned = plan(2);
    let state: CleanupState = { ...IDLE_CLEANUP, phase: 'done', open: true, plan: planned, rows: rowsOf(planned), putBack: 'running' };
    const keys = planned.remove.map(each => each.key).reverse();
    state = applyPutBack(state, keys, { n: 0, became: { kind: 'done', did: 'whole' } });
    state = applyPutBack(state, keys, { n: 1, became: notDone('cleanup-folder-taken') });
    show({ ...state, putBack: 'done' });
    expect(screen.getByTestId('cleanup-rows')).toHaveTextContent('Not put back: a branch or folder named .claude/worktrees/feat-slice-0 exists now.');
    expect(screen.getByTestId('cleanup-put-back-done')).toHaveTextContent('1 of 2 is back in place.');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Partly put back');
    expect(screen.getByTestId('cleanup-put-back'), 'one is not back whole').toBeInTheDocument();
  });

  it('says what is so while Put back runs and after it, and claims the freed space only while nothing came back', () => {
    const planned = plan(2);
    const keys = planned.remove.map(each => each.key);
    let state: CleanupState = { ...IDLE_CLEANUP, phase: 'done', open: true, plan: planned, rows: rowsOf(planned) };
    state = applyRemoval(state, { n: 0, became: gone({ freeBeforeBytes: 1_000_000, freeAfterBytes: 9_000_000 }) }, 1);
    state = applyRemoval(state, { n: 1, became: gone() }, 1);
    const says = (now: CleanupState) => {
      show(now);
      const told = {
        title: screen.getByRole('heading', { level: 2 }).textContent,
        isFreed: screen.queryByTestId('cleanup-freed') !== null,
        result: screen.queryByTestId('cleanup-put-back-done')?.textContent ?? null,
      };
      cleanup();
      return told;
    };
    const refused = keys.reduce((now, _, n) => applyPutBack(now, keys, { n, became: notDone('cleanup-branch-taken') }), state);
    expect(says({ ...refused, putBack: 'done' })).toEqual({ title: 'Cleaned up', isFreed: true, result: '0 of 2 are back in place.' });

    state = applyPutBack({ ...state, putBack: 'running' }, keys, { n: 0, became: { kind: 'done', did: 'whole' } });
    expect(says(state)).toEqual({ title: 'Putting back', isFreed: false, result: null });
    state = applyPutBack(state, keys, { n: 1, became: { kind: 'done', did: 'whole' } });
    expect(says({ ...state, putBack: 'done' })).toEqual({ title: 'Put back', isFreed: false, result: '2 of 2 are back in place.' });
  });

  it('a row says what became of it, and which folder to look at when Atlas cannot tell', () => {
    const planned = plan(6);
    let state: CleanupState = { ...IDLE_CLEANUP, phase: 'removing', open: true, plan: planned, rows: rowsOf(planned) };
    state = applyRemoval(state, { n: 0, became: { kind: 'unknown' } }, 1);
    state = applyRemoval(state, { n: 1, became: notDone('cannot-record') }, 1);
    state = applyRemoval(state, { n: 2, became: notDone('cleanup-already-gone') }, 1);
    state = applyRemoval(state, { n: 3, became: { kind: 'done', did: { ...gone().did, left: 'branch' } } }, 1);
    state = applyRemoval(state, { n: 4, became: { kind: 'done', did: { ...gone().did, left: 'folder' } } }, 1);
    state = applyRemoval(state, { n: 5, became: { kind: 'unknown' } }, 1);
    show({ ...state, phase: 'done' });
    const words = [...screen.getByTestId('cleanup-rows').querySelectorAll('li')].map(row => row.textContent);
    expect(words[0]).toContain('could not tell whether this folder was removed. Look at .claude/worktrees/feat-slice-0');
    expect(words[1]).toContain(enMessages.failures['cannot-record']);
    expect(words[2]).toContain('Already gone');
    expect(words[3]).toContain('Git kept the branch');
    expect(words[4]).toContain('Look at .claude/worktrees/feat-slice-4 in your repository and delete');
    expect(words[5]).toContain('could not tell whether this branch was removed');
    expect(screen.queryByTestId('cleanup-confirm')).toBeNull();
  });
});

describe('cleanup run model', () => {
  it('time left waits for a finished item and then averages them', () => {
    const planned = plan(3);
    let state: CleanupState = { ...IDLE_CLEANUP, phase: 'removing', plan: planned, rows: rowsOf(planned) };
    state = applyRemoval(state, { n: 0, became: null }, 0);
    expect(remainingMinutes(state)).toBeNull();
    state = applyRemoval(state, { n: 0, became: gone() }, 90_000);
    expect(remainingMinutes(state)).toBe(3);
  });

  it('kept items group by reason, the holding branch apart, and pool their paths', () => {
    const groups = keptGroups([
      ...kept,
      { item: { ...item(30), key: 'branch:feat/notes-2' }, reason: { kind: 'files', paths: ['output', 'notes'], more: 0 } },
    ]);
    expect(groups.map(group => [group.key, group.items.length])).toEqual([['in-other:integration/lens', 2], ['terminal', 1], ['files', 2]]);
    expect(groups[2]!.reason).toEqual({ kind: 'files', paths: ['notes', 'output'], more: 0 });
  });
});
