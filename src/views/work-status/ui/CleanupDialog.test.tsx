import { render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../messages/en.json';
import type { CleanupItem, CleanupKept, CleanupPlan } from '@/shared/lib/work-status/tauri-cleanup';
import { IDLE_CLEANUP, applyCleanupEvent, keptGroups, remainingMinutes, rowsOf, type CleanupState } from '../model/cleanup-run';
import { CleanupDialog } from './CleanupDialog';

const item = (index: number, worktree = true): CleanupItem => ({
  key: `branch:feat/slice-${index}`,
  branch: `feat/slice-${index}`,
  sha: `${index}`.padStart(2, '0') + 'abcdef0123456789',
  worktree: worktree ? `feat-slice-${index}` : null,
  lastCommitAt: 1_766_000_000 + index,
});

const kept: CleanupKept[] = [
  { ...item(20), key: 'branch:feat/lens-a', branch: 'feat/lens-a', reason: { kind: 'inOther', branch: 'integration/lens' } },
  { ...item(21), key: 'branch:feat/lens-b', branch: 'feat/lens-b', reason: { kind: 'inOther', branch: 'integration/lens' } },
  { ...item(22), key: 'branch:feat/shell', branch: 'feat/shell', reason: { kind: 'terminal' } },
  { ...item(23), key: 'branch:feat/notes', branch: 'feat/notes', reason: { kind: 'files', paths: ['notes'], more: 0 } },
];

const plan = (count: number, fetch: CleanupPlan['fetch'] = { state: 'fetched', at: Date.UTC(2026, 11, 20, 7, 40) }): CleanupPlan => ({
  planId: 'plan-1',
  baseBranch: 'main',
  fetch,
  remove: Array.from({ length: count }, (_, index) => item(index, index !== count - 1)),
  kept,
});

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
    state = applyCleanupEvent(state, { event: 'removing', key: planned.remove[index]!.key }, index * 60_000);
    state = applyCleanupEvent(state, { event: 'removed', key: planned.remove[index]!.key, sha: planned.remove[index]!.sha }, (index + 1) * 60_000);
  }
  return applyCleanupEvent(state, { event: 'removing', key: planned.remove[3]!.key }, 180_000);
}

