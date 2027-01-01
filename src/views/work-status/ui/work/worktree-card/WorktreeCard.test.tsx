import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { TaskBranchFactsOutput, TaskFolderFactsOutput } from '@/shared/contract/task-folders';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { invokeOf } from '@/tests/helpers/fake-operations';

import en from '../../../../../../messages/en.json';
import type { RowStanding } from '../../../model/talk/row-standing';
import type { FolderPress } from '../../../model/work/task-folders';
import type { Removal, RemovedTask } from '../../../model/work/off-the-list';
import { WorktreeCard } from './WorktreeCard';

const told = vi.hoisted(() => ({ press: new Map<string, unknown>(), tidy: vi.fn(), bringBack: vi.fn(), forget: vi.fn(), endTask: vi.fn(), removeTask: vi.fn(async (_task: string, _removed: RemovedTask, _isAsTold: () => Promise<boolean>): Promise<Removal> => 'gone'), takeOff: vi.fn(), state: { refusal: null }, stoppedByEnding: vi.fn(async () => 'agent'), copy: vi.fn(async (_text: string) => true) }));
const invoke = vi.hoisted(() => ({ now: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error('nothing answers')) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), isTauri: () => true, invoke: (command: string, input?: unknown) => invoke.now(command, input) }));
vi.mock('@/shared/lib/clipboard/copy-text', () => ({ copyText: told.copy }));
vi.mock('../desk', () => ({
  taskFolders: { subscribe: () => () => undefined, read: () => told.press, tidy: told.tidy, bringBack: told.bringBack, forget: told.forget },
  workDesk: { subscribe: () => () => undefined, read: () => told.state, removeTask: told.removeTask, takeOff: told.takeOff, endTask: told.endTask, stoppedByEnding: told.stoppedByEnding, rename: vi.fn(async () => null) },
}));

const HELD = 'refs/atlas/tidied/one/two';
const none = { paths: [], more: 0 };
const clean = (_task: string): TaskFolderFactsOutput => ({ uncommitted: { files: 0, named: none }, goes: { kind: 'folder', ignored: { files: 0, named: none } } });
const read = vi.fn(clean);
const goes = { kind: 'goes', tip: 'a1b2', onlyHere: 2, isMadeHere: true } as const;
const branch = vi.fn((_task: string): TaskBranchFactsOutput => ({ branch: goes, heldOnly: 0 }));
const WHOLE: RemovedTask = { branchTip: 'a1b2', leavesBranch: false };
const KEEPS: RemovedTask = { branchTip: null, leavesBranch: true };
const asTold = () => told.removeTask.mock.lastCall![2]();
const rests: StartedTask = { ...startedTask, terminals: [], canContinue: true };
const onClose = vi.fn();
const onSeeFiles = vi.fn();
const onKeep = vi.fn();
const show = (task: StartedTask, stands: RowStanding | null = null, endedAtMs: number | null = null, place: 'away' | 'kept' | null = null) =>
  render(
    <IntlProvider locale="en" messages={en}>
      <button type="button" data-row-button={task.id}>row</button>
      <button type="button">elsewhere</button>
      <WorktreeCard task={task} name="Fix login" beside={new DOMRect(60, 100, 264, 56)} state={stands && 'working'} stands={stands} endedAtMs={endedAtMs} isStopping={false} nowMs={Date.now()} place={place} onKeep={onKeep} onSeeFiles={onSeeFiles} onClose={onClose} />
    </IntlProvider>,
  );
const card = () => screen.getByTestId('worktree-card');

beforeEach(() => void (invoke.now = invokeOf({ task_folder_facts: ({ task }) => read(task), task_branch_facts: ({ task }) => branch(task) })));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  read.mockImplementation(clean);
  told.press = new Map();
});

it('names what is in the worktree, and asks before it deletes the task', async () => {
  read.mockImplementation(() => ({ uncommitted: { files: 12, named: { paths: ['src/apps.rs', 'src/ax.rs'], more: 10 } }, goes: { kind: 'folder', ignored: { files: 3, named: { paths: ['notes/a.md', '.DS_Store'], more: 1 } } } }));
  show(rests);
  await screen.findByText('12 uncommitted files');
  expect(card()).toHaveTextContent(rests.branch);
  fireEvent.click(screen.getByTestId('worktree-card-see'));
  expect(onSeeFiles).toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  const lostNames = await screen.findByRole('region', { name: 'Cannot be put back 10 seconds after deleting' });
  for (const lost of ['12 uncommitted files', 'apps.rs, ax.rs and 10 more', 'a.md, .DS_Store and 1 more', '2 commits on no other branch', '3 files Git ignores']) expect(lostNames).toHaveTextContent(lost);
  expect(told.removeTask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('work-remove'));
  expect(told.removeTask).toHaveBeenCalledExactlyOnceWith(rests.id, WHOLE, expect.any(Function));
  expect(await asTold()).toBe(true);
  branch.mockReturnValueOnce({ branch: { ...goes, tip: 'c3d4', onlyHere: 3 }, heldOnly: 0 });
  expect(await asTold(), 'a commit since').toBe(false);
  read.mockImplementation(clean);
  expect(await asTold(), 'other files since').toBe(false);
});

