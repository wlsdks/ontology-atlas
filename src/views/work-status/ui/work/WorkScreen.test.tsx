import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';

import { startedTask, twoVersions } from '@/shared/lib/started-work/started-work.fixture';
import type { SavedRules } from '@/shared/contract/new-tasks';
import type { Opened } from '@/shared/contract/projects-folder';
import type { TaskEnd } from '@/shared/contract/task-asks';
import type { AccountRefusal } from '@/shared/lib/agent-accounts/agent-accounts-link';
import type { LostLine, RulesUnusable, StartedTask, TaskAccount } from '@/shared/lib/started-work/started-work-link';
import { arrivingSession } from '@/shared/lib/navigation/session-arrival';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import { newWorktreeWindow } from '@/shared/lib/work-status/new-worktree-window';
import { useWorkInTheBar } from '@/shared/lib/work-status/work-in-the-bar';
import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import { buildOutputAnswers } from '@/tests/helpers/build-output-answers';

import { withProgram } from '@/shared/lib/started-work/with-program.fixture';
import en from '../../../../../messages/en.json';
import type { Monitor } from '@/widgets/work-monitor';
import { monitorOf, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import type { RowStanding } from '../../model/talk/row-standing';
import type { Hearing } from '../../model/talk/talk-place';
import { AGENT_IN_A_TAB } from '../../model/work/project-desk.fixture';
import { endOf } from './came/came.fixture';
import { addedProjects } from '../../model/work/added-projects';
import { NEW_TASK } from '../../model/work/start-boxes';
import { projectDesk, workDesk } from './desk';
import { hiddenProjects } from './list/list-view';
import WorkScreen from './WorkScreen';
import { talkBoxes } from '@/features/talk-box';

const rowOf = (key: string) => document.querySelector<HTMLElement>(`[data-row-button="${key}"]`)!;

const [first, second] = ['first', 'second'].map((id, index): StartedTask => ({ ...startedTask, id, title: id, folder: `/sample/${id}`, startedAt: index, terminals: [] })) as [StartedTask, StartedTask];

let listed = [first, second];
const BESIDE: LostLine[] = [{ id: 'd1', why: 'damaged' }, { id: 'n1', why: 'writtenByNewerAtlas' }, { id: 'n2', why: 'writtenByNewerAtlas' }];
let unreadLines = BESIDE;

vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<object>()),
  useLocalVault: () => ({ manifest: null }),
  useConceptTitles: () => new Map(),
  useOpenFolderManifest: () => ({ docs: [] }),
  useLocalVaultState: () => ({ handle: null }),
}));
const saved = vi.hoisted(() => ({ rules: undefined as SavedRules | undefined, taken: [] as unknown[] }));
vi.mock('@/shared/lib/started-work/saved-rules', async (original) => ({ ...(await original<object>()), useSavedRules: (project: string | null) => (project === null ? null : saved.rules), takeRulesFor: async (...asked: unknown[]) => { saved.taken.push(asked); return true; } }));
const focusOf = vi.hoisted(() => new Map<string, () => void>());
// The stage's own words and the desk are what counts here, not the drawing of a terminal.
vi.mock('@/features/terminal', async (original) => ({ ...(await original<object>()), TerminalPane: ({ name }: { name: string }) => <textarea aria-label="terminal" data-name={name} /> }));
const disk = vi.hoisted(() => ({ read: null as unknown }));
vi.mock('@/shared/lib/work-status/tauri-build-output', async (original) => ({ ...(await original<object>()), readBuildOutput: async () => ({ kind: 'ok', value: disk.read }) }));
const open = vi.hoisted(() => ({ projects: null as Opened | null, isOverAll: false }));
vi.mock('@/features/projects-folder', async (original) => ({ ...(await original<object>()), useOpenChoice: () => open.projects, useIsOverAllProjects: () => open.isOverAll }));
const pick = vi.hoisted(() => ({ folder: null as string | null }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-project-source', async (original) => ({ ...(await original<object>()), pickTauriSourceDirectory: async () => pick.folder }));
// The map's places have their own tests.
vi.mock('./start-place', () => ({ PlaceChoice: () => null, PlaceMeeting: () => null }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
const heard = vi.hoisted(() => ({ ends: new Map<string, TaskEnd>(), stands: null as RowStanding | null, hears: 'unread' as Hearing, whyNot: 'folderGone' as 'folderGone' | 'runsElsewhere' }));
vi.mock('./use-task-ends', () => ({ useTaskEnds: () => ({ ends: heard.ends, settle: async () => true }) }));
vi.mock('./talk/use-agent-talk', async (original) => {
  const { useAgentTalk, ...others } = await original<typeof import('./talk/use-agent-talk')>();
  const { talkOffer } = await import('../../model/talk/talk-place');
  return { ...others, useRowStanding: () => heard.stands, useAgentTalk: (asked: Parameters<typeof useAgentTalk>[0]) => ({ ...useAgentTalk(asked), hears: heard.hears, offer: talkOffer(heard.hears, asked) }) };
});
vi.mock('./desk', async () => {
  const { quietFolders, quietProjectDesk } = await import('../../model/work/project-desk.fixture');
  const { createWorkDesk } = await import('../../model/work/work-desk');
  const { scriptedStartedWork } = await import('@/shared/lib/started-work/started-work.fixture');
  const link = scriptedStartedWork({
    list: async () => ({ is: 'done', value: listed }),
    lost: async () => ({ is: 'done', value: unreadLines }),
    rename: async (_task: string, name: string) => (name.length > 80 ? { is: 'refused', why: { is: 'tooLong', most: 80, count: name.length } } : { is: 'done', value: null }),
    continueTask: async () => ({ is: 'refused', why: { is: heard.whyNot } }),
    takeOff: async () => ({ is: 'refused', why: { is: 'lineStays', reason: 'read-only' } }),
  });
  return { ...quietProjectDesk(() => focusOf.get('project')?.()), workDesk: createWorkDesk({ folders: quietFolders, link, open: (id) => ({ library: { cols: 1, rows: 1 }, grid: () => null, onGrid: () => () => undefined, focus: () => focusOf.get(id)?.(), close: vi.fn(), onEnter: vi.fn(), onResizedText: () => () => undefined, onKeyTyped: () => () => undefined, status: () => ({ hasEnded: false }), onStatus: vi.fn() }), end: async () => undefined, runsProgram: async () => null, now: () => 0, newId: () => 'box', asksReport: () => true, writesTicket: () => true }) };
});

afterEach(() => {
  cleanup();
  newWorktreeWindow.close();
  projectDesk.enlarge(null);
  localStorage.clear();
  unreadLines = BESIDE;
  disk.read = null;
  saved.rules = undefined;
  heard.whyNot = 'folderGone';
  Object.assign(open, { projects: null, isOverAll: false });
  Object.assign(heard, { ends: new Map(), stands: null, hears: 'unread' });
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
      <WorkScreen isWhereArrived monitor={{ ...monitor, actions: { ...monitor.actions, onSeen } }} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  await screen.findByTestId('work-task');
  expect(onSeen).toHaveBeenCalledTimes(times);
});

/** The session of another terminal that is open, in a worktree with a commit of its own. */
function elsewhereIn(pid: number, agent: Partial<RunningAgent> = {}, patch: Partial<Monitor> = {}): Monitor {
  const session = sessionOf(pid, agent);
  const id = session.agent.worktreeId!;
  const activity = { uncommitted: 0, files: [], commits: [{ hash: '0a1b2c3d4e', subject: 'fix: pay' }], onBase: false, unpushed: 1, removedFiles: [], committedFiles: [], committedCount: null } as unknown as WorktreeActivity;
  return monitorOf({ sessions: [session], selected: session, activity: new Map([[id, activity]]), worktrees: [{ id, path: `/sample/${pid}`, branch: 'fix/pay', lastCommitAt: null, agentProcesses: [] as WorktreeRow['agentProcesses'] } as WorktreeRow], board: { groups: [{ key: agent.ask ? 'needsYou' : 'working', agents: [session.agent] }], counts: { agents: 1, subagents: 0, worktrees: 1 } }, ...patch });
}

it.each(['finished', 'endedWithWork'] as const)('marks what ended in another terminal as seen while it is open (%s)', async (state) => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  await workDesk.refresh();
  const monitor = elsewhereIn(1, { state, seenKey: 'end-1' });
  const onSeen = vi.fn();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={{ ...monitor, actions: { ...monitor.actions, onSeen } }} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  await screen.findByTestId('work-elsewhere-stage');
  expect(onSeen).toHaveBeenCalledWith('end-1');
});

it('leads to the tab of an agent that waits in the project folder, from its row and from another screen', async () => {
  listed = [];
  onTestFinished(() => void (listed = [first, second]));
  const focused = vi.fn();
  focusOf.set('project', focused);
  await workDesk.refresh();
  const waits = elsewhereIn(1, { pid: AGENT_IN_A_TAB, terminal: 'atlas', group: 'needsYou', state: 'waitingApproval', ask: { kind: 'outside', tool: 'claudeCode', waitsFor: 'approval', sinceMs: 0, folder: '/sample/repo', step: null, terminal: null, question: null, push: null } as unknown as RunningAgent['ask'] });
  const [session] = waits.sessions;
  const [select, step] = [vi.fn(), vi.fn()];
  const drawn = (selected: Monitor['selected']) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={{ ...waits, selected, go: { ...waits.go, select, step } }} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>
  );
  const view = render(drawn(null));
  await screen.findByRole('textbox', { name: 'terminal' });
  await waitFor(() => expect(projectDesk.tabOf(AGENT_IN_A_TAB)).not.toBeNull());
  focused.mockClear();
  fireEvent.click(rowOf(session!.key));
  expect(focused).toHaveBeenCalled();
  expect(select).not.toHaveBeenCalledWith(session!.key);

  view.rerender(drawn(session!));
  await waitFor(() => expect(select).toHaveBeenLastCalledWith(null));
  screen.getByText('This session’s terminal is in Atlas.');
  expect(step, 'one chosen elsewhere leaves no step, or Back would lead here again').not.toHaveBeenCalled();
});

const NOBODY = { groups: [], counts: { agents: 0, subagents: 0, worktrees: 1 } };

it('stays on a session that ends while it is open, and hands the typing focus to no terminal', async () => {
  listed = [];
  onTestFinished(() => void (listed = [first, second]));
  const focusProject = vi.fn();
  focusOf.set('project', focusProject);
  await workDesk.refresh();
  const drawn = (monitor: Monitor) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>
  );
  const open = elsewhereIn(1);
  const { rerender } = render(drawn(open));
  await screen.findByTestId('work-elsewhere-stage');
  const ended = { ...open.selected!, endedAtMs: open.nowMs - 10_000 };
  rerender(drawn({ ...open, board: NOBODY, sessions: [ended], selected: ended }));
  expect(screen.getByTestId('work-elsewhere-stage')).toHaveTextContent('Its program ended 10 s ago.');
  expect(rowOf('k1')).toHaveAttribute('aria-current', 'true');
  expect(rowOf('k1')).toHaveTextContent('ended 10 s ago');
  // Its address is let go, as after a reload.
  rerender(drawn({ ...open, board: NOBODY, sessions: [], selected: null }));
  await screen.findByTestId('work-project');
  await screen.findByLabelText('terminal');
  expect(focusProject).not.toHaveBeenCalled();
  expect(screen.getByTestId('work-box-text')).not.toHaveFocus();
});

it('keeps a task open whose agent has just ended, though the board still tells of the agent', async () => {
  await workDesk.refresh();
  const running = choosing(first);
  const at = (monitor: Monitor) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>
  );
  const { rerender } = render(at(running));
  await screen.findByTestId('work-task');
  const session = { ...running.selected!, endedAtMs: running.nowMs - 1000 };
  rerender(at({ ...running, sessions: [session], selected: session }));
  expect(screen.queryByTestId('work-elsewhere-stage')).toBeNull();
  expect(screen.getByTestId('work-task')).toHaveAttribute('data-task', 'first');
});

