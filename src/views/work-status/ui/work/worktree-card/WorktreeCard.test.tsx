import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { TaskFolderFactsOutput } from '@/shared/contract/task-folders';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { invokeOf } from '@/tests/helpers/fake-operations';

import en from '../../../../../../messages/en.json';
import type { RowStanding } from '../../../model/talk/row-standing';
import type { FolderPress } from '../../../model/work/task-folders';
import { WorktreeCard } from './WorktreeCard';

const told = vi.hoisted(() => ({ press: new Map<string, unknown>(), tidy: vi.fn(), bringBack: vi.fn(), forget: vi.fn(), endTask: vi.fn(), stoppedByEnding: vi.fn(async () => 'agent'), copy: vi.fn(async (_text: string) => true) }));
const invoke = vi.hoisted(() => ({ now: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error('nothing answers')) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), isTauri: () => true, invoke: (command: string, input?: unknown) => invoke.now(command, input) }));
vi.mock('@/shared/lib/clipboard/copy-text', () => ({ copyText: told.copy }));
vi.mock('../desk', () => ({
  taskFolders: { subscribe: () => () => undefined, read: () => told.press, tidy: told.tidy, bringBack: told.bringBack, forget: told.forget },
  workDesk: { endTask: told.endTask, stoppedByEnding: told.stoppedByEnding, rename: vi.fn(async () => null) },
}));

const HELD = 'refs/atlas/tidied/one/two';
const none = { paths: [], more: 0 };
const read = vi.fn((_task: string): TaskFolderFactsOutput => ({ uncommitted: { files: 0, named: none }, goes: { kind: 'folder', ignored: 0 } }));
const rests: StartedTask = { ...startedTask, terminals: [], canContinue: true };
const onClose = vi.fn();
const onSeeFiles = vi.fn();
const show = (task: StartedTask, stands: RowStanding | null = null) =>
  render(
    <IntlProvider locale="en" messages={en}>
      <button type="button" data-row-button={task.id}>row</button>
      <button type="button">elsewhere</button>
      <WorktreeCard task={task} name="Fix login" beside={new DOMRect(60, 100, 264, 56)} state={stands && 'working'} stands={stands} endedAtMs={null} isStopping={false} nowMs={Date.now()} onSeeFiles={onSeeFiles} onClose={onClose} />
    </IntlProvider>,
  );
const card = () => screen.getByTestId('worktree-card');

beforeEach(() => void (invoke.now = invokeOf({ task_folder_facts: ({ task }) => read(task) })));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  told.press = new Map();
});

it('names what stays and what goes before the press, and presses only once that is read', async () => {
  read.mockReturnValueOnce({ uncommitted: { files: 12, named: { paths: ['src/apps.rs', 'src/ax.rs'], more: 10 } }, goes: { kind: 'folder', ignored: 3 } });
  show(rests);
  expect(screen.getByTestId('worktree-card-tidy')).toBeDisabled();
  await screen.findByText('15 files stay when you clear this away');
  const [stays, goes] = [screen.getByRole('region', { name: 'Stays' }), screen.getByRole('region', { name: 'Goes' })];
  expect(stays).toHaveTextContent('apps.rs, ax.rs and 10 more');
  expect(stays).toHaveTextContent(rests.branch);
  expect(stays).toHaveTextContent('3 files Git ignores');
  expect(goes).toHaveTextContent('fix-login');
  fireEvent.click(screen.getByTestId('worktree-card-see'));
  expect(onSeeFiles).toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('worktree-card-tidy'));
  expect(told.tidy).toHaveBeenCalledWith(rests.id);
});

it('says why a worktree stays, and offers no press for it', async () => {
  read.mockReturnValueOnce({ uncommitted: null, goes: { kind: 'nothing', why: { kind: 'too-much', named: { paths: ['local.db'], more: 0 } } } });
  show(rests);
  await screen.findByText('It cannot be cleared away now');
  expect(card()).toHaveTextContent('local.db');
  expect(screen.queryByTestId('worktree-card-tidy')).toBeNull();
});

it('offers to end what runs, asks where a program would be cut off, and reads no folder meanwhile', async () => {
  show(startedTask);
  fireEvent.click(screen.getByTestId('worktree-card-end'));
  await waitFor(() => expect(card()).toHaveTextContent('End the agent? The worktree'));
  expect(told.endTask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('worktree-card-end'));
  await waitFor(() => expect(told.endTask).toHaveBeenCalledWith(startedTask.id));
  expect(read).not.toHaveBeenCalled();
});

it('says of an agent what its row says: one that answered is open, and works no more', () => {
  const { unmount } = show(startedTask, { is: 'done', atMs: Date.now() });
  expect(card()).toHaveTextContent('An agent is open in it');
  expect(card()).not.toHaveTextContent(en.workStatus.group.working);
  unmount();
  show(startedTask, { is: 'works' });
  expect(card()).toHaveTextContent('It stays while the agent works');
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
