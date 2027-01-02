import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import type { OpenAsk, TaskAsk, TaskAsksSnapshot } from '@/shared/contract/task-asks';
import type { WorktreeRow } from '@/shared/contract/work-status';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { RunningAgent, RunningAsk } from '@/shared/lib/work-status/signals/running-board';

import en from '../../../../../messages/en.json';
import type { RowStanding } from '../../model/talk/row-standing';
import type { TaskChangesRead } from '../../model/work/changes-reader';
import type { LeftInRow } from '../../model/work/left-to-do';
import { changesIn, counted, folder } from '../../model/work/task-changes.fixture';
import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import type { ListRow, WorkRow } from '@/widgets/work-monitor';
import { endOf, none, NOW_MS, notSaid, reportOf } from './came/came.fixture';
import { rowCameOf, type RowCame } from './came/what-came';
import { taskNotes } from './file/task-notes';
import { hiddenProjects } from './list/list-view';
import type { TaskSpell } from './TaskState';
import { WorkList } from './WorkList';

const rust = vi.hoisted(() => ({ reader: null as null | { onSnapshot: (snapshot: TaskAsksSnapshot) => void } }));
vi.mock('@/widgets/work-monitor/model/ask/page-asks', async () => {
  const { createTaskAsks } = await import('@/widgets/work-monitor/model/ask/task-asks');
  return { pageAsks: createTaskAsks({ read: (reader) => ((rust.reader = reader), () => {}), send: () => Promise.resolve('done') }) };
});

const outside: RunningAsk = { kind: 'outside', tool: 'claudeCode', waitsFor: 'approval', terminal: null, folder: '/sample/repo', question: 'Go on?', push: null, step: null, sinceMs: 0 };
const atlas: RunningAsk = { kind: 'atlas', waitKey: 's:1', question: { kind: 'command' }, line: null, command: 'ls', path: null, notCommitted: null, choices: ['allow_once', 'reject_once'], openThere: false, folder: null, sinceMs: 0 };
const waiting = (number: number, ask: RunningAsk): ListRow => ({ ...sessionOf(number, { group: 'needsYou', state: ask.kind === 'atlas' ? 'asks' : 'waitingApproval', ask } satisfies Partial<RunningAgent>), group: 'needsYou' });
const taskRow = (session: ListRow | null): WorkRow => ({ kind: 'task', key: startedTask.id, task: startedTask, session, here: [] });

/** What every task of the list left. */
let left: LeftInRow | null = null;
afterEach(() => void (left = null));

function drawList(rows: WorkRow[], continuesThere: string | null = null, changes: TaskChangesRead | null = null, spell: Partial<TaskSpell> = {}, open: { chosen: string; stands: RowStanding; readAtMs?: number } | null = null, came: RowCame | null = null, takenOffAtMs: Record<string, number> = {}) {
  const list = (shown: WorkRow[], elsewhere: ListRow[] = [], inTabs: ListRow[] = []) => (
    <IntlProvider locale="en" messages={en}>
      <WorkList
        ref={createRef()}
        monitor={{ ...monitorOf(), worktrees: [{ id: 'main', mainCheckout: true } as WorktreeRow], root: startedTask.repository, sessionsReadAtMs: open?.readAtMs ?? 0 }}
        list={{ rows: shown, elsewhere, inside: [] }}
        inTabs={inTabs}
        placeOf={() => startedTask.repository}
        chosen={open?.chosen ?? null}
        standsOf={() => open?.stands ?? null}
        cameOf={() => came}
        restOf={() => null}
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
        projectNameOf={(path) => path.split('/').at(-1)!}
        agentNameOf={() => 'Claude Code'}
        tellsAccounts={false}
        continuesThere={continuesThere}
        state={{ endedAtMs: {}, refusal: null, stopping: new Set(), takenOffAtMs, removed: {}, going: new Set(), notDeleted: new Set(), removing: new Set() }}
        spellOf={() => ({ doing: 'rests', isReopened: false, ...spell })}
        leftOf={() => left}
        changesOf={() => changes}
        nameOf={(row) => row.key}
        notice={null}
        onNew={vi.fn()}
        onChoose={vi.fn()}
        onContinue={vi.fn()}
        onPutBack={vi.fn()}
        beside={null}
        putsOf={() => []}
        onDrawn={vi.fn()}
      />
    </IntlProvider>
  );
  const { rerender } = render(list(rows));
  return { show: (next: WorkRow[], elsewhere?: ListRow[], inTabs?: ListRow[]) => rerender(list(next, elsewhere, inTabs)) };
}