it('keeps the branch where the person says so, and offers no choice for one that stays anyway', async () => {
  const { unmount } = show(rests);
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  fireEvent.click(await screen.findByTestId('work-remove-keep-branch'));
  expect(screen.getByTestId('work-remove-ask')).toHaveTextContent('This deletes the worktree.');
  expect(screen.getByRole('region', { name: 'Cannot be put back 10 seconds after deleting' })).toHaveTextContent('2 commits on no other branchStays');
  fireEvent.click(screen.getByTestId('work-remove'));
  expect(told.removeTask).toHaveBeenCalledExactlyOnceWith(rests.id, KEEPS, expect.any(Function));
  unmount();
  branch.mockReturnValueOnce({ branch: { kind: 'stays' }, heldOnly: 0 });
  show(rests);
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  await screen.findByText('No changes are lost.');
  expect(screen.queryByTestId('work-remove-keep-branch')).toBeNull();
  fireEvent.click(screen.getByTestId('work-remove'));
  expect(told.removeTask).toHaveBeenLastCalledWith(rests.id, KEEPS, expect.any(Function));
});

it('leaves a branch of the person\'s own where it is until they say otherwise, and names one that is open elsewhere', async () => {
  branch.mockReturnValueOnce({ branch: { ...goes, isMadeHere: false }, heldOnly: 0 });
  const { unmount } = show(rests);
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  expect(await screen.findByTestId('work-remove-keep-branch')).toBeChecked();
  expect(screen.getByTestId('work-remove-ask')).toHaveTextContent('This deletes the worktree.');
  unmount();
  branch.mockReturnValueOnce({ branch: { kind: 'open', folder: '/code/shop' }, heldOnly: 0 });
  show(rests);
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  await screen.findByText('The branch stays, as it is open in shop.');
  expect(screen.queryByTestId('work-remove-keep-branch')).toBeNull();
});

it('names commits that are held for the task alone, and deletes nothing Git does not tell of', async () => {
  const tidied = { ...rests, place: { is: 'gone', branchIsThere: false }, tidied: { at: Date.now(), files: 0, name: HELD } } as StartedTask;
  branch.mockReturnValueOnce({ branch: { kind: 'gone' }, heldOnly: 3 });
  const { unmount } = show(tidied);
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  await screen.findByText('3 commits on no other branch');
  fireEvent.click(screen.getByTestId('work-remove'));
  expect(told.removeTask).toHaveBeenLastCalledWith(rests.id, { branchTip: null, leavesBranch: false }, expect.any(Function));
  unmount();
  branch.mockImplementationOnce(() => { throw { code: 'task-folder-git-stopped' }; });
  show(tidied);
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  await screen.findByText('It cannot be deleted now');
});

it('says why a worktree cannot be deleted, before anything ends, and offers no press for it', async () => {
  read.mockImplementation(() => ({ uncommitted: null, goes: { kind: 'nothing', why: { kind: 'too-much', named: { paths: ['local.db'], more: 0 } } } }));
  const { unmount } = show(rests);
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  await screen.findByText('It cannot be deleted now');
  expect(card()).toHaveTextContent('local.db');
  expect(screen.getByTestId('work-remove-show'), 'the file it tells to move is a press away').toBeVisible();
  expect(screen.queryByTestId('work-remove')).toBeNull();
  fireEvent.click(screen.getByTestId('work-remove-take-off'));
  expect(told.takeOff).toHaveBeenCalledWith(rests.id);
  unmount();
  show(startedTask);
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  await screen.findByText('It cannot be deleted now');
  expect(screen.queryByTestId('work-remove-take-off'), 'its agent would run on unseen').toBeNull();
});

it('stays open with the reason where the task could not be deleted', async () => {
  told.removeTask.mockResolvedValueOnce('stays').mockResolvedValueOnce('changed');
  show(startedTask);
  fireEvent.click(screen.getByTestId('worktree-card-remove'));
  await screen.findByTestId('work-remove-keep-branch');
  expect(screen.getByTestId('work-remove-ask')).toHaveTextContent('This ends the agent and deletes the worktree and the branch.');
  fireEvent.click(screen.getByTestId('work-remove'));
  expect(await screen.findByTestId('work-remove-said')).toHaveTextContent('Something still runs in it');
  await waitFor(() => expect(screen.getByTestId('work-remove')).toBeEnabled());
  fireEvent.click(screen.getByTestId('work-remove'));
  await waitFor(() => expect(screen.getByTestId('work-remove-said')).toHaveTextContent('Something changed after this question'));
  await waitFor(() => expect(screen.getByTestId('work-remove')).toBeEnabled());
  fireEvent.keyDown(screen.getByTestId('work-remove'), { key: 'Escape' });
  expect(screen.queryByTestId('work-remove-ask')).toBeNull();
  expect(onClose, 'the card stays').not.toHaveBeenCalled();
});