describe('CleanupDialog', () => {
  it('fetching says it checks origin and offers Hide', () => {
    const dialog = show({ ...IDLE_CLEANUP, phase: 'fetching', open: true });
    expect(dialog).toHaveTextContent('Cleaning up merged work');
    expect(screen.getByTestId('cleanup-fetch')).toHaveTextContent('Checking origin for what main holds…');
    expect(screen.getByTestId('cleanup-hide')).toBeInTheDocument();
  });

  it('the first press shows the plan, its kept groups, and Cancel holds the focus', () => {
    const planned = plan(3);
    const dialog = show({ ...IDLE_CLEANUP, phase: 'confirm', open: true, plan: planned, rows: rowsOf(planned) });
    expect(dialog).toHaveTextContent('Remove what is already in origin/main?');
    expect(dialog).toHaveTextContent('found 3 worktrees and branches whose last commit origin/main already holds');
    expect(screen.getByTestId('cleanup-confirm')).toHaveTextContent('Remove 3');
    expect(screen.getByTestId('cleanup-cancel')).toHaveFocus();
    expect(within(screen.getByTestId('cleanup-rows')).getAllByText('Waiting')).toHaveLength(3);
    expect(screen.getByText('Branch only')).toBeInTheDocument();
    expect(screen.getByTestId('cleanup-kept')).toHaveTextContent('4 kept');
  });

  it('with nothing to remove it names every worktree it kept under why', () => {
    const { lastCommitAt, sha } = item(1);
    const stays = (branch: string | null, worktree: string, kind: 'main' | 'base' | 'noWork'): CleanupKept => ({ key: worktree, branch, sha, worktree, lastCommitAt, reason: { kind } });
    const planned = { ...plan(0), kept: [stays('fix/old-merged', 'old-merged', 'noWork'), stays('main', 'second', 'base'), stays('main', 'shop', 'main')] };
    show({ ...IDLE_CLEANUP, phase: 'nothing', open: true, plan: planned });
    const list = screen.getByTestId('cleanup-kept');
    expect(list).toHaveTextContent('3 kept');
    expect([...list.querySelectorAll('[data-kept-group]')].map(group => [group.querySelector('h4')!.textContent, group.querySelector('li')!.textContent])).toEqual([
      ['No commit of its own: nothing was committed there yet, or main already moved onto it1', 'fix/old-merged'],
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
    state = applyCleanupEvent(state, { event: 'removed', key: planned.remove[0]!.key, sha: planned.remove[0]!.sha }, 1);
    state = applyCleanupEvent(state, { event: 'kept', key: planned.remove[1]!.key, reason: { kind: 'changed' } }, 2);
    state = applyCleanupEvent(state, { event: 'finished', freed: 14_300_000_000 }, 3);
    show(state);
    expect(screen.getByText('Cleaned up')).toBeInTheDocument();
    expect(screen.getByTestId('cleanup-freed')).toHaveTextContent('About 14.3 GB of disk space freed');
    expect(screen.getByTestId('cleanup-rows')).toHaveTextContent('Changed after Atlas checked it');
    const groups = screen.getByTestId('cleanup-kept');
    expect(groups.querySelectorAll('[data-kept-group]')).toHaveLength(3);
    expect(groups).toHaveTextContent('In integration/lens, which is not in origin/main yet2');
    expect(groups).toHaveTextContent('A terminal is open in its folder. Close it, then clean up again.');
    expect(groups).toHaveTextContent('Holds ignored files your main checkout does not have: notes');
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
    show({ ...IDLE_CLEANUP, phase: 'nothing', open: true, plan: plan(0, { state: 'failed', at: Date.UTC(2026, 11, 20, 7, 28) }) });
    expect(screen.getByTestId('cleanup-fetch')).toHaveTextContent('Atlas could not reach origin, so it used main as last fetched at 7:28');
  });

  it('without an origin the plan says it used the local base, and claims no check of origin', () => {
    const planned = plan(3, { state: 'noRemote', at: null });
    show({ ...IDLE_CLEANUP, phase: 'confirm', open: true, plan: planned, rows: rowsOf(planned) });
    expect(screen.getByTestId('cleanup-fetch').textContent).toBe('This repository has no origin, so Atlas used your local main.');
  });

  it('putting back reports a taken name and the count put back', () => {
    const planned = plan(2);
    let state: CleanupState = { ...IDLE_CLEANUP, phase: 'done', open: true, plan: planned, rows: rowsOf(planned), putBack: 'running' };
    state = applyCleanupEvent(state, { event: 'notPutBack', key: planned.remove[0]!.key, name: 'feat-slice-0' }, 1);
    state = applyCleanupEvent(state, { event: 'putBack', key: planned.remove[1]!.key }, 2);
    state = applyCleanupEvent(state, { event: 'putBackFinished', count: 1 }, 3);
    show(state);
    expect(screen.getByTestId('cleanup-rows')).toHaveTextContent('Not put back: a branch or folder named feat-slice-0 exists now.');
    expect(screen.getByTestId('cleanup-put-back-done')).toHaveTextContent('Put back 1');
    expect(screen.queryByTestId('cleanup-put-back')).toBeNull();
  });
});

describe('cleanup run model', () => {
  it('time left waits for a finished item and then averages them', () => {
    const planned = plan(3);
    let state: CleanupState = { ...IDLE_CLEANUP, phase: 'removing', plan: planned, rows: rowsOf(planned) };
    state = applyCleanupEvent(state, { event: 'removing', key: planned.remove[0]!.key }, 0);
    expect(remainingMinutes(state)).toBeNull();
    state = applyCleanupEvent(state, { event: 'removed', key: planned.remove[0]!.key, sha: 'a' }, 90_000);
    expect(remainingMinutes(state)).toBe(3);
  });

  it('kept items group by reason, the holding branch apart, and pool their paths', () => {
    const groups = keptGroups([
      ...kept,
      { ...item(30), key: 'branch:feat/notes-2', reason: { kind: 'files', paths: ['output', 'notes'], more: 0 } },
    ]);
    expect(groups.map(group => [group.key, group.items.length])).toEqual([['inOther:integration/lens', 2], ['terminal', 1], ['files', 2]]);
    expect(groups[2]!.reason).toEqual({ kind: 'files', paths: ['notes', 'output'], more: 0 });
  });
});
