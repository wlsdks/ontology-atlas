import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { WorkRow } from '@/widgets/work-monitor';
import { monitorOf } from '@/widgets/work-monitor/model/monitor.fixture';

import en from '../../../../../../../messages/en.json';
import type { RowStanding } from '../../../../model/talk/row-standing';
import type { TaskRest } from '../../../../model/work/put-away';
import { WorkList, type WorkListProps } from '../../WorkList';
import { foldedProjects, listGrouping, openRestLines, putAwayAfter, tasksKeptInList } from '../list-view';

const words = en.workStatus.startWork.list;
const MINUTE = 60_000;
const START = 1_798_000_000_000;
let nowMs = START;
let isInFront = true;
const onChoose = vi.fn();

interface Task {
  id: string;
  /** Minutes before the start. */
  endedAgo?: number;
  isUnread?: boolean;
  wentWrong?: boolean;
  failed?: boolean;
  stands?: RowStanding;
  files?: number;
}

const read = (...ids: string[]): Task[] => ids.map((id, index) => ({ id, endedAgo: 120 + index }));

function drawTasks(first: Task[], patch: Partial<WorkListProps> = {}) {
  const list = (tasks: Task[], more: Partial<WorkListProps> = {}) => {
    const of = (row: WorkRow) => tasks.find(({ id }) => id === row.key)!;
    const restOf = (row: WorkRow): TaskRest | null => {
      const { endedAgo, isUnread = false, wentWrong = false, failed = false, stands } = of(row);
      return endedAgo === undefined || stands ? null : { endedAtMs: START - endedAgo * MINUTE, isUnread, failed, wentWrong };
    };
    return (
      <IntlProvider locale="en" messages={en}>
        <WorkList
          ref={createRef()}
          monitor={{ ...monitorOf(), root: startedTask.repository, nowMs }}
          list={{ rows: tasks.map(({ id }) => ({ kind: 'task', key: id, task: { ...startedTask, id, session: `session-${id}` }, session: null, here: [] })), elsewhere: [], inside: [] }}
          inTabs={[]}
          placeOf={() => startedTask.repository}
          chosen={null}
          standsOf={(row) => of(row).stands ?? { is: 'done', atMs: START }}
          cameOf={() => null}
          restOf={restOf}
          isRead
          areEndsTold
          isNewShown={false}
          width={{ width: 280, least: 240, most: 420, usual: 280, held: (width) => width, keep: vi.fn(), windowWidth: 1440, pageWidth: 1388 }}
          onWidth={vi.fn()}
          projects={[{ path: startedTask.repository, name: 'shop' }]}
          openFolder={null}
          branchOf={() => null}
          onOpenFolder={vi.fn()}
          onAddProject={vi.fn()}
          projectNameOf={() => 'shop'}
          agentNameOf={() => 'Claude Code'}
          tellsAccounts={false}
          continuesThere={null}
          state={{ endedAtMs: {}, refusal: null, stopping: new Set(), takenOffAtMs: {}, removed: {}, going: new Set(), notDeleted: new Set(), removing: new Set() }}
          spellOf={() => ({ doing: 'rests', isReopened: false })}
          leftOf={(row) => { const { files } = tasks.find(({ id }) => id === row.id)!; return files ? { is: 'uncommitted', count: files } : null; }}
          changesOf={() => null}
          nameOf={(row) => row.key}
          notice={null}
          onNew={vi.fn()}
          onChoose={onChoose}
          onContinue={vi.fn()}
          onPutBack={vi.fn()}
          beside={null}
          putsOf={() => []}
          onDrawn={vi.fn()}
          {...patch}
          {...more}
        />
      </IntlProvider>
    );
  };
  const { rerender } = render(list(first));
  return (tasks: Task[], minutesOn = 0, more: Partial<WorkListProps> = {}) => {
    nowMs = START + minutesOn * MINUTE;
    vi.setSystemTime(nowMs);
    act(() => rerender(list(tasks, more)));
  };
}

