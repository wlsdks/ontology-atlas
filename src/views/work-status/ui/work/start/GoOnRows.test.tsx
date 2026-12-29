import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { WorktreeRow } from '@/shared/contract/work-status';

import en from '../../../../../../messages/en.json';
import type { WorktreeForm } from '../new-worktree/use-worktree-form';
import { GoOnRows } from './GoOnRows';

const ticket = { number: 'T-1', title: 'Say what a map is for', state: 'at-rest', agentNow: 'nobody-seen', report: { kind: 'closed', closedAt: '', left: 3 }, branch: 'feat/map-words', lastWordAt: '2026-12-28T00:00:00Z' };
vi.mock('@/shared/lib/tickets/use-tickets', () => ({ useTickets: () => ({ value: { kind: 'read', rows: [{ kind: 'ticket', row: ticket }] } }) }));
afterEach(cleanup);

it('writes the ticket behind what stands in the sentence, or chooses the branch, and starts nothing', () => {
  const branches = ['feat/map-words', 'feat/pictures', 'main'].map((name) => ({ name, reference: `refs/heads/${name}`, stand: { is: name === 'main' ? 'current' : 'free' } }));
  const edit = vi.fn();
  const send = vi.fn();
  const form = { place: '/code/shop', isMaking: false, box: { text: 'Short, please.' }, branches: { choices: branches }, edit, send } as unknown as WorktreeForm;
  const tree = (branch: string) => ({ branch, mainCheckout: false, missing: false, standing: 'ahead', agentProcesses: [], ahead: 2, lastCommitAt: 0 }) as unknown as WorktreeRow;
  const onChosen = vi.fn();
  render(
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <GoOnRows form={form} worktrees={[tree('feat/pictures'), tree('main'), tree('gone')]} tasksOn={new Set()} baseBranch="main" onChosen={onChosen} nowMs={0} />
    </IntlProvider>,
  );
  const [ofTicket, ofBranch, ...others] = screen.getAllByTestId('work-go-on-row');
  expect(others, 'a branch no task can go on with is not offered').toEqual([]);
  fireEvent.click(ofTicket!);
  expect(edit).toHaveBeenLastCalledWith({ text: expect.stringMatching(/^Short, please\.[^]*T-1/), goesOnWith: 'refs/heads/feat/map-words', preview: null });
  fireEvent.click(ofBranch!);
  expect(edit).toHaveBeenLastCalledWith({ goesOnWith: 'refs/heads/feat/pictures', preview: null });
  expect(onChosen).toHaveBeenCalledTimes(2);
  expect(send).not.toHaveBeenCalled();
});