const rows = () => screen.getAllByTestId('work-row');
const glyphs = () => [...document.querySelectorAll<HTMLElement>('[data-glyph]')].map(({ dataset }) => dataset.glyph);
const asks = (command: string | null, description: string | null = null) => waiting(1, { ...outside, step: command === null ? null : { step: { line: { words: [], full: command, description, scriptLines: null, kind: null } } } } as unknown as RunningAsk);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('writes the whole command a waiting agent asks about, and of a longer one the note and the length, never a part', () => {
  const push = 'git push -u origin fix/session-list-config-homes';
  const { show } = drawList([taskRow(asks(push))]);
  expect(screen.getByTestId('work-asked-command')).toHaveTextContent(new RegExp(`^${push}$`));
  const long = `curl ${'x'.repeat(200)}`;
  show([taskRow(asks(long))]);
  expect(screen.queryByTestId('work-asked-command')).toBeNull();
  expect(screen.getByTestId('work-asked').textContent).toBe('It wants to run a command205 characters, read in its terminal');
  show([taskRow(asks(long, 'Fetch the price list'))]);
  expect(screen.getByTestId('work-asked').textContent).toBe("Fetch the price listIts note, 205-character command");
});

it('asks the question itself where no command is known, or where the last command is not what it asks about', () => {
  const { show } = drawList([taskRow(asks(null))]);
  expect(screen.getByTestId('work-asked')).toHaveTextContent('Go on?');
  const asked = asks('ls');
  show([taskRow(waiting(1, { ...asked.agent.ask, waitsFor: 'answer' } as RunningAsk))]);
  expect(screen.getByTestId('work-asked')).toHaveTextContent('Go on?');
});

it('says a new state at once under the hand, while no row moves or changes its height', () => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(48);
  const works = (key: string): WorkRow => ({ kind: 'task', key, task: { ...startedTask, id: key }, session: null, here: [] });
  const asking = { ...works('b'), session: asks('ls') };
  const { show } = drawList([works('a'), works('b')]);
  fireEvent.pointerDown(rows()[1]!);
  show([asking, works('a')]);
  expect(rows().map((row) => row.dataset.glide)).toEqual(['a', 'b']);
  expect(rows()[1]).toHaveAttribute('data-waits', 'true');
  expect(rows()[1]!.style.height).toBe('48px');
  expect(screen.queryByTestId('work-asked-command'), 'it grows only once the hand is gone').toBeNull();
  fireEvent.pointerLeave(screen.getByTestId('work-rows'));
  expect(rows().map((row) => row.dataset.glide)).toEqual(['b', 'a']);
  expect(rows()[0]!.style.height).toBe('');
  expect(screen.getByTestId('work-asked-command')).toHaveTextContent('ls');
});

it('shows a hidden project again while a task just deleted in it can be put back, and offers it in the menu though it is the only one', () => {
  act(() => hiddenProjects.write([startedTask.repository]));
  onTestFinished(() => hiddenProjects.write([]));
  drawList([taskRow(null)]);
  expect(screen.queryByTestId('work-project-group')).toBeNull();
  fireEvent.click(screen.getByTestId('work-list-options'));
  expect(screen.getByRole('menuitemcheckbox', { name: 'shop' })).toHaveAttribute('aria-checked', 'false');
  cleanup();
  drawList([taskRow(null)], null, null, {}, null, null, { [startedTask.id]: FIXTURE_NOW_MS });
  expect(screen.getByTestId('work-project-group')).toBeInTheDocument();
});