const inFull = () => screen.queryAllByTestId('work-row').map((row) => row.dataset.glide);
const low = () => screen.queryAllByTestId('work-rest-row').map((row) => row.dataset.restRow);
const line = () => screen.getByTestId('work-rest-line');
const pane = () => screen.getByTestId('work-rows');

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  nowMs = START;
  isInFront = true;
  vi.spyOn(document, 'hasFocus').mockImplementation(() => isInFront);
});
afterEach(() => {
  cleanup();
  act(() => {
    openRestLines.write([]);
    tasksKeptInList.write([]);
    foldedProjects.write([]);
    putAwayAfter.write('1h');
    listGrouping.write('project');
  });
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('counts the resting tasks of a project in one line, which opens in place with the newest first', () => {
  drawTasks([{ id: 'works', stands: { is: 'works' } }, { id: 'just', endedAgo: 1 }, { id: 'old', endedAgo: 4320 }, { id: 'newer', endedAgo: 130, files: 6 }]);
  expect(inFull()).toEqual(['works', 'just']);
  expect(line()).toHaveTextContent(/^2 resting tasks$/);
  expect(line()).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(line());
  expect(line()).toHaveAttribute('aria-expanded', 'true');
  expect(low()).toEqual(['newer', 'old']);
  expect(screen.getAllByTestId('work-rest-row').map((row) => row.textContent)).toEqual(['newer2 h ago6 files to commit', 'old3 days ago']);
  fireEvent.click(within(screen.getAllByTestId('work-rest-row')[1]!).getByRole('button'));
  expect(onChoose.mock.lastCall![0].key).toBe('old');
});

it('gives a result nobody looked at the whole time from when the window came to the front, and counts it then', () => {
  isInFront = false;
  const tasks: Task[] = [{ id: 'unread', endedAgo: 600, isUnread: true }, ...read('a', 'b')];
  const show = drawTasks(tasks);
  show(tasks, 90);
  expect(inFull()).toEqual(['unread']);
  isInFront = true;
  act(() => void window.dispatchEvent(new Event('focus')));
  show(tasks, 149);
  expect(inFull()).toEqual(['unread']);
  show(tasks, 150);
  act(() => void vi.advanceTimersByTime(600));
  expect(inFull()).toEqual([]);
  expect(line()).toHaveTextContent(/^3 resting tasks1 unread$/);
});

it('shows what went for a while, and then only its count', () => {
  const tasks: Task[] = [{ id: 'fresh', endedAgo: 1 }, ...read('a', 'b')];
  const show = drawTasks(tasks);
  show(tasks, 59);
  expect(inFull(), 'it keeps its place until it is there').toEqual(['fresh']);
  expect(line()).toHaveTextContent(/^2 resting tasks/);
  act(() => void vi.advanceTimersByTime(600));
  expect([inFull(), low()]).toEqual([[], ['fresh']]);
  expect(line()).toHaveTextContent(/^3 resting tasks/);
  act(() => void vi.advanceTimersByTime(3000));
  act(() => void vi.advanceTimersByTime(240));
  expect(low()).toEqual([]);
});

it('moves nothing while the hand is in the list, and says there who asks', () => {
  const tasks: Task[] = [{ id: 'fresh', endedAgo: 1 }, ...read('a', 'b', 'c')];
  const show = drawTasks(tasks);
  fireEvent.pointerDown(pane());
  const asking = tasks.map((task): Task => (task.id === 'a' ? { ...task, stands: { is: 'waits', ask: null } } : task));
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(0);
  show(asking, 0);
  fireEvent.pointerDown(pane());
  expect(inFull()).toEqual(['fresh']);
  expect(line()).toHaveTextContent(/^3 resting tasks1 waits for you$/);
  fireEvent.pointerLeave(pane());
  expect(inFull()).toEqual(['fresh', 'a']);
  expect(line()).toHaveTextContent(/^2 resting tasks$/);
});

it('never puts away the open one, one that failed or one the person keeps', () => {
  act(() => tasksKeptInList.write(['session-kept', 'gone']));
  const show = drawTasks([{ id: 'failed', endedAgo: 300, wentWrong: true }, ...read('open', 'kept', 'a', 'b')], { chosen: 'open' });
  expect(inFull()).toEqual(['failed', 'open', 'kept']);
  expect(tasksKeptInList.read(), 'a task that is gone is kept no more').toEqual(['session-kept']);
  show(read('open', 'kept', 'a', 'b'), 0, { chosen: null });
  act(() => void vi.advanceTimersByTime(600));
  expect(inFull()).toEqual(['kept']);
});

it('tells a failure as one in the line too, before the files it left', () => {
  drawTasks([{ id: 'failed', endedAgo: 300, failed: true, files: 2 }, ...read('a')]);
  fireEvent.click(line());
  const row = screen.getAllByTestId('work-rest-row').find((one) => one.dataset.restRow === 'failed')!;
  expect(row).toHaveTextContent(/^failed5 h agoFailed$/);
  expect(row.querySelector('[data-glyph]')).toHaveAttribute('data-glyph', 'stopped');
});

it('keeps a task opened in the open line where it is, and stands it in full once the line is closed', () => {
  const tasks = read('a', 'b', 'c');
  const show = drawTasks(tasks);
  fireEvent.click(line());
  show(tasks, 0, { chosen: 'b' });
  expect([inFull(), low()]).toEqual([[], ['a', 'b', 'c']]);
  expect(within(screen.getAllByTestId('work-rest-row')[1]!).getByRole('button')).toHaveAttribute('aria-current', 'true');
  fireEvent.pointerDown(pane());
  fireEvent.click(line());
  expect([inFull(), low()], 'in sight while the hand is there').toEqual([[], ['b']]);
  fireEvent.pointerLeave(pane());
  expect([inFull(), low()]).toEqual([['b'], []]);
  expect(line()).toHaveTextContent(/^2 resting tasks$/);
});

it('keeps the one low row of a project in place as it is opened', () => {
  const show = drawTasks(read('a'));
  show(read('a'), 0, { chosen: 'a' });
  expect([inFull(), low()]).toEqual([[], ['a']]);
});

it('offers the time before the projects, however many there are', () => {
  drawTasks(read('a'), { projects: ['shop', 'api'].map((name) => ({ path: `/probe/${name}`, name })) });
  fireEvent.click(screen.getByTestId('work-list-options'));
  const before = screen.getByText(words.putAway).compareDocumentPosition(screen.getByText(words.shownProjects));
  expect(before & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('stands a task that answered under Resting, also where nothing but its conversation tells of it', () => {
  act(() => listGrouping.write('state'));
  drawTasks([{ id: 'just', endedAgo: 1 }], { spellOf: () => ({ doing: 'starts', isReopened: false }) });
  expect(within(screen.getByRole('region', { name: words.rests })).getAllByTestId('work-row')).toHaveLength(1);
});

it('lets one task stand as its own low row, and every one in full under Never', () => {
  drawTasks([{ id: 'works', stands: { is: 'works' } }, ...read('a')]);
  expect(screen.queryByTestId('work-rest-line')).toBeNull();
  expect(low()).toEqual(['a']);
  fireEvent.click(screen.getByTestId('work-list-options'));
  expect(screen.getByRole('menuitemradio', { name: words.putAwayAfter['1h'] })).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(screen.getByRole('menuitemradio', { name: words.putAwayAfter.never }));
  expect([inFull(), low()]).toEqual([['works', 'a'], []]);
});

it('has one line for all at the end of Resting where the list is grouped by state', () => {
  act(() => listGrouping.write('state'));
  drawTasks([{ id: 'works', stands: { is: 'works' } }, { id: 'just', endedAgo: 1 }, ...read('a', 'b')]);
  const resting = screen.getByRole('region', { name: words.rests });
  expect(within(resting).getAllByTestId('work-row')).toHaveLength(1);
  expect(within(resting).getByTestId('work-rest-line')).toHaveTextContent(/^2 resting tasks$/);
});