it('goes to the commits of the session they were asked for on, not of the one opened next', async () => {
  // jsdom has none.
  const scroll = vi.fn();
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scroll });
  onTestFinished(() => void Reflect.deleteProperty(Element.prototype, 'scrollIntoView'));
  await workDesk.refresh();
  const drawn = (monitor: Monitor) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>
  );
  const ask = { kind: 'atlas', waitKey: 's:1', question: { kind: 'push', count: 1, remote: 'origin' }, line: { words: ['ls'], full: 'ls', description: null, scriptLines: null, kind: null }, command: 'ls', path: null, notCommitted: null, choices: ['allow_once', 'reject_once'], openThere: true, folder: null, sinceMs: 0 } as RunningAgent['ask'];
  const { rerender } = render(drawn(elsewhereIn(1, { state: 'asks', ask })));
  const toCommits = () => scroll.mock.contexts.filter((element) => (element as HTMLElement).dataset.testid === 'monitor-commits').length;
  fireEvent.click(await screen.findByTestId('monitor-see-commits'));
  expect(toCommits()).toBe(1);
  rerender(drawn(elsewhereIn(2)));
  expect(screen.getByTestId('work-left')).toBeInTheDocument();
  expect(screen.queryByTestId('monitor-commits')).toBeNull();
  expect(toCommits()).toBe(1);
});

it.each([
  ['a program that runs in another terminal', [], { state: 'finished' }, 'works', false],
  ['an agent at work', startedTask.terminals, { state: 'working' }, 'works', false],
  ['an agent that finished', startedTask.terminals, { state: 'finished' }, 'left', true],
] as const)('advises the next step beside %s as its row marks it', async (_whose, terminals, agent, glyph, advises) => {
  listed = [{ ...first, terminals: [...terminals] }];
  onTestFinished(() => void (listed = [first, second]));
  await workDesk.refresh();
  const { worktrees, activity } = elsewhereIn(1);
  const monitor = { ...choosing(first, { worktreeId: worktrees[0]!.id, ...agent }), activity, worktrees: [{ ...worktrees[0]!, path: first.folder }] };
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  await screen.findByTestId('work-task');
  expect(rowOf('first').querySelector('[data-glyph]')).toHaveAttribute('data-glyph', glyph);
  // The test's window holds one panel at a time.
  fireEvent.click(screen.getByTestId('work-panel-result'));
  await screen.findByTestId('work-result');
  expect(screen.queryAllByTestId('work-left'), 'a card with nothing to do yet').toHaveLength(advises ? 1 : 0);
  expect(screen.queryAllByTestId('work-left-do')).toHaveLength(advises ? 1 : 0);
});

it.each([
  ['alone at rest', {}, null, true],
  ['silent in the middle of its turn', { state: 'quiet' }, null, false],
  ['beside one that writes there', {}, { state: 'working' }, false],
  ['beside one that rests there', {}, { state: 'finished' }, true],
] as const)('advises for a session of another app %s', async (_how, agent, other, advises) => {
  await workDesk.refresh();
  const monitor = elsewhereIn(1, { state: 'finished', ...agent });
  const place = { worktreeId: monitor.selected!.agent.worktreeId, worktreeIds: monitor.selected!.agent.worktreeIds };
  const sessions = [...monitor.sessions, ...(other ? [sessionOf(2, { ...place, ...other })] : [])];
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={{ ...monitor, sessions, board: { ...monitor.board, groups: [{ key: 'working', agents: sessions.map((session) => session.agent) }] } }} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  expect(within(await screen.findByTestId('work-left')).queryAllByTestId('work-left-words')).toHaveLength(advises ? 1 : 0);
});

it('follows a session chosen elsewhere to its task, and moves no view when that session is later read in another folder', async () => {
  await workDesk.refresh();
  const at = (task: StartedTask) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={choosing(task)} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>
  );
  const { rerender } = render(at(first));
  expect(await screen.findByTestId('work-task')).toHaveAttribute('data-task', 'first');
  rerender(at(second));
  expect(screen.getByTestId('work-task')).toHaveAttribute('data-task', 'first');
});

it.each([
  ['what came of the task', -3_000, 'done', /1 left out, 2 not checked/],
  ['that it asks', 2_000, 'waits', /Answer in Claude Code/],
])('says %s once its agent opened a dialog after its answer', async (_what, listedAfter, glyph, says) => {
  const atMs = Date.now() - 120_000;
  heard.ends = new Map([['first', { ...endOf(), task: 'first' }]]);
  heard.stands = { is: 'done', atMs };
  await workDesk.refresh();
  const asking = { group: 'needsYou', state: 'waitingApproval', ask: { kind: 'outside', tool: 'claudeCode', waitsFor: 'answer', terminal: null, folder: first.folder, question: null, push: null, step: null, sinceMs: atMs } } satisfies Partial<RunningAgent>;
  const monitor = choosing(first, asking);
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={{ ...monitor, board: { ...monitor.board, groups: [{ key: 'needsYou', agents: [monitor.selected!.agent] }] }, nowMs: Date.now(), sessionsReadAtMs: atMs + listedAfter }} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  await screen.findByTestId('work-task');
  const row = rowOf('first');
  expect(row.querySelector('[data-testid="work-task-state"]')).toHaveTextContent(says);
  expect(row.querySelector('[data-glyph]')).toHaveAttribute('data-glyph', glyph);
});