it('keeps an answered session in its place under the hand, saying what it does now', () => {
  const session = waiting(2, atlas);
  const { show } = drawList([{ kind: 'session', key: session.key, session }, taskRow(null)]);
  fireEvent.pointerDown(rows()[0]!);
  show([taskRow(null)], [{ ...session, ...sessionOf(2, { state: 'working' }) } as ListRow]);
  expect(rows()[0]!.dataset.glide).toBe(session.key);
  expect(rows()[0]).not.toHaveAttribute('data-waits');
  fireEvent.pointerLeave(screen.getByTestId('work-rows'));
  expect(rows().map((row) => row.dataset.glide), 'it goes to the others that Atlas did not start').toEqual([startedTask.id, session.key]);
});

it('lists agents of other terminals under their own heading by number, and one of Atlas above it', () => {
  const at = (number: number, tool: RunningAgent['tool']) => ({ ...sessionOf(number, { tool }), group: 'working' }) as ListRow;
  const { show } = drawList([taskRow(null)]);
  expect(screen.queryByTestId('work-elsewhere')).toBeNull();
  show([taskRow(null)], [at(3, 'claudeCode'), at(2, 'atlas'), at(1, 'codex')]);
  expect(rows().map((row) => row.dataset.glide)).toEqual([startedTask.id, 'k2', 'k1', 'k3']);
  expect(within(screen.getByTestId('work-elsewhere')).getAllByTestId('work-row')).toHaveLength(2);
  expect(screen.getByRole('region', { name: en.workStatus.startWork.elsewhere })).toBeInTheDocument();
});

it('says since when an agent elsewhere runs one step or began none, from five minutes on', () => {
  const step = (startedAgoMs: number, endedAgoMs: number | null) => ({ tool: 'Bash', line: { words: ['ls'], full: 'ls', description: null, scriptLines: null, kind: null }, startedAtMs: FIXTURE_NOW_MS - startedAgoMs, endedAtMs: endedAgoMs === null ? null : FIXTURE_NOW_MS - endedAgoMs, failed: false });
  const at = (...ago: [number, number | null]) => ({ ...sessionOf(1, { recent: [step(...ago)] as unknown as RunningAgent['recent'] }), group: 'working' }) as ListRow;
  const { show } = drawList([]);
  const said = () => rows()[0]!.textContent;
  show([], [at(299_000, null)]);
  expect(said()).not.toContain('min');
  show([], [at(3_000_000, null)]);
  expect(said()).toContain('50 min');
  expect(said()).not.toContain('ago');
  show([], [at(600_000, 540_000)]);
  expect(said()).toContain('9 min ago');
});

it('writes the name of what ended unseen as strongly as a chosen one, unlike a resting one', () => {
  const at = (state: RunningAgent['state']) => taskRow({ ...sessionOf(1, { state }), group: 'idle' } as ListRow);
  const name = () => screen.getByText(startedTask.id).className;
  const { show } = drawList([at('finished')]);
  expect(name()).toContain('--color-text-primary');
  show([at('idle')]);
  expect(name()).toContain('--color-text-secondary');
});

it('calls an agent that Continue opened and nobody has written to yet idle, never finished', () => {
  const at = (state: RunningAgent['state']) => taskRow({ ...sessionOf(1, { state }), group: 'idle' } as ListRow);
  const { show } = drawList([at('idle')], null, changesIn([{ of: folder('src'), files: [counted('src/a.ts', 7, 1)] }]), { isReopened: true });
  const said = () => screen.getByTestId('work-task-state');
  expect(said()).toHaveTextContent(/^Idle$/);
  show([at('finished')]);
  expect(said()).toHaveTextContent(/^Idle$/);
  expect(glyphs()).toEqual(['idle']);
  expect(screen.getByTestId('work-lines'), 'what it changed before still stands').toHaveTextContent('+7−1');
  expect(screen.getByText(startedTask.id).className).toContain('--color-text-secondary');
  show([at('working')]);
  expect(said()).toHaveTextContent(/^Working/);
});

it.each([[null, 1], [startedTask.id, 0]])('offers Continue in the row only where the stage does not (%s)', (continuesThere, times) => {
  drawList([{ kind: 'task', key: startedTask.id, task: { ...startedTask, terminals: [], canContinue: true }, session: null, here: [] }], continuesThere);
  expect(screen.queryAllByTestId('work-row-continue')).toHaveLength(times);
});

