import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import type { WorktreeRow } from '@/shared/contract/work-status';

import en from '../../../../../../messages/en.json';
import type { WorktreeForm } from '../new-worktree/use-worktree-form';
import { GoOnRows } from './GoOnRows';

const ticket = { number: 'T-1', title: 'Say what a map is for', state: 'at-rest', agentNow: 'nobody-seen', report: { kind: 'closed', closedAt: '', left: 3 }, branch: 'feat/map-words', lastWordAt: '2026-12-28T00:00:00Z' };
vi.mock('@/shared/lib/tickets/use-tickets', () => ({ useTickets: () => ({ value: { kind: 'read', rows: [{ kind: 'ticket', row: ticket }] } }) }));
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
  const [send, onChosen] = [vi.fn(), vi.fn()];
  const now = { box: { text, goesOnWith: null as string | null } };
  function Form() {
    const [box, setBox] = useState(now.box);
    now.box = box;
    const form = { place: '/code/shop', isMaking: false, box, branches: { choices: branches }, edit: (patch: object) => setBox((before) => ({ ...before, ...patch })), send } as unknown as WorktreeForm;
    return <GoOnRows form={form} worktrees={[tree('feat/pictures'), tree('main'), tree('gone')]} tasksOn={new Set()} baseBranch="main" onChosen={onChosen} nowMs={0} />;
  }
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><Form /></IntlProvider>);
  const [ofTicket, ofBranch, ...others] = screen.getAllByTestId('work-go-on-row');
  return { now, send, onChosen, others, press: (row: 'ticket' | 'branch') => fireEvent.click(row === 'ticket' ? ofTicket! : ofBranch!) };
}

it('writes the ticket, or chooses the branch, and starts nothing', () => {
  const { now, others, press, onChosen, send } = draw('');
  expect(others, 'a branch no task can go on with is not offered').toEqual([]);
  press('ticket');
  expect(now.box).toMatchObject({ text: WORDS, goesOnWith: 'refs/heads/feat/map-words' });
  press('branch');
  expect(now.box, 'the words of the row before leave with its branch').toMatchObject({ text: '', goesOnWith: 'refs/heads/feat/pictures' });
  expect(onChosen).toHaveBeenCalledTimes(2);
  expect(toast.show).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it('never joins a ticket to a sentence of the person, says that it took its place, and puts it back at Undo', () => {
  const { now, press } = draw('Short, please.');
  press('branch');
  expect(now.box).toMatchObject({ text: 'Short, please.', goesOnWith: 'refs/heads/feat/pictures' });
  press('ticket');
  expect(now.box.text).toBe(WORDS);
  expect(toast.show).toHaveBeenCalledExactlyOnceWith('Your text was replaced with ticket T-1', 'info', expect.objectContaining({ undoes: true }), expect.anything());
  expect(toast.dismiss, 'the notice stands while its rows do').not.toHaveBeenCalled();
  act(() => toast.show.mock.calls[0]![2].onClick());
  expect(now.box).toMatchObject({ text: 'Short, please.', goesOnWith: 'refs/heads/feat/pictures' });
});