it('opens the task pressed in the menu bar over the one that would open first, once', async () => {
  await workDesk.refresh();
  arrivingSession.write({ task: 'second', repository: '/repo', isOfOpenFolder: true });
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitorOf({ reading: false })} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  expect(await screen.findByTestId('work-task')).toHaveAttribute('data-task', 'second');
  expect(arrivingSession.read()).toBeNull();
  act(() => arrivingSession.write({ task: 'gone', repository: '/repo', isOfOpenFolder: true }));
  expect(screen.getByTestId('work-task')).toHaveAttribute('data-task', 'second');
  expect(arrivingSession.read()).toBeNull();
});

it('stands as it was left until the first look on coming back is done', async () => {
  await workDesk.refresh();
  const at = (monitor: Monitor) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>
  );
  const rows = () => screen.getAllByTestId('work-row').flatMap((row) => (row.closest('[data-testid="work-elsewhere"]') ? [] : [row.dataset.glide]));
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
      <WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>
  );
  const { rerender } = render(at(monitorOf({ reading: true })));
  fireEvent.click(screen.getByTestId('work-new'));
  rerender(at(monitorOf({ reading: false })));
  expect(within(screen.getByTestId('work-new-task')).getByTestId('work-box-text')).toHaveFocus();
});

it.each(['failed', 'ready'] as const)('names what earlier tries left, each once, where the last one is %s', async (is) => {
  const before = { ...first };
  const phase: StartedTask['phase'] = is === 'ready' ? { is } : { is, ended: 'failed', said: [], left: { folder: null, branch: null } };
  Object.assign(first, { phase, leftBefore: [{ folder: '/sample/left', branch: 'fix-left' }, { folder: null, branch: 'fix-left' }] });
  await workDesk.refresh();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitorOf({})} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  fireEvent.click(rowOf('first'));
  const stage = await screen.findByTestId('work-task');
  expect(stage).toHaveTextContent('/sample/left');
  expect(stage.textContent!.split('fix-left')).toHaveLength(2);
  Object.assign(first, before);
});

it('asks for a sentence where nothing is chosen, over the terminal of the project, which is the same one large and at the foot', async () => {
  listed = [];
  onTestFinished(() => void (listed = [first, second]));
  await workDesk.refresh();
  const focusProject = vi.fn();
  focusOf.set('project', focusProject);
  const { unmount } = render(screenOf());
  const shell = await screen.findByLabelText('terminal');
  const sentence = screen.getByTestId('work-box-text');
  expect(sentence).toHaveFocus();
  expect(focusProject, 'a shell of its own accord takes no focus').not.toHaveBeenCalled();
  expect(rowOf('new')).toHaveAttribute('aria-current', 'true');
  expect(screen.queryByRole('tab')).toBeNull();
  fireEvent.change(sentence, { target: { value: 'fix login' } });
  fireEvent.click(screen.getByTestId('work-terminal-enlarge'));
  expect(await screen.findByRole('tab', { name: words.terminal })).toHaveAttribute('aria-selected', 'true');
  expect(focusProject).toHaveBeenCalled();
  expect(screen.getByTestId('work-project-row')).toHaveAttribute('aria-current', 'true');
  expect(screen.getByLabelText('terminal'), 'it was never drawn anew').toBe(shell);
  fireEvent.click(screen.getByTestId('work-new'));
  expect(screen.getByLabelText('terminal')).toBe(shell);
  expect(screen.getByTestId('work-box-text')).toHaveFocus();
  expect(screen.getByTestId('work-box-text')).toHaveValue('fix login');
  fireEvent.click(screen.getByTestId('work-add-tab'));
  fireEvent.click(await screen.findByTestId('work-add-terminal'));
  expect(await screen.findByRole('tab', { name: `${words.terminal} 2` })).toHaveAttribute('aria-selected', 'true');
  unmount();
  render(screenOf());
  expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true']);
});

const screenOf = (monitor: Monitor = monitorOf({}), unusable?: Parameters<typeof WorkScreen>[0]['unusable']) => (
  <IntlProvider locale="en" messages={en}>
    <WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} unusable={unusable} />
  </IntlProvider>
);
const words = withProgram(en.workStatus.startWork);

it('keeps the tasks and the one in front beside a folder that cannot be used', async () => {
  const unusable = { says: 'plain is not a Git repository', withoutTasks: <p>whole stage</p>, unknown: null, isGranted: true, opensTerminal: false };
  listed = [first];
  await workDesk.refresh();
  const { unmount } = render(screenOf(monitorOf({ sessions: [] }), unusable));
  fireEvent.click(rowOf('first'));
  expect(await screen.findByTestId('work-task')).toHaveAttribute('data-task', 'first');
  expect(screen.queryByTestId('work-computer'), 'a line with no figure and a door to nothing').toBeNull();
  fireEvent.click(screen.getByTestId('work-new'));
  expect(screen.getByRole('alert')).toHaveTextContent(unusable.says);
  unmount();
  listed = [];
  await workDesk.refresh();
  const stage = render(screenOf(monitorOf({}), unusable));
  expect(screen.getByText('whole stage')).toBeInTheDocument();
  stage.unmount();
  render(screenOf(monitorOf({}), { ...unusable, opensTerminal: true }));
  expect(screen.getByRole('alert')).toHaveTextContent(unusable.says);
  expect(await screen.findByLabelText('terminal'), 'a folder without Git has its shell').toBeInTheDocument();
});

it('has the terminal its words point at under a project that is open beside others, where its folder can start no task', async () => {
  onTestFinished(() => void (open.projects = null));
  const at = (path: string) => ({ path, name: path.split('/').at(-1)!, above: 'dev', isGone: false });
  open.projects = { projects: [at('/dev/calm'), at('/dev/blog')], isLooking: false } as unknown as Opened;
  render(screenOf({ ...monitorOf({}), root: '/dev/calm/atlas' }, { says: 'none', withoutTasks: null, unknown: null, isGranted: true, opensTerminal: false }));
  expect(await screen.findByLabelText('terminal')).toHaveAttribute('data-name', expect.stringContaining('calm'));
});

const ended = { id: 't-ended', kind: 'agent', isRunning: true, agent: { is: 'ended', status: 0 } } as const;

it.each([
  ['was never sent', { holdsMessage: true, unsent: 'fix login' }, words.agentEndedUnsent],
  ['may have been sent and no conversation was seen', { unsent: 'fix login' }, words.agentEndedUnseen],
  ['began a conversation', {}, words.agentEnded],
])('says of an agent that ended after its message %s only what is known', async (_, over, says) => {
  listed = [{ ...first, canContinue: true, terminals: [ended], ...over }];
  await workDesk.refresh();
  render(screenOf());
  fireEvent.click(rowOf('first'));
  const strip = await screen.findByTestId('work-agent-ended');
  expect(strip).toHaveTextContent(says);
  expect(strip.textContent!.includes('fix login')).toBe(says === words.agentEndedUnseen);
});

it('stops saying the conversation was not found once the new one has an answer', async () => {
  const running = { ...ended, id: 't-new', agent: { is: 'running' } } as const;
  listed = [{ ...first, conversationNotFound: true, terminals: [running] }];
  await workDesk.refresh();
  const { rerender } = render(screenOf());
  fireEvent.click(rowOf('first'));
  expect(await screen.findByTestId('work-not-found')).toBeInTheDocument();
  rerender(screenOf(choosing(first, { model: 'claude-opus' })));
  expect(screen.queryByTestId('work-not-found')).toBeNull();
});

it('numbers Claude Code only beside another of its own', async () => {
  const [left, live] = [{ ...ended, id: 't-left' }, { ...ended, id: 't-now', agent: { is: 'running' } }] as const;
  const inFront = () => screen.getByTestId('work-agent').querySelector('textarea')!.dataset.name;
  const beside = () => screen.queryAllByTestId('work-tab').map((tab) => tab.getAttribute('aria-label'));
  listed = [{ ...first, terminals: [left, live] }];
  await workDesk.refresh();
  render(screenOf());
  fireEvent.click(rowOf('first'));
  await waitFor(() => expect(inFront()).toBe('first, Claude Code 2'));
  expect(beside(), 'what it left stands beside it and says that it ended').toEqual([`Claude Code, ${words.programFinished}`]);
  listed = [{ ...first, terminals: [live] }];
  await workDesk.refresh();
  await waitFor(() => expect(inFront()).toBe('first, Claude Code'));
  expect(beside()).toEqual([]);
});