it('writes the changed lines of a task once its agent has finished, and not while it works', () => {
  const changes = changesIn([{ of: folder('src'), files: [counted('src/a.ts', 214, 8)] }]);
  const at = (state: RunningAgent['state']) => taskRow({ ...sessionOf(1, { state }), group: 'idle' } as ListRow);
  const { show } = drawList([at('finished')], null, changes);
  expect(screen.getByTestId('work-lines')).toHaveTextContent('+214−8');
  show([at('working')]);
  expect(screen.queryByTestId('work-lines')).toBeNull();
});

it('sends the person to the terminal of an agent nothing is heard of, and does not say that it works', () => {
  drawList([taskRow(null)], null, null, { doing: 'unheard' });
  expect(screen.getByTestId('work-task-state')).toHaveTextContent(/^Look at its terminal$/);
  expect(glyphs()).toEqual([]);
});

it('says where to answer a request nobody can name', () => {
  const unnamed = waiting(1, { ...outside, question: null } as RunningAsk);
  drawList([taskRow(unnamed)]);
  expect(screen.getByTestId('work-asked')).toHaveTextContent(/^Answer in its terminal$/);
});

it.each(['working', 'finished'] as const)('says that the folder of an agent still %s is not in place', (state) => {
  const session = { ...sessionOf(1, { state }), group: 'working' } as ListRow;
  drawList([{ kind: 'task', key: startedTask.id, task: { ...startedTask, place: { is: 'gone', branchIsThere: true } }, session, here: [] }]);
  expect(screen.getByTestId('work-task-state')).toHaveTextContent(/^Worktree not in place$/);
  expect(glyphs()).toEqual(['stopped']);
});

it("tells of a request in its row before Claude Code's own list does", () => {
  const finished = { ...sessionOf(1, { state: 'finished' }), group: 'finished' } as ListRow;
  const asked = (...asks: TaskAsk[]) => act(() => rust.reader!.onSnapshot({ asks, standings: [] }));
  drawList([taskRow(finished)]);
  expect(glyphs()).toEqual(['done']);
  asked({ id: 'one', task: startedTask.id, terminal: 't', askedAt: '2026-12-25T10:00:00.000Z', elsewhere: null, what: { kind: 'command', command: 'ls', description: null, inBackground: false, limitMs: null, others: [] } });
  expect(glyphs()).toEqual(['waits']);
  expect(screen.getByTestId('work-task-state')).toHaveTextContent('It wants to run a command');
  asked();
  expect(glyphs()).toEqual(['done']);
});

describe('the row of the open task', () => {
  const nowMs = monitorOf().nowMs;
  const openAsk: OpenAsk = { id: 'a', askedAt: null, answerable: 'here', step: null, helper: null, elsewhere: null, tool: 'AskUserQuestion', isAtlas: false, what: { kind: 'choice', questions: [{ text: 'Which?', takesSeveral: false, options: [] }] }, offers: [] };
  const atWork = (): ListRow => ({ ...sessionOf(1, { state: 'working', group: 'working' }), group: 'working' });
  const said = () => [rows()[0]!.querySelector('[data-glyph]')!.getAttribute('data-glyph'), screen.getAllByTestId('work-task-state')[0]!.textContent];

  it.each<[RowStanding, string, RegExp]>([
    [{ is: 'waits', ask: openAsk }, 'waits', /^It asks you to choose$/],
    [{ is: 'waits', ask: null }, 'waits', /terminal/],
    [{ is: 'done', atMs: nowMs - 120_000 }, 'done', /^finished 2 min ago$/],
    [{ is: 'failed', atMs: nowMs - 120_000 }, 'stopped', /^failed · 2 min ago$/],
    [{ is: 'failed', atMs: null }, 'stopped', /failed|error/i],
    [{ is: 'stopped', atMs: nowMs - 32 * 60_000 }, 'stopped', /^Stopped 32 min ago/],
    [{ is: 'stopped', atMs: null }, 'stopped', /^Stopped$/],
    [{ is: 'works' }, 'works', /./],
  ])('says what its conversation says, whatever Monitor read: %o', (stands, glyph, words) => {
    drawList([taskRow(atWork())], null, null, {}, { chosen: startedTask.id, stands });
    expect(said()[0]).toBe(glyph);
    expect(said()[1]).toMatch(words);
  });

  it.each([
    ['just after the answer', 5_000, 2_000, ['done', 'finished 5 s ago']],
    ['later, by a list from before the answer', 120_000, -3_000, ['done', 'finished 2 min ago']],
    ['later, by a list that has not changed since', 120_000, 2_000, ['waits', 'Answer in Claude Code']],
  ])('tells a wait that is listed %s', (_when, sinceDone, listedAfter, row) => {
    const atMs = nowMs - sinceDone;
    const session = waiting(1, { ...outside, waitsFor: 'answer', question: null });
    drawList([taskRow(session)], null, null, {}, { chosen: startedTask.id, stands: { is: 'done', atMs }, readAtMs: atMs + listedAfter });
    expect(said()).toEqual(row);
  });

  it('says it of a row that is not open too', () => {
    drawList([taskRow(atWork())], null, null, {}, { chosen: 'another', stands: { is: 'done', atMs: nowMs - 120_000 } });
    expect(said()).toEqual(['done', 'finished 2 min ago']);
  });
});