it('offers to end what runs alone, and asks where a program would be cut off', async () => {
  show(startedTask);
  fireEvent.click(screen.getByTestId('worktree-card-end'));
  await waitFor(() => expect(card()).toHaveTextContent('End the agent? The worktree'));
  expect(told.endTask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('worktree-card-end'));
  await waitFor(() => expect(told.endTask).toHaveBeenCalledWith(startedTask.id));
});

it('says of an agent what its row says: one that answered is over, and works no more', () => {
  const { unmount } = show(startedTask, { is: 'done', atMs: Date.now() });
  expect(card()).not.toHaveTextContent(en.workStatus.group.working);
  unmount();
  const { unmount: leave } = show(startedTask, { is: 'works' });
  expect(card()).toHaveTextContent(en.workStatus.group.working);
  leave();
  show(startedTask, null, Date.now() - 37_000);
  expect(card(), 'open, and its row says since when it rests').toHaveTextContent('37');
  expect(card()).not.toHaveTextContent(en.workStatus.startWork.runs);
});

it('brings back what was cleared away, and says what is held while others stand in the way', () => {
  const { unmount } = show({ ...rests, place: { is: 'gone', branchIsThere: true }, tidied: { at: Date.now(), files: 2, name: HELD } });
  expect(card()).toHaveTextContent('2 kept files');
  fireEvent.click(screen.getByTestId('worktree-card-bring-back'));
  expect(told.bringBack).toHaveBeenCalledWith(rests.id);
  unmount();
  told.press = new Map<string, FolderPress>([[rests.id, { is: 'filesHeld', files: 2 }]]);
  show({ ...rests, tidied: { at: Date.now(), files: 2, name: HELD } });
  expect(card()).toHaveTextContent('2 files are not back yet');
  expect(screen.getByRole('alert')).toHaveTextContent('They could not be put back this time');
  fireEvent.click(screen.getByTestId('worktree-card-copy-held'));
  expect(told.copy).toHaveBeenCalledWith(HELD);
  expect(read).not.toHaveBeenCalled();
});

it('shows the path that the words of a lost worktree name', () => {
  show({ ...rests, place: { is: 'gone', branchIsThere: true } });
  expect(card()).toHaveTextContent(rests.folder);
  fireEvent.click(screen.getByTestId('worktree-card-copy-folder'));
  expect(told.copy).toHaveBeenCalledWith(rests.folder);
});

it('says that something else stands at its place, with what is kept and where', () => {
  show({ ...rests, place: { is: 'notItsCheckout' }, tidied: { at: Date.now(), files: 2, name: HELD } });
  expect(card()).toHaveTextContent('Something else is at its place');
  expect(card()).toHaveTextContent('2 kept files');
  expect(screen.queryByTestId('worktree-card-bring-back')).toBeNull();
  fireEvent.click(screen.getByTestId('worktree-card-copy-folder'));
  expect(told.copy).toHaveBeenCalledWith(rests.folder);
});

it('closes with Escape back to its row, and with a press elsewhere', async () => {
  show(rests);
  expect(card()).toHaveFocus();
  fireEvent.pointerDown(card());
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(card(), { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
  expect(screen.getByText('row')).toHaveFocus();
  onClose.mockClear();
  fireEvent.pointerDown(screen.getByText('elsewhere'));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('keeps a task that was put away in the list, and lets one that is kept be put away again', () => {
  show(rests, null, null, 'away');
  expect(card()).toHaveTextContent('Put away with resting tasks');
  fireEvent.click(screen.getByRole('button', { name: 'Keep in list' }));
  cleanup();
  show(rests, null, null, 'kept');
  expect(card()).toHaveTextContent('Stays in list');
  fireEvent.click(screen.getByRole('button', { name: 'Stop keeping' }));
  expect(onKeep.mock.calls).toEqual([[true], [false]]);
  cleanup();
  show(rests);
  expect(screen.queryByTestId('worktree-card-keep')).toBeNull();
});

it('gives the focus to the line that holds its task where the row is gone from sight', () => {
  const { unmount } = render(<button type="button" data-holds={`other ${rests.id}`}>line</button>);
  render(
    <IntlProvider locale="en" messages={en}>
      <WorktreeCard task={rests} name="Fix login" beside={new DOMRect(60, 100, 264, 56)} state={null} stands={null} endedAtMs={null} isStopping={false} nowMs={Date.now()} place="away" onKeep={onKeep} onSeeFiles={onSeeFiles} onClose={onClose} />
    </IntlProvider>,
  );
  fireEvent.keyDown(card(), { key: 'Escape' });
  expect(screen.getByRole('button', { name: 'line' })).toHaveFocus();
  unmount();
});