it('marks the tab of an agent that asks while another tab is in front', async () => {
  const [left, live] = [{ ...ended, id: 't-left' }, { ...ended, id: 't-now', agent: { is: 'running' } }] as const;
  listed = [{ ...first, terminals: [left, live] }];
  heard.stands = { is: 'waits', ask: null };
  await workDesk.refresh();
  render(screenOf());
  fireEvent.click(rowOf('first'));
  const agentTab = await screen.findByTestId('work-name');
  expect(agentTab.querySelector('[data-glyph]'), 'its question stands below it').toBeNull();
  fireEvent.click(screen.getByTestId('work-tab'));
  await waitFor(() => expect(agentTab.querySelector('[data-glyph="waits"]')).toBeInTheDocument());
  expect(agentTab).toHaveAccessibleName(`first, ${words.tabs.asks}`);
});

it('gives the terminal its focus back on return, and only where the person had it there', async () => {
  const focus = vi.fn();
  focusOf.set('t-live', focus);
  listed = [{ ...first, terminals: [{ ...ended, id: 't-live', agent: { is: 'running' } }] }];
  await workDesk.refresh();
  const one = render(screenOf());
  fireEvent.click(rowOf('first'));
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

const kept: StartedTask = { ...first, fromEarlierRun: 'agentOpened', title: '', branch: 'refund-notes', folder: '/sample/refund-notes', repository: '/sample/shop', canContinue: true };
const drawKept = async (task: Partial<StartedTask> = {}, onChooseFolder = vi.fn()) => {
  listed = [{ ...kept, ...task }];
  await workDesk.refresh();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitorOf({})} notice={null} onChooseFolder={onChooseFolder} />
    </IntlProvider>,
  );
  fireEvent.click(document.querySelector('[data-testid="work-row"] [data-row-button]')!);
  await screen.findByTestId('work-task');
};

it('opens the task whose Continue is pressed in the list, over a session of another terminal', async () => {
  listed = [{ ...first, id: 'goes-on', canContinue: true, terminals: [ended] }];
  await workDesk.refresh();
  const select = vi.fn();
  const beside = elsewhereIn(4);
  const monitor = { ...beside, go: { ...beside.go, select } };
  render(screenOf(monitor));
  fireEvent.click(await screen.findByTestId('work-row-continue'));
  expect(select).toHaveBeenCalledExactlyOnceWith(null);
});

it('promises to go on with a conversation after a restart only once an answer was seen in it', async () => {
  const [claude] = startedTask.terminals;
  const left = { ...claude!, id: 'after-restart', agent: { is: 'ended', status: 1 } as const };
  await drawKept();
  expect(screen.getByTestId('work-agent-ended')).toHaveTextContent(words.resting);
  cleanup();
  await drawKept({ terminals: [left] });
  expect(screen.getByTestId('work-agent-ended')).toHaveTextContent(words.agentEndedUnknown);
  act(() => workDesk.sawAnswer(left.id));
  expect(screen.getByTestId('work-agent-ended')).toHaveTextContent(words.agentEnded);
});

it('offers Continue at once for a task of an earlier run, under a name a person knows', async () => {
  await drawKept();
  expect(screen.getByTestId('work-name')).toHaveTextContent('refund notes');
  expect(screen.getByTestId('work-resting')).toHaveTextContent('/sample/refund-notes');
  expect(screen.getByTestId('work-continue')).toBeVisible();
  cleanup();
  await drawKept({ title: 'fix the refunds', name: 'Refunds' });
  expect(screen.getByTestId('work-name')).toHaveTextContent('Refunds');
  expect(screen.getByTestId('work-resting'), 'what it was started with stays in reach').toHaveTextContent('fix the refunds');
});

it.each<{ of: string; task?: Partial<StartedTask>; unread?: LostLine[]; where?: string; says: string; next: string | null }>([
  { of: 'a folder that is gone', task: { place: { is: 'gone', branchIsThere: true } }, says: words.place.gone, next: 'work-take-off-lost' },
  { of: 'a folder gone with its branch', task: { place: { is: 'gone', branchIsThere: false } }, says: words.place.goneWithBranch, next: 'work-take-off-lost' },
  { of: 'a folder that was moved', task: { place: { is: 'moved', to: "/sample/it's here" } }, says: words.place.moved, next: 'work-copy-words' },
  { of: 'another thing in its place', task: { place: { is: 'notItsCheckout' } }, says: words.place.replaced, next: 'work-take-off-lost' },
  { of: 'a folder that was not finished', task: { place: { is: 'unfinished' } }, says: words.place.unfinished, next: 'work-take-off-lost' },
  { of: 'a folder nobody can tell of', task: { place: { is: 'unknown' } }, says: words.place.unknown, next: null },
  { of: 'a repository that was not found', task: { place: { is: 'repositoryNotFound' } }, says: words.place.repositoryNotFound, next: null },
  { of: 'a repository Atlas may not open', task: { place: { is: 'notGranted' } }, says: words.place.notGranted, next: 'work-choose-folder' },
  { of: 'a start Atlas closed in, with its branch', task: { fromEarlierRun: 'noAgentOpened', place: { is: 'gone', branchIsThere: true } }, says: words.place.notBegun, next: 'work-take-off-lost' },
  { of: 'a start Atlas closed in, with nothing left', task: { fromEarlierRun: 'noAgentOpened', place: { is: 'gone', branchIsThere: false } }, says: words.place.notBegunNothingLeft, next: 'work-take-off-lost' },
  { of: 'a folder made before Claude Code was opened', task: { fromEarlierRun: 'noAgentOpened' }, says: words.neverBegan, next: 'work-continue' },
  { of: 'a second conversation', task: { otherConversation: { session: 's-2', hasBegun: true } }, where: 'work-other-conversation', says: words.otherConversation, next: 'work-copy-words' },
  { of: 'a second conversation that may be empty', task: { otherConversation: { session: 's-2', hasBegun: false } }, where: 'work-other-conversation', says: words.otherConversationMaybe, next: 'work-copy-words' },
  { of: 'a note that cannot be read', unread: [{ id: null, why: 'unreadable' }], where: 'work-lost', says: words.lost.unreadable, next: null },
])('says one sentence and one next step for $of', async ({ task = {}, unread, where = 'work-resting', says, next }) => {
  if (unread) unreadLines = unread;
  const isLost = task.place !== undefined;
  await drawKept({ ...task, canContinue: !isLost });
  const said = await screen.findByTestId(where);
  await waitFor(() => expect(said).toHaveTextContent(says));
  expect([...said.querySelectorAll('button')].map((button) => button.dataset.testid)).toEqual(next ? [next] : []);
  if (!isLost) return;
  expect(screen.queryByTestId('work-continue')).toBeNull();
  expect(screen.queryByTestId('work-add-terminal'), 'no terminal opens there').toBeNull();
  fireEvent.click(screen.getByTestId('work-name'));
  await screen.findByTestId('work-copy-branch');
  expect(screen.queryAllByText(words.takeOff), 'offered once').toHaveLength(1);
});

it('says how to get kept files back where something else stands in the way, and offers no way to lose them', async () => {
  await drawKept({ place: { is: 'notItsCheckout' }, tidied: { at: 1, files: 3, name: 'refs/atlas/tidied/one/two' }, canContinue: false });
  const said = await screen.findByTestId('work-resting');
  await waitFor(() => expect(said).toHaveTextContent('Move it elsewhere, and you can bring the worktree back here. 3 kept files are still safe.'));
  expect(said.querySelectorAll('button')).toHaveLength(0);
});

it('says that an agent is not back yet, and offers no second one beside it', async () => {
  listed = [{ ...kept, title: 'first', canContinue: false, mayBeHeld: true }];
  await workDesk.refresh();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={choosing(kept)} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  expect(await screen.findByTestId('work-resting')).toHaveTextContent(words.mayBeHeld);
  expect(screen.queryByTestId('work-continue')).toBeNull();
});

it('offers no second Claude Code while one runs in the folder outside Atlas, and Continue once it has ended', async () => {
  listed = [{ ...kept, title: 'first' }];
  await workDesk.refresh();
  const at = (monitor: Monitor) => (
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>
  );
  const { rerender } = render(at(choosing(kept, { state: 'working' })));
  expect(await screen.findByTestId('work-resting')).toHaveTextContent(words.runsElsewhere);
  expect(screen.queryByTestId('work-continue')).toBeNull();
  expect(screen.queryByTestId('work-row-continue')).toBeNull();
  expect(screen.getAllByTestId('work-task-state')[0]).toHaveTextContent(en.workStatus.group.working);
  rerender(at(choosing(kept, { state: 'finished' })));
  expect(screen.getAllByTestId('work-task-state')[0], 'its program runs on').toHaveTextContent(words.runs);
  rerender(at(monitorOf({})));
  expect(screen.getByTestId('work-continue')).toBeVisible();
  rerender(at({ ...choosing(kept, { state: 'working', isVisitor: true }), selected: null }));
  expect(screen.getByTestId('work-continue'), 'one that only looks in changes nothing').toBeVisible();
  expect(screen.getByTestId('work-resting')).not.toHaveTextContent(words.runsElsewhere);
  expect(screen.getAllByTestId('work-task-state')[0]).not.toHaveTextContent(en.workStatus.group.working);
});