describe('what came of a task, in its row', () => {
  const words = (kind: 'yes' | 'no', patch: Parameters<typeof reportOf>[0]) => {
    drawList([taskRow(null)], null, null, {}, null, rowCameOf(endOf({ told: { kind: 'report', report: reportOf({ whole: kind, ...patch }) } }), false));
    const said = screen.getByTestId('work-task-state').textContent;
    cleanup();
    return said;
  };

  it('says how much was left out and not checked, and of a cut report only that there is some', () => {
    expect(words('yes', {})).toBe('1 left out, 2 not checked');
    expect(words('yes', { leftOut: none })).toBe('2 not checked');
    expect(words('no', {})).toBe('some left out, some not checked');
    expect(words('no', { notChecked: none })).toBe('some left out');
  });

  it('never words what the agent did not say as nothing', () => {
    expect(words('yes', { leftOut: none, notChecked: none })).toBe('says nothing is missing');
    expect(words('yes', { leftOut: none, notChecked: notSaid })).toBe('does not say what it checked');
    expect(words('yes', { leftOut: notSaid, notChecked: none })).toBe('does not say what it left out');
    expect(words('yes', { leftOut: notSaid, notChecked: notSaid })).toBe('does not say what is missing');
    expect(words('yes', { notChecked: notSaid })).toBe('1 left out, does not say what it checked');
  });

  it('gives the line back to what changed once it was read', () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW_MS);
    const changes = changesIn([{ of: folder('src'), files: [counted('src/a.ts', 3, 1)] }]);
    const finished: ListRow = { ...sessionOf(1, { state: 'finished' }), group: 'finished' };
    drawList([taskRow(finished)], null, changes, {}, null, rowCameOf(endOf(), false));
    expect(screen.queryByTestId('work-lines')).toBeNull();
    cleanup();
    drawList([taskRow(finished)], null, changes, {}, null, rowCameOf(endOf({ settled: 'read' }), false));
    expect(document.querySelector('[data-glyph]')).toHaveAttribute('data-quiet');
    expect(screen.getByTestId('work-lines')).toBeInTheDocument();
  });
});

it('folds a project under its name with the number that waits, and groups by state', () => {
  const { show } = drawList([taskRow(waiting(1, outside))]);
  const fold = () => screen.getByTestId('work-project-fold');
  expect(screen.queryByTestId('work-project-waits')).toBeNull();
  fireEvent.click(fold());
  expect(fold()).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByTestId('work-row')).toBeNull();
  expect(screen.getByTestId('work-project-waits')).toHaveTextContent('1');
  fireEvent.click(fold());
  show([taskRow(null)]);
  expect(rows()).toHaveLength(1);
  expect(screen.getByTestId('work-row-agent')).toHaveTextContent('Claude Code');
  fireEvent.click(screen.getByTestId('work-list-options'));
  show([taskRow(waiting(1, outside))]);
  fireEvent.click(screen.getByRole('menuitemradio', { name: en.workStatus.startWork.list.byState }));
  expect(screen.getByRole('region', { name: en.workStatus.startWork.list.waits })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('menuitemradio', { name: en.workStatus.startWork.list.byProject }));
});

