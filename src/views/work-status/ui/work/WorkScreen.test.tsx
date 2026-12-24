import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const focusOf = vi.hoisted(() => new Map<string, () => void>());
// The stage's own words and the desk are what counts here, not the drawing of a terminal.
vi.mock('@/widgets/terminal', async (original) => ({ ...(await original<object>()), TerminalPane: () => <textarea aria-label="terminal" /> }));
vi.mock('./desk', async () => {
  const { createWorkDesk } = await import('../../model/work/work-desk');
  const { scriptedStartedWork } = await import('@/shared/lib/started-work/started-work.fixture');
  const link = scriptedStartedWork({ list: async () => ({ is: 'done', value: listed }) });
  return { workDesk: createWorkDesk({ link, open: (id) => ({ library: { cols: 1, rows: 1 }, focus: () => focusOf.get(id)?.(), close: vi.fn() }), end: async () => undefined, runsProgram: async () => null, now: () => 0, newId: () => 'box' }) };
});

afterEach(cleanup);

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
  fireEvent.click(screen.getByTitle('second'));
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
  fireEvent.click(screen.getAllByTitle('first')[0]!);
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

const screenOf = (monitor: Monitor = monitorOf({}), unusable?: Parameters<typeof WorkScreen>[0]['unusable']) => (
  <IntlProvider locale="en" messages={en}>
    <WorkScreen monitor={monitor} notice={null} chooseRepository={null} unusable={unusable} />
  </IntlProvider>
);
const words = en.workStatus.startWork;

it('keeps the tasks and the one in front beside a folder that cannot be used', async () => {
  const unusable = { says: 'plain is not a Git repository', withoutTasks: <p>whole stage</p>, unknown: null };
  listed = [first];
  await workDesk.refresh();
  const { unmount } = render(screenOf(monitorOf({ sessions: [] }), unusable));
  fireEvent.click(screen.getAllByTitle('first')[0]!);
  expect(await screen.findByTestId('work-task')).toHaveAttribute('data-task', 'first');
  expect(screen.queryByTestId('work-computer'), 'a line with no figure and a door to nothing').toBeNull();
  fireEvent.click(screen.getByTestId('work-new'));
  expect(screen.getByRole('alert')).toHaveTextContent(unusable.says);
  unmount();
  listed = [];
  await workDesk.refresh();
  render(screenOf(monitorOf({}), unusable));
  expect(screen.getByText('whole stage')).toBeInTheDocument();
});

const ended = { id: 't-ended', kind: 'claude', isRunning: true, agent: { is: 'ended', status: 0 } } as const;

it.each([
  ['was never sent', { holdsMessage: true, unsent: 'fix login' }, words.agentEndedUnsent],
  ['may have been sent and no conversation was seen', { unsent: 'fix login' }, words.agentEndedUnseen],
  ['began a conversation', {}, words.agentEnded],
])('says of an agent that ended after its message %s only what is known', async (_, over, says) => {
  listed = [{ ...first, canContinue: true, terminals: [ended], ...over }];
  await workDesk.refresh();
  render(screenOf());
  fireEvent.click(screen.getAllByTitle('first')[0]!);
  const strip = await screen.findByTestId('work-agent-ended');
  expect(strip).toHaveTextContent(says);
  expect(strip.textContent!.includes('fix login')).toBe(says === words.agentEndedUnseen);
});

it('stops saying the conversation was not found once the new one has an answer', async () => {
  const running = { ...ended, id: 't-new', agent: { is: 'running' } } as const;
  listed = [{ ...first, conversationNotFound: true, terminals: [running] }];
  await workDesk.refresh();
  const { rerender } = render(screenOf());
  fireEvent.click(screen.getAllByTitle('first')[0]!);
  expect(await screen.findByTestId('work-not-found')).toBeInTheDocument();
  rerender(screenOf(choosing(first, { model: 'claude-opus' })));
  expect(screen.queryByTestId('work-not-found')).toBeNull();
});

it('numbers Claude Code only beside another of its own', async () => {
  const [left, live] = [{ ...ended, id: 't-left' }, { ...ended, id: 't-now', agent: { is: 'running' } }] as const;
  const names = () => screen.getAllByTestId('work-tab').map(({ textContent }) => textContent);
  listed = [{ ...first, terminals: [left, live] }];
  await workDesk.refresh();
  render(screenOf());
  fireEvent.click(screen.getAllByTitle('first')[0]!);
  await waitFor(() => expect(names()).toEqual(expect.arrayContaining(['Claude Code', 'Claude Code 2'])));
  listed = [{ ...first, terminals: [live] }];
  await workDesk.refresh();
  await waitFor(() => expect(names()).toEqual(['Claude Code']));
});

it('gives the terminal its focus back on return, and only where the person had it there', async () => {
  const focus = vi.fn();
  focusOf.set('t-live', focus);
  listed = [{ ...first, terminals: [{ ...ended, id: 't-live', agent: { is: 'running' } }] }];
  await workDesk.refresh();
  const one = render(screenOf());
  fireEvent.click(screen.getAllByTitle('first')[0]!);
  (await screen.findByLabelText('terminal')).focus();
  one.unmount();
  focus.mockClear();
  const two = render(screenOf());
  expect(focus).toHaveBeenCalledOnce();
  screen.getByTestId('work-new').focus();
  two.unmount();
  focus.mockClear();
  render(screenOf());
  expect(focus).not.toHaveBeenCalled();
});