it('says in its row that a task whose end nobody saw is stopped', async () => {
  await drawKept({ id: 'unseen-end' });
  expect(screen.getAllByTestId('work-task-state')[0]).not.toHaveTextContent(en.workStatus.group.working);
});

it('gives the command that moves a folder back, whatever stands in its path', async () => {
  await drawKept({ place: { is: 'moved', to: "/sample/it's here" }, canContinue: false });
  expect(screen.getByTestId('work-resting').querySelector('pre')).toHaveTextContent("git -C '/sample/shop' worktree move '/sample/it'\\''s here' '/sample/refund-notes'");
});

it('says that a task could not be kept, on its stage and not in its row', async () => {
  await drawKept({ isKept: false });
  expect(screen.getByTestId('work-not-kept')).toHaveTextContent(words.notKept);
  expect(screen.getAllByTestId('work-row')[0]).not.toHaveTextContent(words.notKept);
  cleanup();
  await drawKept({ isKept: false, place: { is: 'gone', branchIsThere: true }, canContinue: false });
  expect(screen.queryByTestId('work-not-kept'), 'its folder does not stay').toBeNull();
});

it('goes to the folder chooser for a repository Atlas may not open', async () => {
  const onChooseFolder = vi.fn();
  await drawKept({ place: { is: 'notGranted' }, canContinue: false }, onChooseFolder);
  fireEvent.click(screen.getByTestId('work-choose-folder'));
  expect(onChooseFolder).toHaveBeenCalledOnce();
});

it('names the other conversation only while the work rests', async () => {
  const otherConversation = { session: 's-2', hasBegun: true };
  await drawKept({ otherConversation });
  expect(screen.getByTestId('work-other-conversation')).toHaveTextContent('claude --resume s-2');
  cleanup();
  await drawKept({ otherConversation, canContinue: false, terminals: startedTask.terminals });
  expect(screen.queryByTestId('work-other-conversation')).toBeNull();
});

it('says which tasks of an earlier run the list lacks, and clears only the damaged ones', async () => {
  await drawKept();
  const notice = await screen.findByTestId('work-lost');
  expect([...notice.querySelectorAll<HTMLElement>('[data-lost]')].map((line) => line.dataset.lost)).toEqual(['damaged', 'writtenByNewerAtlas']);
  expect(notice).toHaveTextContent('2 tasks were kept by a newer Atlas');
  expect(notice.querySelectorAll('button')).toHaveLength(1);
});

it('keeps a name that is too long in the field, and says how long it may be', async () => {
  await drawKept();
  fireEvent.click(screen.getByTestId('work-name'));
  fireEvent.click(screen.getByTestId('work-rename-press'));
  const field = screen.getByRole('textbox');
  fireEvent.change(field, { target: { value: 'x'.repeat(93) } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(await screen.findByTestId('work-name-refused')).toHaveTextContent('80');
  expect(screen.getByRole('textbox')).toHaveValue('x'.repeat(93));
  fireEvent.click(screen.getByTestId('work-name-menu'));
  expect(await screen.findByTestId('work-take-off'), 'what ends the task stays in reach').toBeInTheDocument();
  fireEvent.click(screen.getByTestId('work-name-menu'));
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  expect(screen.queryByTestId('work-name-refused')).toBeNull();
});

it('takes a new name in the row itself, by a double click or F2, and says there why one was not taken', async () => {
  await drawKept();
  const row = screen.getAllByTestId('work-row')[0]!;
  const press = row.querySelector<HTMLElement>('[data-row-button]')!;
  fireEvent.doubleClick(press);
  const field = within(row).getByRole('textbox');
  expect(field).toHaveFocus();
  fireEvent.change(field, { target: { value: 'x'.repeat(93) } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(await within(row).findByRole('alert')).toHaveTextContent('80');
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(within(row).queryByRole('textbox')).toBeNull();
  expect(press).toHaveFocus();
  fireEvent.keyDown(press, { key: 'F2' });
  fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'Refunds' } });
  fireEvent.keyDown(within(row).getByRole('textbox'), { key: 'Enter' });
  await waitFor(() => expect(within(row).queryByRole('textbox')).toBeNull());
  expect(within(row).queryByRole('alert')).toBeNull();
});

it('says in the row that a task could not be taken off', async () => {
  await drawKept();
  await act(() => workDesk.forget('first'));
  expect(screen.getAllByTestId('work-task-state')[0]).toHaveTextContent(words.stayedListed);
  expect(screen.getByTestId('work-resting')).toHaveTextContent(words.fail.lineStays);
});

it('keeps what was written to a task that could not be taken off', async () => {
  await drawKept();
  talkBoxes.write('first', 'Half a thought');
  await act(() => workDesk.takeOff('first'));
  await act(() => workDesk.forget('first'));
  expect(workDesk.read()).toMatchObject({ takenOffAtMs: {}, refusal: { task: 'first', why: { is: 'lineStays' } } });
  expect(talkBoxes.read('first').draft).toBe('Half a thought');
  talkBoxes.forget('first');
});

it.each<[string, Partial<StartedTask>]>([
  ['whose folder is gone', { place: { is: 'gone', branchIsThere: true }, canContinue: false }],
  ['whose folder went while its terminal stands', { place: { is: 'gone', branchIsThere: true }, canContinue: false, terminals: [{ ...startedTask.terminals[0]!, isRunning: false }] }],
  ['with no conversation to read', {}],
])('shows what was written to a task %s, where no box is drawn, and lets it be copied', async (_, over) => {
  talkBoxes.write('first', 'Half a thought');
  await drawKept(over);
  expect(screen.getByTestId('work-task')).toHaveTextContent('Half a thought');
  expect(screen.getByTestId('work-copy-words')).toBeVisible();
  talkBoxes.forget('first');
});

const endedWith = async (words: string) => {
  await talkBoxes.startWith('first', words, async () => 't-ended');
  listed = [{ ...first, canContinue: true, terminals: [ended] }];
  await workDesk.refresh();
  render(screenOf());
  fireEvent.click(rowOf('first'));
  return screen.findByTestId('work-agent-ended');
};

it.each<Hearing>(['not-yet', 'wordless'])('keeps what an agent was started with where it ended and its conversation has none of it (%s)', async (hears) => {
  heard.hears = hears;
  expect(await endedWith('Two notes')).toHaveTextContent('Two notes');
  expect(talkBoxes.read('first')).toMatchObject({ draft: 'Two notes', outgoing: null });
  talkBoxes.forget('first');
});

it('gives no words back while the conversation of an ended agent is still being read, for it may have them', async () => {
  heard.hears = null;
  expect(await endedWith('Read and answered')).not.toHaveTextContent('Read and answered');
  expect(talkBoxes.read('first')).toMatchObject({ draft: '', outgoing: { text: 'Read and answered', is: 'starts' } });
  talkBoxes.forget('first');
});

it.each<Hearing>(['unread', 'unreadable', 'no-more', 'nothing'])('says that nobody can tell where the conversation of an ended agent cannot be read, and keeps the words in sight alone (%s)', async (hears) => {
  heard.hears = hears;
  const strip = await endedWith('Two notes');
  expect(strip).toHaveTextContent(words.agentEndedUntold);
  expect(strip).toHaveTextContent('Two notes');
  expect(within(strip).getByTestId('work-copy-words')).toBeVisible();
  expect(talkBoxes.read('first')).toMatchObject({ draft: '', outgoing: { text: 'Two notes', is: 'not-told' } });
  talkBoxes.forget('first');
});

it('says of a missing folder that it may have been moved, where it belongs and what holds the commits, and goes on once it is back', async () => {
  await drawKept({ place: { is: 'gone', branchIsThere: true }, canContinue: false });
  const said = screen.getByTestId('work-resting');
  expect(said).toHaveTextContent(/moved or deleted/);
  const named = [...said.querySelectorAll('pre')].map((line) => [line.previousElementSibling?.textContent, line.textContent]);
  expect(named).toEqual([[words.folder, '/sample/refund-notes'], [words.branch, 'refund-notes']]);
  cleanup();
  await drawKept({ place: { is: 'there' } });
  expect(screen.getByTestId('work-continue')).toBeVisible();
  expect(screen.queryByTestId('work-take-off-lost')).toBeNull();
});

it.each([{ where: 'its page', terminals: [] }, { where: 'the strip under its last terminal', terminals: [{ ...startedTask.terminals[0]!, isRunning: false }] }])('says once that a folder is gone, on $where, and still why something else failed', async ({ terminals }) => {
  const place = { is: 'gone', branchIsThere: true } as const;
  await drawKept({ place, terminals, canContinue: false });
  await act(() => workDesk.continueTask('first'));
  expect(screen.getAllByText(words.place.gone)).toHaveLength(1);
  expect(screen.queryByTestId('work-refused')).toBeNull();
  await act(() => workDesk.forget('first'));
  expect(screen.getByTestId('work-refused')).toHaveTextContent(words.fail.lineStays);
});

it('says once that the agent runs elsewhere, also right after Continue was refused for it', async () => {
  heard.whyNot = 'runsElsewhere';
  listed = [{ ...kept, terminals: [{ ...startedTask.terminals[0]!, isRunning: false }] }];
  await workDesk.refresh();
  const at = (monitor: Monitor) => <IntlProvider locale="en" messages={en}><WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} /></IntlProvider>;
  const { rerender } = render(at(monitorOf({})));
  await act(() => workDesk.continueTask('first'));
  expect(screen.getByTestId('work-refused')).toHaveTextContent(words.fail.runsElsewhere);
  rerender(at(choosing(kept, { state: 'working' })));
  expect(await screen.findByText(words.runsElsewhere)).toBeVisible();
  expect(screen.queryByTestId('work-refused')).toBeNull();
});

