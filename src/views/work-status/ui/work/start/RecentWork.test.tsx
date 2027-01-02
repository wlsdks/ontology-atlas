import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import type { CheckRun } from '@/shared/contract/task-asks';
import type { WorktreeRow } from '@/shared/contract/work-status';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import en from '../../../../../../messages/en.json';
import type { WorktreeForm } from '../new-worktree/use-worktree-form';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { endOf, NOW_MS, runOf, seenOf } from '../came/came.fixture';
import { RecentWork, type RecentTask } from './RecentWork';

const ticket = { number: 'T-1', title: 'Say what a map is for', state: 'at-rest', agentNow: 'nobody-seen', report: { kind: 'closed', closedAt: '', left: 3 }, branch: 'feat/map-words', lastWordAt: '2026-12-28T00:00:00Z' };
vi.mock('@/shared/lib/tickets/use-tickets', () => ({ useTickets: () => ({ value: { kind: 'read', rows: [{ kind: 'ticket', row: ticket }] } }), useOpenTicket: () => ({ value: undefined }) }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }));
vi.mock('@/shared/ui/toast/toast', () => ({ useToast: () => ({ show: (...told: unknown[]) => toast.show(...told), dismiss: (id: string) => toast.dismiss(id) }) }));

const branches = ['feat/map-words', 'feat/pictures', 'main'].map((name) => ({ name, reference: `refs/heads/${name}`, stand: { is: name === 'main' ? 'current' : 'free' } }));
const tree = (branch: string) => ({ branch, mainCheckout: false, missing: false, standing: 'ahead', agentProcesses: [], ahead: 2, lastCommitAt: 0 }) as unknown as WorktreeRow;
const WORDS = 'Finish the open points of ticket T-1: Say what a map is for';

function draw(text: string) {
  const [send, onChosen, onChoose] = [vi.fn(), vi.fn(), vi.fn()];
  const now = { box: { text, goesOnWith: null as string | null } };
  function Page() {
    const [box, setBox] = useState(now.box);
    const [chosen, setChosen] = useState<string | null>(null);
    now.box = box;
    const form = { place: '/code/shop', isMaking: false, box, branches: { choices: branches }, edit: (patch: object) => setBox((before) => ({ ...before, ...patch })), send } as unknown as WorktreeForm;
    return <RecentWork form={form} worktrees={[tree('feat/pictures'), tree('main'), tree('gone')]} tasks={[]} commitsOf={() => []} titleOf={(note) => note} onChosen={onChosen} onOpenTask={vi.fn()} chosen={chosen} onChoose={(key) => { onChoose(key); setChosen(key); }} nowMs={0} />;
  }
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><Page /></IntlProvider>);
  const [ofTicket, ofBranch, ...others] = screen.getAllByTestId('work-recent-row');
  const goOn = (row: 'ticket' | 'branch') => {
    fireEvent.click(row === 'ticket' ? ofTicket! : ofBranch!);
    fireEvent.click(screen.getByTestId('work-recent-act'));
  };
  return { now, send, onChosen, onChoose, others, ofBranch: ofBranch!, goOn };
}

it('changes nothing as a row is chosen; its button writes the ticket or chooses the branch, and starts nothing', () => {
  const { now, others, ofBranch, onChosen, onChoose, send } = draw('Mine.');
  expect(others, 'a branch no task can go on with is not offered').toEqual([]);
  expect(onChoose, 'what came open by itself is not kept as a choice').not.toHaveBeenCalled();
  fireEvent.click(ofBranch);
  expect(ofBranch.getAttribute('aria-current')).toBe('true');
  expect(now.box).toEqual({ text: 'Mine.', goesOnWith: null });
  cleanup();
  const empty = draw('');
  empty.goOn('ticket');
  expect(empty.now.box).toMatchObject({ text: WORDS, goesOnWith: 'refs/heads/feat/map-words' });
  empty.goOn('branch');
  expect(empty.now.box, 'the words of the ticket before leave with its branch').toMatchObject({ text: '', goesOnWith: 'refs/heads/feat/pictures' });
  expect(empty.onChosen).toHaveBeenCalledTimes(2);
  expect([onChosen, send, empty.send, toast.show].map((each) => each.mock.calls.length)).toEqual([0, 0, 0, 0]);
});

it('never joins a ticket to a sentence of the person, says that it took its place, and puts it back at Undo', () => {
  const { now, goOn } = draw('Short, please.');
  goOn('branch');
  expect(now.box).toMatchObject({ text: 'Short, please.', goesOnWith: 'refs/heads/feat/pictures' });
  goOn('ticket');
  expect(now.box.text).toBe(WORDS);
  expect(toast.show).toHaveBeenCalledExactlyOnceWith('Your text was replaced with ticket T-1', 'info', expect.objectContaining({ undoes: true }), expect.anything());
  expect(toast.dismiss, 'the notice stands while its rows do').not.toHaveBeenCalled();
  act(() => toast.show.mock.calls[0]![2].onClick());
  expect(now.box).toMatchObject({ text: 'Short, please.', goesOnWith: 'refs/heads/feat/pictures' });
});

it.each([
  ['failed', { kind: 'failed', tests: 1 }, '1 test failed', '1 test failed'],
  ['passed', { kind: 'passed', tests: 3 }, '3 tests passed', '2 files to commit'],
  ['never seen', null, null, '2 files to commit'],
] as const)('says of a task whose tests %s what Atlas saw, in its row only where they failed', (_, outcome, inCard, inRow) => {
  const files = [{ path: 'src/cart.ts', kind: 'code', how: { kind: 'edited' }, changedAt: new Date(NOW_MS - 30 * 60_000).toISOString(), lines: { added: 1, removed: 0 } }];
  const changes = { kind: 'read', landed: 'not-seen', uncommitted: true, files, total: { files: 1, added: 1, removed: 0, extent: 'whole' }, places: [] } as unknown as TaskChangesRead;
  const task: RecentTask = {
    id: 'task-1', branch: 'atlas/cart', name: 'Mend the cart', isAtRest: true, hasLanded: false, isUnchanged: false, atMs: NOW_MS, task: startedTask, changes, baseBranch: 'main',
    end: { ...endOf(), checks: outcome === null ? null : seenOf([runOf('test', outcome as CheckRun['outcome'], 10)]) },
    left: { left: { is: 'uncommitted', count: 2 } } as RecentTask['left'],
  };
  const form = { place: '/code/shop', isMaking: false, box: { text: '', goesOnWith: null }, branches: { choices: branches } } as unknown as WorktreeForm;
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><RecentWork form={form} worktrees={[]} tasks={[task]} commitsOf={() => []} titleOf={(note) => note} onChosen={vi.fn()} onOpenTask={vi.fn()} chosen="task task-1" onChoose={vi.fn()} nowMs={NOW_MS} /></IntlProvider>);
  const row = screen.getAllByTestId('work-recent-row').find((one) => one.dataset.recentRow === 'task task-1')!;
  expect(row).toHaveTextContent(inRow);
  if (inCard === null) expect(screen.queryByTestId('work-recent-checks')).toBeNull();
  else expect(screen.getByTestId('work-recent-checks')).toHaveTextContent(inCard);
});
