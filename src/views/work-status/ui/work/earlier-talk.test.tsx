import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { TalkView } from '@/shared/contract/task-asks';
import { LOADS_WITHIN_MS } from '@/shared/lib/agent-chat/talk/resumed-talk';
import { askedOf, lineOf, saidOf, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { withProgram } from '@/shared/lib/started-work/with-program.fixture';
import en from '../../../../../messages/en.json';
import { monitorOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { workDesk } from './desk';
import WorkScreen from './WorkScreen';

vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<object>()),
  useLocalVault: () => ({ manifest: null }),
  useConceptTitles: () => new Map(),
  useOpenFolderManifest: () => ({ docs: [] }),
  useLocalVaultState: () => ({ handle: null }),
}));
vi.mock('@/features/terminal', async (original) => ({ ...(await original<object>()), TerminalPane: () => <textarea aria-label="terminal" /> }));
vi.mock('@/features/projects-folder', async (original) => ({ ...(await original<object>()), useOpenChoice: () => null, useIsOverAllProjects: () => false }));
let listed: StartedTask[] = [];
const continues = vi.hoisted(() => vi.fn());
vi.mock('./desk', async () => {
  const { quietFolders, quietProjectDesk } = await import('../../model/work/project-desk.fixture');
  const { createWorkDesk } = await import('../../model/work/work-desk');
  const { scriptedStartedWork } = await import('@/shared/lib/started-work/started-work.fixture');
  const link = scriptedStartedWork({ list: async () => ({ is: 'done', value: listed }), continueTask: continues });
  return { ...quietProjectDesk(), workDesk: createWorkDesk({ folders: quietFolders, link, open: () => ({ library: { cols: 1, rows: 1 }, grid: () => null, onGrid: () => () => undefined, focus: vi.fn(), close: vi.fn(), onEnter: vi.fn(), onReport: vi.fn(), onResizedText: () => () => undefined, onKeyTyped: () => () => undefined, status: () => ({ hasEnded: false }), onStatus: vi.fn() }), end: async () => undefined, runsProgram: async () => null, now: () => 0, newId: () => 'box', asksReport: () => true, writesTicket: () => true }) };
});

const words = withProgram(en.workStatus.startWork);
const resting: StartedTask = { ...startedTask, id: 'refunds', title: 'Round the refunds', branch: 'refund-notes', folder: '/sample/refund-notes', repository: '/sample/shop', fromEarlierRun: 'agentOpened', canContinue: true, terminals: [] };
const other: StartedTask = { ...resting, id: 'mail', title: 'Mail the receipt', branch: 'mail', folder: '/sample/mail' };
const said = talkOf({ stands: 'ended', turns: [turnOf('one')], lines: [lineOf('p', askedOf('Round the refunds down')), lineOf('w', saidOf('The refunds are rounded down.'))] });

let asked: string[] = [];
let names: (string | null | Promise<string | null>)[] = [];
let held: Record<string, TalkView> = {};
let tellNew: ((view: TalkView) => void) | null = null;

const settled = () => act(async () => { await vi.dynamicImportSettled(); });
async function open(...tasks: StartedTask[]) {
  listed = tasks;
  await workDesk.refresh();
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><WorkScreen isWhereArrived monitor={monitorOf({})} notice={null} onChooseFolder={vi.fn()} /></IntlProvider>);
  press(tasks[0]!);
  await screen.findByTestId('work-task');
}
const press = (task: StartedTask) => fireEvent.click([...document.querySelectorAll('[data-row-button]')].find((row) => row.textContent!.includes(task.title))!);