it('puts Take off list forward only where the words tell to', async () => {
  const fillOf = () => screen.getByTestId('work-take-off-lost').className;
  await drawKept({ place: { is: 'gone', branchIsThere: true }, canContinue: false });
  const quiet = fillOf();
  cleanup();
  await drawKept({ place: { is: 'unfinished' }, canContinue: false });
  expect(fillOf()).toContain('bg-[color:var(--color-indigo-brand)]');
  expect(quiet).not.toContain('bg-[color:var(--color-indigo-brand)]');
});

it('says nothing of a folder that is gone when its task is taken off', async () => {
  await drawKept({ place: { is: 'gone', branchIsThere: true }, canContinue: false });
  fireEvent.click(screen.getByTestId('work-take-off-lost'));
  expect(within(screen.getByTestId('work-taken-off')).getByRole('status')).toHaveTextContent(/Off the list$/);
  await act(() => workDesk.putBack('first'));
});

it('speaks of no trust question once the terminal it was asked in has ended', async () => {
  const [claude] = startedTask.terminals;
  await drawKept({ terminals: [{ ...claude!, isRunning: false }] });
  expect(screen.getByTestId('work-agent-ended')).toBeVisible();
  expect(screen.queryByTestId('work-trust')).toBeNull();
});

it('names who waits above a folded list, and opens it with one press', async () => {
  listed = [first, second];
  await workDesk.refresh();
  const waits = choosing(first, { state: 'waitingAnswer', ask: { kind: 'outside', tool: 'claudeCode', waitsFor: 'answer', sinceMs: 0, folder: first.folder, step: null, terminal: null, push: null } as RunningAgent['ask'] });
  const board = { ...waits.board, groups: [{ key: 'needsYou' as const, agents: waits.board.groups[0]!.agents }] };
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={{ ...waits, board, selected: null }} notice={null} onChooseFolder={vi.fn()} />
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

it('tells the bar at the foot of the window how many worktrees there are and that the disk runs short, for as long as Work stands', async () => {
  disk.read = buildOutputAnswers().ruleRunsOut;
  const Bar = () => <output data-testid="bar">{JSON.stringify(useWorkInTheBar())}</output>;
  const tree = (isOnWork: boolean) => (
    <IntlProvider locale="en" messages={en}>
      <Bar />
      {isOnWork ? <WorkScreen isWhereArrived monitor={monitorOf()} notice={null} onChooseFolder={vi.fn()} /> : null}
    </IntlProvider>
  );
  const { rerender } = render(tree(true));
  await waitFor(() => expect(screen.getByTestId('bar')).toHaveTextContent(/"trees":\{"count":\d+.*"freeGb":\d+/));
  rerender(tree(false));
  expect(screen.getByTestId('bar')).toHaveTextContent('null');
});

const live = { ...ended, id: 't-live', agent: { is: 'running' } } as const;

it.each(['Enter', 'Escape'])('gives the terminal the focus back once a name is given or let go with %s', async (key) => {
  const focus = vi.fn();
  focusOf.set(live.id, focus);
  await drawKept({ title: 'first', terminals: [live], canContinue: false });
  fireEvent.click(screen.getByTestId('work-name'));
  fireEvent.click(await screen.findByTestId('work-rename-press'));
  focus.mockClear();
  fireEvent.keyDown(screen.getByRole('textbox', { name: words.rename }), { key });
  await waitFor(() => expect(focus).toHaveBeenCalledOnce());
});

it('leaves the focus where a press put it that also closed the name', async () => {
  const focus = vi.fn();
  focusOf.set(live.id, focus);
  await drawKept({ title: 'first', terminals: [live], canContinue: false });
  fireEvent.click(screen.getByTestId('work-name'));
  fireEvent.click(await screen.findByTestId('work-rename-press'));
  focus.mockClear();
  act(() => screen.getByTestId('work-new').focus());
  await screen.findByTestId('work-name');
  expect(focus).not.toHaveBeenCalled();
});

it('speaks of the trust question at a first start, and not to a task Claude Code went on with before', async () => {
  await drawKept({ id: 'new-one', fromEarlierRun: null, terminals: [{ ...live, id: 't-first' }] });
  expect(screen.getByTestId('work-trust')).toBeInTheDocument();
  act(() => workDesk.sawAgents(new Map([['new-one', 'rests']])));
  cleanup();
  await drawKept({ id: 'new-one', fromEarlierRun: null, terminals: [{ ...ended, id: 't-first' }, { ...live, id: 't-second' }] });
  expect(screen.queryByTestId('work-trust'), 'continued in this run').toBeNull();
  cleanup();
  listed = [{ ...kept, id: 'kept-one', terminals: [{ ...live, id: 't-again' }] }];
  await workDesk.refresh();
  // The desk's clock stands at 0.
  const { rerender } = render(screenOf(monitorOf({ nowMs: 11_000 })));
  await screen.findByTestId('work-agent');
  expect(screen.queryByTestId('work-trust'), 'continued after a restart').toBeNull();
  rerender(screenOf(monitorOf({ nowMs: 12_000 })));
  expect(screen.getByTestId('work-trust'), 'it was closed at the question itself').toBeInTheDocument();
});

it('speaks of the agent a task was given, and of what that one asks first', async () => {
  const ofCodex = withProgram(en.workStatus.startWork, 'Codex');
  await drawKept({ id: 'codex-new', program: 'codex', fromEarlierRun: null, terminals: [{ ...live, id: 't-codex' }] });
  expect(screen.getByTestId('work-trust')).toHaveTextContent(withProgram(en.workStatus.conversation.firstHooks, 'Codex'));
  cleanup();
  await drawKept({ id: 'codex-new', program: 'codex', fromEarlierRun: null, canContinue: true, terminals: [{ ...ended, id: 't-codex' }] });
  expect(screen.getByTestId('work-agent-ended')).toHaveTextContent(/Codex/);
  expect(within(screen.getAllByTestId('work-row')[0]!).getByTestId('work-row-agent')).toHaveTextContent('Codex');
  cleanup();
  await drawKept({ id: 'codex-gone', program: 'codex', terminals: [{ ...live, id: 't-gone', isRunning: false, agent: { is: 'notFound' } }] });
  expect(screen.getByTestId('work-agent-missing')).toHaveTextContent(ofCodex.fail.agent);
});

it('opens after a restart the task last looked at, by the conversation Atlas keeps of it', async () => {
  localStorage.setItem('work-last-task', JSON.stringify('s-first'));
  listed = [{ ...first, id: 'a', session: 's-second', otherConversation: { session: 's-first', hasBegun: true } }, { ...second, id: 'b', session: 's-b' }];
  await workDesk.refresh();
  render(screenOf());
  expect(await screen.findByTestId('work-task')).toHaveAttribute('data-task', 'a');
  fireEvent.click(rowOf('b'));
  expect(JSON.parse(localStorage.getItem('work-last-task')!)).toBe('s-b');
});

it('says under a terminal that still runs that its folder is not in place, and offers to take off nothing that runs', async () => {
  await drawKept({ terminals: [live], canContinue: false, place: { is: 'gone', branchIsThere: true } });
  expect(screen.getByTestId('work-place')).toHaveTextContent(words.place.gone);
  expect(screen.queryByTestId('work-take-off-lost')).toBeNull();
});

const told = withProgram(en.workStatus.taskAccount);
// A task of its own each time: why an earlier test's press did nothing is still held of the others.
let drawn = 0;
const drawAnew = (task: Partial<StartedTask>) => drawKept({ ...task, id: `account-${(drawn += 1)}` });
const work = { id: 'a-1', name: 'Work', folder: '/sample/.claude-work', folderIsThere: true, conversation: 'notSeen', check: null } as const;
const refused = (why: AccountRefusal): Partial<StartedTask> => ({ account: { ...work, check: { is: 'refused', why } }, fromEarlierRun: null, holdsMessage: true });

it.each<[AccountRefusal, string]>([
  [{ is: 'otherAccount', listed: 'sam@work.example', now: 'kim@home.example' }, 'kim@home.example is signed in instead of sam@work.example'],
  [{ is: 'otherAccount', listed: null, now: null }, 'Another account is signed in instead of this account'],
  [{ is: 'keyUsed', name: 'ANTHROPIC_API_KEY' }, 'uses ANTHROPIC_API_KEY before'],
  [{ is: 'keyUsed', name: null }, 'uses another key before'],
  [{ is: 'tooOld' }, told.tooOld],
  [{ is: 'notKnown' }, told.notChecked],
  [{ is: 'noProgram' }, told.noProgram],
  [{ is: 'shellDecides' }, told.scriptDecides],
  [{ is: 'folderGone' }, told.folderGone],
  [{ is: 'notListed' }, told.notListed],
  [{ is: 'listLost', why: 'damaged' }, told.notChecked],
])('says why the account let nothing start, that the text is kept, and what to do (%o)', async (why, says) => {
  await drawAnew(refused(why));
  const stage = screen.getByTestId('work-resting');
  expect(stage).toHaveTextContent(says);
  expect(stage).toHaveTextContent('nothing was started');
  expect(stage).toHaveTextContent(told.textKept);
  expect(screen.getByTestId('work-continue')).toHaveTextContent(told.tryAgain);
  const [door, address] = why.is === 'noProgram' ? ['work-set-up-agent', '/agents/?tab=agents'] : ['work-accounts', '/agents/'];
  expect(screen.getByTestId(door)).toHaveAttribute('href', address);
  expect(screen.getAllByTestId('work-task-state')[0]).toHaveTextContent(words.notStarted);
});

it('leads to Agents where the terminal of a task found no Claude Code any more', async () => {
  await drawAnew({ fromEarlierRun: null, canContinue: true, terminals: [{ ...startedTask.terminals[0]!, id: 't-gone', agent: { is: 'notFound' } }] });
  const strip = screen.getByTestId('work-agent-missing');
  expect(strip).toHaveTextContent(words.fail.agent);
  expect(within(strip).getByTestId('work-continue')).toHaveTextContent(words.again);
  expect(within(strip).getByTestId('work-set-up-agent')).toHaveAttribute('href', '/agents/?tab=agents');
});

it('says of a refused Continue, under its last terminal, only why: no text of the person waits', async () => {
  await drawAnew({ ...refused({ is: 'tooOld' }), holdsMessage: false, terminals: [{ ...startedTask.terminals[0]!, id: 't-last', isRunning: false }] });
  const strip = screen.getByTestId('work-agent-ended');
  expect(strip).toHaveTextContent(told.tooOld);
  expect(strip).not.toHaveTextContent(told.textKept);
  expect(screen.getByTestId('work-continue')).toHaveTextContent(told.tryAgain);
  expect(screen.queryByText(words.fail.other)).toBeNull();
});

it('says that the account is being checked, and not that Claude Code ended', async () => {
  await drawAnew({ account: { ...work, check: { is: 'running' } }, fromEarlierRun: null, holdsMessage: true, canContinue: false });
  expect(screen.getByTestId('work-agent-ended')).toHaveTextContent(told.checking);
  expect(screen.getAllByTestId('work-task-state')[0]).toHaveTextContent(told.checking);
  expect(screen.getAllByTestId('work-row')[0]!.querySelector('[data-glyph]'), 'the row does not look stopped').toHaveAttribute('data-glyph', 'works');
  expect(screen.queryByTestId('work-continue')).toBeNull();
  fireEvent.click(screen.getByTestId('work-name'));
  expect(await screen.findByTestId('work-end'), 'it can be stopped').toBeVisible();
  expect(screen.queryByTestId('work-take-off')).toBeNull();
});

it('says after a stopped check that nothing was started', async () => {
  await drawAnew({ account: work, fromEarlierRun: null, holdsMessage: true });
  expect(screen.getByTestId('work-agent-ended')).toHaveTextContent(told.notStarted);
});

it.each<[Partial<TaskAccount>, string]>([
  [{ folderIsThere: false }, 'the folder of the Work account is not there'],
  [{ conversation: 'otherFolder' }, told.noConversation],
])('names what the account lacks and leads to Agents, without a Continue that is not there (%o)', async (lacks, says) => {
  await drawAnew({ account: { ...work, ...lacks }, canContinue: false });
  const stage = screen.getByTestId('work-resting');
  expect(stage).toHaveTextContent(says);
  expect(stage).toHaveTextContent(told.goneKept);
  expect(stage).not.toHaveTextContent(words.resting);
  expect([...stage.querySelectorAll('a, button')].map((one) => (one as HTMLElement).dataset.testid)).toEqual(['work-accounts']);
});

it('blames no closing of Atlas for a task that never began, and asks for the text again', async () => {
  await drawAnew({ fromEarlierRun: 'noAgentOpened' });
  const said = screen.getByTestId('work-agent-ended').textContent!;
  expect(said).not.toMatch(/Atlas closed/);
  expect(said).toMatch(/type .* again/i);
  expect(screen.getAllByTestId('work-task-state')[0]).toHaveTextContent(words.notStarted);
  for (const line of [words.place.notBegun, words.place.notBegunNothingLeft]) expect(line).not.toMatch(/Atlas closed/);
});

/** Three projects are open, and a task works in two of them. */
async function overThree(isOverAll: boolean) {
  const [shop, blog, site] = ['shop', 'blog', 'site'].map((name) => ({ name, path: `/dev/${name}`, above: '', isGone: name === 'site' }));
  Object.assign(open, { isOverAll, projects: { folder: '/dev', projects: [shop, blog, site], moved: [], new: [], isLooking: false, isKept: true } });
  listed = [{ ...first, repository: '/dev/shop' }, { ...second, repository: '/dev/blog' }];
  await act(() => workDesk.refresh());
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitorOf({ root: '/dev/shop' })} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  fireEvent.click(await screen.findByTestId('work-new'));
}

it('puts each task under its project in the folder order, and names a project that is not the open one over its task', async () => {
  await overThree(false);
  expect(screen.getAllByTestId('work-project-name').map(({ textContent }) => textContent)).toEqual(['shop', 'blog']);
  fireEvent.click(rowOf('second'));
  expect(await screen.findByTestId('work-of-project')).toHaveTextContent('blog');
  fireEvent.click(rowOf('first'));
  await waitFor(() => expect(screen.queryByTestId('work-of-project')).toBeNull());
});

it('means the project the person came from, and none where they came from all of them', async () => {
  await overThree(false);
  expect(screen.getByTestId('work-box-project')).toHaveTextContent('shop');
  cleanup();
  await overThree(true);
  expect(screen.getByTestId('work-box-start')).toBeDisabled();
  // A project whose folder is gone can take no worktree.
  const offered = screen.getAllByTestId('work-box-project');
  expect(offered.map(({ title }) => title)).toEqual(['/dev/shop', '/dev/blog']);
  fireEvent.click(offered[1]!);
  expect(screen.getByTestId('work-box-project')).toHaveTextContent('blog');
});

it('means the project of the task on show, unless a sentence already waits for another', async () => {
  workDesk.editBox('new', { text: '', project: null });
  await overThree(false);
  fireEvent.click(rowOf('second'));
  await screen.findByTestId('work-of-project');
  fireEvent.click(screen.getByTestId('work-new'));
  expect(screen.getByTestId('work-box-project')).toHaveTextContent('blog');
  fireEvent.click(rowOf('first'));
  act(() => newWorktreeWindow.open());
  await waitFor(() => expect(screen.getByTestId('work-box-project'), 'by the key as by the button').toHaveTextContent('shop'));
  act(() => workDesk.editBox('new', { text: 'fix: pay' }));
  fireEvent.click(rowOf('second'));
  fireEvent.click(screen.getByTestId('work-new'));
  expect(screen.getByTestId('work-box-project')).toHaveTextContent('shop');
  act(() => workDesk.editBox('new', { text: '' }));
});

it('leaves a step for Back as another task opens, and none for the one on show', async () => {
  await workDesk.refresh();
  const monitor = monitorOf({});
  const step = vi.fn();
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={{ ...monitor, go: { ...monitor.go, step } }} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  fireEvent.click(await waitFor(() => rowOf('first')));
  step.mockClear();
  fireEvent.click(rowOf('second'));
  fireEvent.click(rowOf('second'));
  expect(step).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByTestId('work-new'));
  expect(step).toHaveBeenCalledTimes(2);
  fireEvent.click(rowOf('first'));
  expect(step, 'the page of a new task is only passed through').toHaveBeenCalledTimes(2);
});

it('adds a picked folder as a project beside the one there is, starts there, and brings one taken out of the list back', async () => {
  listed = [];
  onTestFinished(() => {
    listed = [first, second];
    for (const path of ['/dev/blog', '/work/blog']) addedProjects.remove(path);
  });
  await act(() => workDesk.refresh());
  render(
    <IntlProvider locale="en" messages={en}>
      <WorkScreen isWhereArrived monitor={monitorOf({ root: '/dev/shop' })} notice={null} onChooseFolder={vi.fn()} />
    </IntlProvider>,
  );
  const add = async (path: string) => {
    pick.folder = path;
    fireEvent.click(screen.getByTestId('work-add-project'));
    fireEvent.click(await screen.findByTestId('work-pick-folder'));
    await waitFor(() => expect(screen.getByTestId('work-add-project')).toHaveAttribute('aria-expanded', 'false'));
  };
  const names = () => screen.getAllByTestId('work-project-name').map(({ textContent }) => textContent);
  await add('/dev/blog');
  await waitFor(() => expect(names()).toEqual(['shop', 'blog']));
  expect(screen.getByTestId('work-box-project')).toHaveTextContent('blog');
  await add('/work/blog');
  await waitFor(() => expect(names(), 'two of one name say where they are').toEqual(['shop', 'dev/blog', 'work/blog']));
  act(() => hiddenProjects.toggle('/dev/shop'));
  expect(names()).toEqual(['dev/blog', 'work/blog']);
  await add('/dev/shop/docs');
  await waitFor(() => expect(names()).toEqual(['shop', 'dev/blog', 'work/blog']));
  expect(screen.getByTestId('work-box-project')).toHaveTextContent('shop');
});

const onV1: Partial<StartedTask> = { model: 'opus', rules: { version: 1, refused: null }, fromEarlierRun: null, canContinue: true };
const ofRules = en.ruleVersions;
/** The test's window holds one panel at a time. */
const drawWithResult = async (task: Partial<StartedTask>) => {
  localStorage.clear();
  await drawAnew(task);
  fireEvent.click(screen.getByTestId('work-panel-result'));
  await screen.findByTestId('work-result');
};

it('says while its agent runs that claude started by hand reads both sets of rules, and no longer once it ended', async () => {
  const plain = { ...startedTask.terminals[0]!, id: 't-plain', agent: null };
  const openPlain = () => fireEvent.click(screen.getAllByRole('tab').at(-1)!);
  await drawWithResult({ ...onV1, terminals: [...startedTask.terminals, plain] });
  expect(screen.getByTestId('work-rules')).toHaveTextContent('Rules v1');
  expect(screen.queryByTestId('work-rules-both'), 'nobody types claude into the agent').toBeNull();
  openPlain();
  expect(screen.getByTestId('work-rules-both')).toHaveTextContent('it reads your folder\'s rules as well');
  cleanup();
  await drawWithResult({ ...onV1, terminals: [plain] });
  openPlain();
  expect(screen.getByTestId('work-rules')).toHaveTextContent('Rules v1');
  expect(screen.queryByTestId('work-rules-both')).toBeNull();
});

it('says nothing of rules on a task that reads its folder\'s own', async () => {
  saved.rules = twoVersions;
  await drawWithResult({ model: 'opus', rules: null, fromEarlierRun: null, terminals: startedTask.terminals });
  for (const part of ['work-rules', 'work-rules-both', 'work-keep-rules', 'work-on-folder-rules']) expect(screen.queryByTestId(part)).toBeNull();
});

it.each<[Exclude<RulesUnusable, 'copyChanged'>, string[]]>([
  ['otherProgram', ['work-continue', 'work-on-folder-rules']],
  ['settingsUnread', ['work-continue', 'work-on-folder-rules']],
  ['noRoom', ['work-continue', 'work-on-folder-rules']],
  ['damaged', ['work-on-folder-rules']],
  ['gone', ['work-on-folder-rules']],
])('says why a version began nothing and what goes on (%s)', async (why, presses) => {
  await drawAnew({ ...onV1, rules: { version: 1, refused: why }, terminals: [] });
  const stage = screen.getByTestId('work-resting');
  expect(stage).toHaveTextContent(ofRules.reason[why]);
  expect([...stage.querySelectorAll<HTMLElement>('button')].map(({ dataset }) => dataset.testid)).toEqual(presses);
  expect(screen.getAllByTestId('work-task-state')[0]).toHaveTextContent(words.notStarted);
});

it('tells of a changed copy as the agent ends, and not that nothing was started', async () => {
  await drawAnew({ ...onV1, rules: { version: 1, refused: 'copyChanged' }, terminals: [] });
  const stage = screen.getByTestId('work-resting');
  expect(stage).toHaveTextContent(ofRules.copyChanged);
  expect(stage).not.toHaveTextContent('could not be used');
  expect([...stage.querySelectorAll<HTMLElement>('button')].map(({ dataset }) => dataset.testid)).toEqual(['work-continue', 'work-on-folder-rules']);
  expect(screen.getAllByTestId('work-task-state')[0]).not.toHaveTextContent(words.notStarted);
});

it.each([['yes', 'version'], ['no', 'not-this-one']])('asks once after the first answer of a task on a version that is not the usual one (%s)', async (press, kind) => {
  Object.assign(saved, { rules: twoVersions, taken: [] });
  await drawWithResult({ ...onV1, terminals: [] });
  expect(screen.queryByTestId('work-keep-rules'), 'no answer on it was heard').toBeNull();
  cleanup();
  const next = `account-${drawn + 1}`;
  heard.ends = new Map([[next, { ...endOf(), task: next }]]);
  // Claude Code answered, and waits in its terminal for the next message.
  await drawWithResult({ ...onV1, terminals: startedTask.terminals });
  expect(screen.getByTestId('work-keep-rules')).toHaveTextContent('Use rules v1 for Opus from now on?');
  fireEvent.click(screen.getByTestId(`work-keep-rules-${press}`));
  await waitFor(() => expect(saved.taken).toEqual([[listed[0]!.repository, 'opus', { kind, number: 1 }]]));
  cleanup();
  const [newest, oldest] = twoVersions.versions as [SavedRules['versions'][number], SavedRules['versions'][number]];
  saved.rules = { ...twoVersions, versions: [newest, { ...oldest, answeredFor: ['opus'] }] };
  await drawWithResult({ ...onV1, terminals: [] });
  expect(screen.queryByTestId('work-keep-rules')).toBeNull();
});

it('names the project in its heading from the first drawing, as the list does', async () => {
  listed = [];
  onTestFinished(() => void (listed = [first, second]));
  await workDesk.refresh();
  render(screenOf());
  const heading = screen.getByRole('heading', { name: words.start.heading.replace('{project}', screen.getByTestId('work-project-name').textContent!) });
  await screen.findByLabelText('terminal');
  expect(heading).toBeInTheDocument();
});

it('keeps the folder chosen for a new task in its box and in the list, so the next start means the same one', async () => {
  open.projects = null;
  pick.folder = '/dev/blog';
  render(screenOf(monitorOf({ root: '/dev/shop' })));
  act(() => workDesk.openTask(NEW_TASK));
  fireEvent.change(screen.getByTestId('work-box-text'), { target: { value: 'fix login' } });
  fireEvent.click(screen.getByTestId('work-status-choose'));
  fireEvent.click(await screen.findByRole('option', { name: en.codeFolder.chooseOther }));
  await waitFor(() => expect(workDesk.read().boxes[NEW_TASK]).toMatchObject({ project: '/dev/blog', text: 'fix login' }));
  expect(screen.getByTestId('work-box-project')).toHaveTextContent('blog');
  expect(addedProjects.read()).toEqual(['/dev/blog']);
  act(() => addedProjects.remove('/dev/blog'));
});
