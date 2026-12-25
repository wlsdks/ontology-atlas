import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import en from '../../../../../messages/en.json';
import type { Monitor } from '../../model/monitor-view';
import { monitorOf, sessionOf } from '../../model/monitor.fixture';
import { workDesk } from './desk';
import WorkScreen from './WorkScreen';

const [first, second] = ['first', 'second'].map((id, index): StartedTask => ({ ...startedTask, id, title: id, folder: `/sample/${id}`, startedAt: index, terminals: [] })) as [StartedTask, StartedTask];

let listed = [first, second];
const renamed = vi.hoisted(() => vi.fn(async () => ({ is: 'done' as const, value: null })));

vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<object>()),
  useLocalVault: () => ({ manifest: null }),
  useOpenFolderManifest: () => ({ docs: [] }),
}));
vi.mock('./desk', async () => {
  const { createWorkDesk } = await import('../../model/work/work-desk');
  const { scriptedStartedWork } = await import('@/shared/lib/started-work/started-work.fixture');
  const link = scriptedStartedWork({ list: async () => ({ is: 'done', value: listed }), rename: renamed });
  return { workDesk: createWorkDesk({ link, open: () => ({ library: { cols: 1, rows: 1 }, focus: vi.fn(), close: vi.fn() }), end: async () => undefined, runsProgram: async () => null, now: () => 0, newId: () => 'box' }) };
});

const rowOf = (key: string) => document.querySelector<HTMLElement>(`[data-row-button="${key}"]`)!;

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** One chosen session, read in the folder of `task`. */
function choosing(task: StartedTask, agent: Partial<RunningAgent> = {}): Monitor {
  const session = sessionOf(1, { folder: task.folder, ...agent });
  return monitorOf({ sessions: [session], selected: session, board: { groups: [{ key: 'working', agents: [session.agent] }], counts: { agents: 1, subagents: 0, worktrees: 1 } } });
}

it.each([[true, 1], [false, 0]])('marks what ended in the shown terminal as seen only in the front window (%s)', async (isInFront, times) => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(isInFront);
  await workDesk.refresh();
  const monitor = choosing(first, { state: 'finished', seenKey: 'end-1' });
  const onSeen = vi.fn();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={{ ...monitor, actions: { ...monitor.actions, onSeen } }} notice={null} chooseRepository={null} />
    </IntlProvider>,
  );
  await screen.findByTestId('work-task');
  expect(onSeen).toHaveBeenCalledTimes(times);
});

it('follows a session chosen elsewhere to its task, and moves no view when that session is later read in another folder', async () => {
  await workDesk.refresh();
  const at = (task: StartedTask) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={choosing(task)} notice={null} chooseRepository={null} />
    </IntlProvider>
  );
  const { rerender } = render(at(first));
  expect(await screen.findByTestId('work-task')).toHaveAttribute('data-task', 'first');
  rerender(at(second));
  expect(screen.getByTestId('work-task')).toHaveAttribute('data-task', 'first');
});

it('stands as it was left until the first look on coming back is done', async () => {
  await workDesk.refresh();
  const at = (monitor: Monitor) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={monitor} notice={null} chooseRepository={null} />
    </IntlProvider>
  );
  const rows = () => screen.getAllByTestId('work-row').map((row) => row.dataset.glide);
  const waits = choosing(first, { state: 'waitingAnswer', ask: { kind: 'outside', tool: 'claudeCode', waitsFor: 'answer', sinceMs: 0, folder: first.folder, step: null, terminal: null, push: null } as RunningAgent['ask'] });
  const board = { ...waits.board, groups: [{ key: 'needsYou' as const, agents: waits.board.groups[0]!.agents }] };
  const { unmount } = render(at({ ...waits, board, selected: null }));
  expect(rows(), 'who waits stands first').toEqual(['first', 'second']);
  fireEvent.click(rowOf('second'));
  unmount();
  const { rerender } = render(at(monitorOf({ reading: true })));
  expect(rows()).toEqual(['first', 'second']);
  rerender(at({ ...waits, board, selected: null }));
  expect(screen.getByTestId('work-task'), 'who waits longest opens').toHaveAttribute('data-task', 'first');
});

it('keeps the box a person opened before the first look was done', async () => {
  await workDesk.refresh();
  const at = (monitor: Monitor) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={monitor} notice={null} chooseRepository={null} />
    </IntlProvider>
  );
  const { rerender } = render(at(monitorOf({ reading: true })));
  fireEvent.click(screen.getByTestId('work-new'));
  rerender(at(monitorOf({ reading: false })));
  expect(screen.getByTestId('work-new-task')).toBeInTheDocument();
});