beforeEach(() => {
  asked = [];
  names = ['earlier-1'];
  held = { 'earlier-1': said };
  vi.stubGlobal('isTauri', true);
  vi.stubGlobal('__TAURI_INTERNALS__', {
    transformCallback: () => 1,
    unregisterCallback: () => {},
    invoke: invokeOf({
      task_ends: () => ({ ends: [] }),
      task_earlier_talk: async ({ task }) => {
        asked.push(task);
        return { terminal: await (names.length > 1 ? names.shift()! : names[0]!) };
      },
      task_talk: {
        open: ({ terminal }, tell) => {
          const talk = held[terminal];
          if (!talk) return { refused: { code: 'task-talk-no-talk', class: 'changed', retry: { kind: 'never' } } };
          tell.snapshot({ talk });
          if (terminal !== 'earlier-1') tellNew = (view) => tell.snapshot({ talk: view });
          return undefined;
        },
      },
    }),
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('shows a task opened again what was said in it, that it is not running, and Continue', async () => {
  await open(resting);
  expect(await screen.findByTestId('work-earlier-talk')).toHaveTextContent('The refunds are rounded down.');
  const box = screen.getByTestId('talk-box');
  expect(screen.getByTestId('talk-box-rests')).toHaveTextContent(words.rests);
  expect(box).toContainElement(screen.getByTestId('work-continue'));
  const branch = screen.getByTestId('work-branch');
  expect([branch.textContent, branch.title]).toEqual(['refund-notes', '/sample/refund-notes']);
  expect(screen.queryByTestId('work-resting')).toBeNull();
  expect(screen.queryByTestId('talk-seat')).toBeNull();
});

it('goes on with what is written, once, and has the words back where nothing opened', async () => {
  let refuse!: () => void;
  const goOn = vi.spyOn(workDesk, 'continueTask').mockImplementation(() => new Promise((end) => { refuse = () => end(null); }));
  await open(resting);
  const field = await screen.findByTestId('talk-box-text');
  fireEvent.change(field, { target: { value: 'And the tests' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(goOn.mock.calls).toEqual([['refunds', 'And the tests', undefined]]);
  expect(screen.getByTestId('talk-under-way')).toHaveTextContent('And the tests');
  expect(screen.getByTestId('work-continue')).toBeDisabled();
  await act(async () => refuse());
  expect(field).toHaveValue('And the tests');
  expect(screen.queryByTestId('talk-under-way')).toBeNull();
  goOn.mockClear();
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.click(screen.getByTestId('work-continue'));
  expect(goOn.mock.calls, 'without a word it only opens').toEqual([['refunds', '', undefined]]);
  await act(async () => refuse());
  goOn.mockRestore();
});

it('sends nobody to a terminal for the part that is missing', async () => {
  held = { 'earlier-1': { ...said, hasUnheardPast: true, lines: [...said.lines, lineOf('g', { kind: 'gap', sinceAt: null })] } };
  await open(resting);
  const talk = await screen.findByTestId('work-earlier-talk');
  expect(talk).toHaveTextContent(en.workStatus.conversation.past.earlier);
  expect(talk).not.toHaveTextContent(/terminal/i);
});

it('shows neither the resting screen nor its sentence while the words are read', async () => {
  let tell!: (name: string | null) => void;
  names = [new Promise<string | null>((resolve) => (tell = resolve))];
  await open(resting);
  await settled();
  expect(screen.getByTestId('work-earlier-reads')).toBeInTheDocument();
  expect(screen.queryByTestId('work-resting')).toBeNull();
  expect(screen.queryByTestId('work-agent-ended')).toBeNull();
  await act(async () => tell(null));
  expect(await screen.findByTestId('work-resting')).toHaveTextContent(words.restingWordless);
  expect(screen.getByTestId('work-continue')).toBeVisible();
});

it('says that nothing is kept where the file holds no word', async () => {
  held = { 'earlier-1': talkOf({ stands: 'ended' }) };
  await open(resting);
  expect(await screen.findByTestId('work-resting')).toHaveTextContent(words.restingWordless);
});

it('asks again for words that were let go of, and gives up on ones that never stand', async () => {
  names = ['let-go', 'earlier-1'];
  await open(resting);
  expect(await screen.findByTestId('work-earlier-talk')).toHaveTextContent('The refunds are rounded down.');
  expect(asked).toHaveLength(2);
  cleanup();
  names = ['let-go'];
  await open(resting);
  expect(await screen.findByTestId('work-resting')).toHaveTextContent(words.resting);
  expect(asked).toHaveLength(5);
});

it('reads the task that is opened alone, and anew each time it is opened', async () => {
  await open(resting, other);
  await screen.findByTestId('work-earlier-talk');
  expect(asked).toEqual(['refunds']);
  press(other);
  await screen.findByTestId('work-earlier-talk');
  expect(asked).toEqual(['refunds', 'mail']);
  press(resting);
  await screen.findByTestId('work-earlier-talk');
  expect(asked).toEqual(['refunds', 'mail', 'refunds']);
});

it.each<{ of: string; task: Partial<StartedTask>; shows: string }>([
  { of: 'whose folder is gone', task: { place: { is: 'gone', branchIsThere: true }, canContinue: false }, shows: 'work-resting' },
  { of: 'whose agent was never opened', task: { fromEarlierRun: 'noAgentOpened' }, shows: 'work-resting' },
  { of: 'whose message was never sent', task: { fromEarlierRun: null, holdsMessage: true }, shows: 'work-resting' },
  { of: 'that runs', task: { fromEarlierRun: null, canContinue: false, terminals: startedTask.terminals }, shows: 'work-agent' },
  { of: 'that has ended in its terminal', task: { fromEarlierRun: null, terminals: startedTask.terminals.map((each) => ({ ...each, isRunning: false, agent: { is: 'ended' as const, status: 0 } })) }, shows: 'work-agent' },
])('leaves a task $of as it was', async ({ task, shows }) => {
  await open({ ...resting, ...task });
  expect(await screen.findByTestId(shows)).toBeInTheDocument();
  await settled();
  expect(asked).toEqual([]);
  expect(screen.queryByTestId('work-earlier-talk')).toBeNull();
});

let opened = 0;
/** Continue opens the agent of `resting` in a terminal of its own, whose place is chosen for as long as the page lives. */
async function goOn(message = '') {
  const id = `new-${(opened += 1)}`;
  const [terminal] = startedTask.terminals;
  const running: StartedTask = { ...resting, fromEarlierRun: null, canContinue: false, terminals: [{ ...terminal!, id }] };
  held = { ...held, [id]: talkOf({ hears: 'not-yet' }) };
  continues.mockImplementation(async () => {
    listed = [running];
    return { is: 'done', value: id };
  });
  const field = await screen.findByTestId('talk-box-text');
  if (message) fireEvent.change(field, { target: { value: message } });
  await act(async () => { fireEvent.click(screen.getByTestId('work-continue')); });
  await settled();
  return running;
}

it('stays in the conversation as Continue opens it again, says so, and goes on in it', async () => {
  await open(resting);
  await goOn('And the tests');
  expect(screen.getByTestId('work-talk')).toBeVisible();
  expect(screen.getByTestId('work-talk')).toHaveTextContent('The refunds are rounded down.');
  expect(screen.getByTestId('talk-under-way')).toHaveTextContent('And the tests');
  expect(screen.getByTestId('talk-box-rests')).toHaveTextContent(words.agentOpens);
  expect(screen.getByTestId('work-continue')).toBeDisabled();
  const field = screen.getByTestId('talk-box-text');
  expect(field).toHaveFocus();
  expect(field, 'the message is on its way, not given back').toHaveValue('');
  await act(async () => tellNew!({ ...said, stands: 'works', turns: [...said.turns, turnOf('two')], lines: [...said.lines, { ...lineOf('p2', askedOf('And the tests')), saidAt: new Date(Date.now() + 1000).toISOString() }] }));
  expect(screen.queryByTestId('talk-box-rests')).toBeNull();
  expect(screen.queryByTestId('talk-under-way')).toBeNull();
  expect(screen.getAllByTestId('talk-person')).toHaveLength(2);
});

it('moves nobody to the terminal where the start takes long, but says so with the way there', async () => {
  await open(resting);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  await goOn();
  await act(async () => vi.advanceTimersByTimeAsync(LOADS_WITHIN_MS));
  vi.useRealTimers();
  expect(screen.getByTestId('work-talk')).toBeVisible();
  expect(screen.getByTestId('talk-box-rests')).toHaveTextContent(/may be asking something in the terminal/i);
  fireEvent.click(screen.getByTestId('talk-box-open-terminal'));
  expect(screen.getByTestId('work-talk')).not.toBeVisible();
});

it('opens a task on its terminal where its conversation did not stand in the middle', async () => {
  await open(resting, other);
  await screen.findByTestId('work-earlier-talk');
  press(other);
  await screen.findByTestId('work-earlier-talk');
  const [terminal] = startedTask.terminals;
  held = { ...held, 'by-itself': { ...said, stands: 'no-turn' } };
  listed = [{ ...resting, fromEarlierRun: null, canContinue: false, terminals: [{ ...terminal!, id: 'by-itself' }] }, other];
  await act(async () => { await workDesk.refresh(); });
  press(resting);
  await settled();
  expect(screen.queryByTestId('work-talk')).toBeNull();
});

it('gives the words back and says why where the agent ended before it went on, with the way to its terminal', async () => {
  await open(resting);
  const running = await goOn('And the tests');
  listed = [{ ...running, canContinue: true, terminals: [{ ...running.terminals[0]!, isRunning: false, agent: { is: 'ended', status: 1 } }] }];
  await act(async () => {
    tellNew!(talkOf({ hears: 'yes', stands: 'ended' }));
    await workDesk.refresh();
  });
  expect(screen.getByTestId('work-talk')).toHaveTextContent('The refunds are rounded down.');
  expect(screen.getByTestId('talk-box-text')).toHaveValue('And the tests');
  expect(screen.getByTestId('talk-box-notice')).toHaveTextContent(/Claude Code ended/);
  expect(screen.getByTestId('work-continue')).toBeEnabled();
  expect(screen.getByTestId('talk-box-open-terminal')).toBeVisible();
});