it('puts an agent of the project\u2019s own folder on its line, before the worktrees beside it', () => {
  const { show } = drawList([taskRow(null)]);
  show([taskRow(null)], [], [{ ...sessionOf(7, { terminal: 'atlas', worktreeId: 'main' }), group: 'working' }]);
  expect(rows().map((row) => row.querySelector<HTMLElement>('[data-stem]')?.dataset.stem)).toEqual(['own', 'worktree']);
  expect(within(screen.getByTestId('work-project-group')).getAllByTestId('work-row')).toHaveLength(2);
});

describe('what a task left', () => {
  const finished: ListRow = { ...sessionOf(1, { state: 'finished' }), group: 'finished' };
  const glyph = () => screen.getByTestId('work-row').querySelector('[data-glyph]')?.getAttribute('data-glyph');
  const says = () => screen.getByTestId('work-task-state').textContent;

  it.each<[LeftInRow, string, string]>([
    [{ is: 'uncommitted', count: 3 }, '3 files to commit', 'left'],
    [{ is: 'here', count: 1 }, '1 commit to push', 'left'],
    [{ is: 'pushed', count: 2 }, '2 commits to merge', 'left'],
    [{ is: 'merged' }, 'merged', 'done'],
    [{ is: 'unchanged' }, 'no changes', 'idle'],
  ])('stands in its row once its agent rests: %o', (is, words, mark) => {
    left = is;
    drawList([taskRow(finished)], null, null, {}, null, rowCameOf(endOf({ told: { kind: 'words', text: 'Done.', whole: 'yes' } }), true));
    expect([says(), glyph()], 'nobody looked at it').toEqual([words, 'done']);
    cleanup();
    drawList([taskRow(finished)], null, null, {}, null, rowCameOf(endOf({ settled: 'read' }), true));
    expect([says(), glyph()]).toEqual([words, mark]);
  });

  it('comes after the notes its agent was not sent', () => {
    left = { is: 'uncommitted', count: 3 };
    const lines = [{ before: null, after: 2, change: 'added' as const, text: 'x' }];
    taskNotes.change(startedTask.id, () => ({ notes: [], writing: { path: 'a.ts', lines, words: 'Why?', id: 'one' } }));
    drawList([taskRow(finished)], null, null, {}, null, rowCameOf(endOf({ settled: 'read' }), true));
    expect([says(), glyph()]).toEqual(['1 note not sent', 'left']);
    cleanup();
    drawList([taskRow(finished)], null, null, {}, { chosen: startedTask.id, stands: { is: 'stopped', atMs: null } });
    expect(says(), 'an agent that the person stopped').toBe('1 note not sent');
    cleanup();
    drawList([taskRow(finished)], null, null, {}, null, rowCameOf(endOf({ settled: 'read' }), true));
    act(() => taskNotes.forget(startedTask.id));
    expect(says()).toBe('3 files to commit');
  });

  it('is told neither before a report that names something missing nor over a failure, a wait or work', () => {
    left = { is: 'here', count: 1 };
    drawList([taskRow(finished)], null, null, {}, null, rowCameOf(endOf({ told: { kind: 'report', report: reportOf() } }), false));
    expect(says()).toContain('left out');
    cleanup();
    drawList([taskRow(waiting(1, outside))]);
    expect(glyph()).toBe('waits');
    cleanup();
    drawList([taskRow(finished)], null, null, {}, { chosen: startedTask.id, stands: { is: 'failed', atMs: null } });
    expect(glyph()).toBe('stopped');
    cleanup();
    drawList([taskRow({ ...finished, agent: { ...finished.agent, state: 'working' } })]);
    expect(glyph()).toBe('works');
  });

  it('is waited for with a quiet check and how long ago the agent answered', () => {
    drawList([taskRow(finished)], null, null, {}, null, rowCameOf(endOf({ settled: 'read' }), true));
    expect(screen.getByTestId('work-row').querySelector('[data-glyph]')).toHaveAttribute('data-quiet', 'true');
    expect(says()).toMatch(/ago$/);
  });
});