it.each(['failed', 'ready'] as const)('names what earlier tries left, each once, where the last one is %s', async (is) => {
  const before = { ...first };
  const phase: StartedTask['phase'] = is === 'ready' ? { is } : { is, ended: 'failed', said: [], left: { folder: null, branch: null } };
  Object.assign(first, { phase, leftBefore: [{ folder: '/sample/left', branch: 'fix-left' }, { folder: null, branch: 'fix-left' }] });
  await workDesk.refresh();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={monitorOf({})} notice={null} chooseRepository={null} />
    </IntlProvider>,
  );
  fireEvent.click(rowOf('first'));
  const stage = await screen.findByTestId('work-task');
  expect(stage).toHaveTextContent('/sample/left');
  expect(stage.textContent!.split('fix-left')).toHaveLength(2);
  Object.assign(first, before);
});

it('keeps the typing in the box as New is pressed on a screen without a task', async () => {
  listed = [];
  await workDesk.refresh();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={monitorOf({})} notice={null} chooseRepository={null} />
    </IntlProvider>,
  );
  const box = await screen.findByTestId('work-box-text');
  expect(box).toHaveFocus();
  screen.getByTestId('work-new').focus();
  fireEvent.click(screen.getByTestId('work-new'));
  expect(box).toHaveFocus();
  listed = [first, second];
});

it('says that a task of an earlier run is stopped, and calls it by the name a person gave it', async () => {
  const before = { ...first };
  Object.assign(first, { name: 'Pay page', canContinue: true });
  await workDesk.refresh();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={monitorOf({})} notice={null} chooseRepository={null} />
    </IntlProvider>,
  );
  fireEvent.click(rowOf('first'));
  const stage = await screen.findByTestId('work-task');
  expect(stage).toHaveTextContent(en.workStatus.startWork.stoppedHere);
  expect(screen.getAllByTestId('work-task-state')[0]).toHaveTextContent(en.workStatus.startWork.stopped);
  expect(screen.getByTestId('work-name')).toHaveTextContent('Pay page');
  fireEvent.click(screen.getByTestId('work-name'));
  fireEvent.click(screen.getByTestId('work-rename-press'));
  const field = screen.getByRole('textbox', { name: en.workStatus.startWork.rename });
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(renamed).toHaveBeenCalledWith('first', '');
  Object.assign(first, before);
});

it('offers no second Claude Code while one runs in the folder of a stopped task outside Atlas', async () => {
  const before = { ...first };
  Object.assign(first, { canContinue: true });
  await workDesk.refresh();
  const at = (monitor: Monitor) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={monitor} notice={null} chooseRepository={null} />
    </IntlProvider>
  );
  const { rerender } = render(at(choosing(first)));
  expect(await screen.findByTestId('work-stopped-here')).toHaveTextContent(en.workStatus.startWork.runsElsewhere);
  expect(screen.queryByTestId('work-continue')).toBeNull();
  rerender(at(monitorOf({})));
  expect(screen.getByTestId('work-continue')).toBeInTheDocument();
  Object.assign(first, before);
});

it('says that no conversation began where Atlas was closed before Claude Code started', async () => {
  const before = { ...first };
  Object.assign(first, { canContinue: true, conversation: 'neverBegan' });
  await workDesk.refresh();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={monitorOf({})} notice={null} chooseRepository={null} />
    </IntlProvider>,
  );
  fireEvent.click(rowOf('first'));
  expect(await screen.findByTestId('work-stopped-here')).toHaveTextContent(en.workStatus.startWork.neverBegan);
  Object.assign(first, before);
});

it('names who waits above a folded list, and opens it with one press', async () => {
  await workDesk.refresh();
  const waits = choosing(first, { state: 'waitingAnswer', ask: { kind: 'outside', tool: 'claudeCode', waitsFor: 'answer', sinceMs: 0, folder: first.folder, step: null, terminal: null, push: null } as RunningAgent['ask'] });
  const board = { ...waits.board, groups: [{ key: 'needsYou' as const, agents: waits.board.groups[0]!.agents }] };
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen monitor={{ ...waits, board, selected: null }} notice={null} chooseRepository={null} />
    </IntlProvider>,
  );
  fireEvent.click(rowOf('second'));
  expect(screen.queryByTestId('work-waiting'), 'the open list says it already').toBeNull();
  fireEvent.click(screen.getByTestId('work-panel-list'));
  expect(screen.queryByTestId('work-list')).toBeNull();
  const mark = screen.getByTestId('work-waiting');
  expect(mark).toHaveTextContent('first');
  fireEvent.click(mark);
  expect(screen.getByTestId('work-task')).toHaveAttribute('data-task', 'first');
  expect(screen.queryByTestId('work-waiting')).toBeNull();
});
