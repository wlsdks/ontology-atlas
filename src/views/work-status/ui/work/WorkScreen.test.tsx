import { cleanup, render, screen } from '@testing-library/react';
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

vi.mock('./desk', async () => {
  const { createWorkDesk } = await import('../../model/work/work-desk');
  const { scriptedStartedWork } = await import('@/shared/lib/started-work/started-work.fixture');
  const link = scriptedStartedWork({ list: async () => ({ is: 'done', value: [first, second] }) });
  return { workDesk: createWorkDesk({ link, open: () => ({ library: { cols: 1, rows: 1 }, focus: vi.fn(), close: vi.fn() }), end: async () => undefined, runsProgram: async () => null, now: () => 0, newId: () => 'box' }) };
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
