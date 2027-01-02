import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { talkBoxes } from '@/features/talk-box';
import type { SavedRules } from '@/shared/contract/new-tasks';
import type { ListedRefs } from '@/shared/contract/git-history';
import { plannedStart, startedTask, twoVersions } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, StartedWorkLink } from '@/shared/lib/started-work/started-work-link';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { branchLike, refsWith } from '@/tests/helpers/repository-refs';

import { withProgram } from '@/shared/lib/started-work/with-program.fixture';
import en from '../../../../../../messages/en.json';
import { boxOf, NEW_TASK } from '../../../model/work/start-boxes';
import { workDesk } from '../desk';
import { DeskForm, type DeskFormProps } from './DeskForm';

const native = vi.hoisted(() => ({ isApp: false, invoke: (() => Promise.reject(new Error('nothing is asked'))) as (command: string, input: unknown) => unknown }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.isApp, Channel: class { onmessage = () => undefined; }, invoke: (command: string, input: unknown) => native.invoke(command, input) }));
vi.mock('@tauri-apps/api/event', () => ({ TauriEvent: {}, listen: async () => () => undefined }));
const git = vi.hoisted(() => ({ refs: null as ListedRefs | null, fetches: 0, fetched: null as ListedRefs | null }));
vi.mock('@/shared/lib/git/repository/refs', () => ({
  codeFolderRefs: async () => git.refs,
  fetchCodeFolder: async () => {
    git.fetches += 1;
    git.refs = git.fetched ?? git.refs;
    return true;
  },
}));
vi.mock('@/entities/vault-session', async (original) => ({ ...(await original<object>()), useLocalVaultState: () => ({ handle: null }) }));
const accounts = vi.hoisted(() => ({ list: null as unknown }));
vi.mock('./use-start-accounts', () => ({ useStartAccounts: () => accounts.list ?? { accounts: [], opensOn: null } }));
const found = vi.hoisted(() => ({ agents: [] as { id: string; cliPath: string | null; cliInApp: boolean }[] }));
vi.mock('../use-agent-runtimes', async (original) => ({ ...(await original<object>()), useAgentRuntimes: () => found.agents }));
// The map's places have their own tests.
vi.mock('../start-place', () => ({ PlaceChoice: () => null, PlaceMeeting: () => null }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
const link = vi.hoisted(() => ({ calls: {} as Partial<StartedWorkLink>, tasks: [] as StartedTask[] }));
vi.mock('../desk', async () => {
  const { createWorkDesk } = await import('../../../model/work/work-desk');
  const { quietFolders } = await import('../../../model/work/project-desk.fixture');
  const { scriptedStartedWork: scripted } = await import('@/shared/lib/started-work/started-work.fixture');
  const answers = scripted();
  const calls = new Proxy(answers, { get: (of, name) => (name === 'list' ? async () => ({ is: 'done', value: link.tasks }) : ((link.calls as Record<string | symbol, unknown>)[name] ?? Reflect.get(of, name))) });
  return { workDesk: createWorkDesk({ folders: quietFolders, link: calls, open: () => ({ library: { cols: 1, rows: 1 }, focus: vi.fn(), close: vi.fn(), onEnter: vi.fn(), onReport: vi.fn(), onResizedText: () => () => undefined, onKeyTyped: () => () => undefined, status: () => ({ hasEnded: false }), onStatus: vi.fn() }) as never, end: async () => undefined, runsProgram: async () => null, now: () => 0, newId: () => `box-${Math.random()}`, asksReport: () => true, writesTicket: () => true }) };
});

const words = withProgram(en.workStatus.startWork);
const at = (n: number) => String(n).padStart(40, '0');
const HELD = '/code/shop-worktrees/fix-login';

let start = vi.fn<StartedWorkLink['start']>();

beforeEach(async () => {
  start = vi.fn(async (id) => {
    const task = { ...startedTask, id };
    link.tasks = [task];
    return { is: 'started', task };
  });
  Object.assign(link, { calls: { start }, tasks: [] });
  Object.assign(git, {
    fetches: 0,
    fetched: null,
    refs: refsWith({
      branches: [branchLike('main', at(1), { isCurrent: true }), branchLike('feat/list', at(2), { committedAt: '2026-12-27T00:00:00.000Z' }), branchLike('fix/login', at(3), { openIn: HELD, openInWorktreeId: 'login' })],
      remotes: [{ name: 'origin', branches: [{ name: 'fix/theirs', hash: at(4), subject: 'from a teammate', committedAt: null }], leftOut: 0 }],
    }),
  });
  await workDesk.refresh();
  workDesk.editBox(NEW_TASK, { text: '', branch: null, goesOnWith: null, opensTerminalOnly: false, agent: 'claude', account: null, model: null, rules: null, preview: null, refusal: null });
});
afterEach(() => {
  native.isApp = false;
  accounts.list = null;
  found.agents = [];
  cleanup();
  localStorage.clear();
});

async function draw(parts: Partial<DeskFormProps & { task: StartedTask; onClose: () => void }> = {}) {
  const [onTask, onOutside, onClose] = [vi.fn(), vi.fn(), vi.fn()];
  render(
    <IntlProvider locale="en" messages={en}>
      <DeskForm repository="/code/shop" projects={null} waiting={new Set()} onTask={onTask} onOutside={onOutside} onClose={onClose} presses={1} nowMs={1_798_000_120_000} {...parts} />
    </IntlProvider>,
  );
  await screen.findByTestId('new-worktree-choose');
  return { onTask, onOutside, onClose, field: screen.getByTestId('work-box-text') };
}
const write = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const button = () => screen.getByTestId('work-box-start');
const requestOf = () => start.mock.calls[0]![1];
const planned = async () => waitFor(() => expect(screen.getByTestId('new-worktree-choose').title).toContain(plannedStart.branch));
const openBranches = async () => {
  fireEvent.click(screen.getByTestId('new-worktree-choose'));
  await waitFor(() => expect(screen.getAllByTestId('new-worktree-branch-row').length).toBeGreaterThan(1));
  return screen.getByTestId('new-worktree-find');
};

it('starts at Enter once something is written, and not at Shift+Enter, a held key, or the Enter that finishes a syllable', async () => {
  const { field, onClose } = await draw();
  expect(field).toHaveFocus();
  fireEvent.keyDown(field, { key: 'Enter' });
  write(field, 'fix login');
  await planned();
  fireEvent.keyDown(field, { key: 'Enter', isComposing: true, keyCode: 229 });
  fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
  fireEvent.keyDown(field, { key: 'Enter', repeat: true });
  expect(start).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(requestOf()).toMatchObject({ message: 'fix login', branch: plannedStart.branch, goesOnWith: undefined, opensTerminalOnly: undefined });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it('starts nothing without a sentence, save on a branch somebody named, and then with the button alone', async () => {
  const { field } = await draw();
  await planned();
  expect(button()).toBeDisabled();
  act(() => workDesk.editBox(NEW_TASK, { branch: 'fix/own-name' }));
  expect(screen.getByTestId('new-worktree-note'), 'an agent without a request is told before the press').toHaveTextContent(words.opensEmpty);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(start).not.toHaveBeenCalled();
  fireEvent.click(button());
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
});

it('makes a worktree of a branch that is only on the remote, found by typing', async () => {
  const { field } = await draw();
  write(await openBranches(), 'theirs');
  expect(screen.getAllByTestId('new-worktree-branch-row')).toHaveLength(1);
  fireEvent.keyDown(screen.getByTestId('new-worktree-find'), { key: 'Enter' });
  expect(field).toHaveFocus();
  expect(button()).toHaveTextContent(words.create);
  fireEvent.click(button());
  await waitFor(() => expect(requestOf()).toMatchObject({ goesOnWith: 'refs/remotes/origin/fix/theirs' }));
});

it('fetches where no branch is found, and makes a new one of the name', async () => {
  await draw();
  const find = await openBranches();
  git.fetched = { ...git.refs!, branches: [...git.refs!.branches, branchLike('fix/late', at(9))] };
  write(find, 'late');
  await act(async () => fireEvent.click(screen.getAllByTestId('new-worktree-branch-row')[1]!));
  expect(git.fetches).toBe(1);
  await waitFor(() => expect(screen.getAllByTestId('new-worktree-branch-row')).toHaveLength(1));
  expect(screen.getByTestId('new-worktree-branch-row')).toHaveTextContent('fix/late');
  write(find, 'brand-new');
  fireEvent.keyDown(find, { key: 'Enter' });
  expect(screen.getByTestId('new-worktree-choose')).toHaveTextContent('brand-new');
});

it('leads to the task that works on a branch, and moves the words to its message box unsent', async () => {
  link.tasks = [{ ...startedTask, folder: HELD }];
  await workDesk.refresh();
  const { field, onTask, onClose } = await draw();
  write(field, 'and the tests');
  act(() => workDesk.editBox(NEW_TASK, { goesOnWith: 'refs/heads/fix/login' }));
  expect(button()).toHaveTextContent(words.openIt);
  expect(screen.getByTestId('new-worktree-note')).toHaveTextContent(words.openItNote);
  expect(screen.queryByTestId('new-worktree-agent')).toBeNull();
  fireEvent.click(button());
  expect(onTask).toHaveBeenCalledWith(startedTask.id);
  expect(onClose).toHaveBeenCalled();
  expect(talkBoxes.read(startedTask.id).draft).toBe('and the tests');
  expect(workDesk.read().boxes[NEW_TASK]!.text).toBe('');
  expect(start).not.toHaveBeenCalled();
});

it('starts in a worktree that is there and nobody works in', async () => {
  await draw();
  act(() => workDesk.editBox(NEW_TASK, { goesOnWith: 'refs/heads/fix/login' }));
  expect(button()).toHaveTextContent(words.startHere);
  act(() => workDesk.editBox(NEW_TASK, { opensTerminalOnly: true }));
  expect(button()).toHaveTextContent(words.openTerminal);
  fireEvent.click(button());
  await waitFor(() => expect(requestOf()).toMatchObject({ goesOnWith: 'refs/heads/fix/login', opensTerminalOnly: true }));
});

it('says that a terminal alone reads no request', async () => {
  const { field } = await draw();
  write(field, 'fix login');
  act(() => workDesk.editBox(NEW_TASK, { opensTerminalOnly: true }));
  expect(screen.getByTestId('new-worktree-note')).toHaveTextContent(words.terminalNames);
  await openBranches();
  write(screen.getByTestId('work-box-branch-field'), 'fix/own-name');
  expect(screen.getByTestId('new-worktree-note')).toHaveTextContent(words.terminalTitles);
  write(field, '');
  expect(screen.queryByTestId('new-worktree-note')).toBeNull();
});

it('makes a worktree with a terminal alone at Enter with nothing written', async () => {
  const { field } = await draw();
  act(() => workDesk.editBox(NEW_TASK, { opensTerminalOnly: true }));
  await waitFor(() => expect(button()).toBeEnabled());
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
});

it('waits for the count of changes in a worktree before it lets anyone start among them', async () => {
  link.calls = { start, preview: vi.fn(() => new Promise<never>(() => undefined)) };
  const chosen = { goesOnWith: 'refs/heads/fix/login', preview: null };
  await draw();
  act(() => workDesk.editBox(NEW_TASK, chosen));
  expect(button()).toBeDisabled();
  cleanup();
  await draw({ uncommittedOf: () => 4 });
  act(() => workDesk.editBox(NEW_TASK, chosen));
  expect(button()).toBeEnabled();
  expect(screen.getByText('4 uncommitted changes')).toBeInTheDocument();
});

it('says of a name that is taken so under the box, and takes the free one at a press', async () => {
  link.calls = { start, preview: vi.fn(async ({ branch }) => (branch === 'main-2' ? { ...plannedStart, branch } : { ...plannedStart, problem: { is: 'nameTaken' as const, free: 'main-2' } })) };
  await draw();
  await openBranches();
  write(screen.getByTestId('work-box-branch-field'), 'main');
  expect(await screen.findByRole('alert')).toHaveTextContent(words.name.taken);
  expect(button()).toBeDisabled();
  fireEvent.click(screen.getByTestId('new-worktree-free-name'));
  expect(screen.getByTestId('work-box-branch-field')).toHaveValue('main-2');
  await waitFor(() => expect(button()).toBeEnabled());
});

it('keeps the sentence where nothing can start, and says why', async () => {
  act(() => workDesk.editBox(NEW_TASK, { text: 'fix login' }));
  render(
    <IntlProvider locale="en" messages={en}>
      <DeskForm repository="/plain" projects={null} unusable="plain is not a Git repository" waiting={new Set()} onTask={vi.fn()} onOutside={vi.fn()} presses={1} nowMs={0} />
    </IntlProvider>,
  );
  expect(screen.getByTestId('work-box-text')).toHaveValue('fix login');
  expect(screen.getByRole('alert')).toHaveTextContent('plain is not a Git repository');
  expect(screen.queryByText(words.start.lead), 'nothing promises a branch that cannot be made').toBeNull();
  expect(button()).toBeDisabled();
  fireEvent.keyDown(screen.getByTestId('work-box-text'), { key: 'Enter' });
  expect(start).not.toHaveBeenCalled();
});

it('keeps the window, the words and the reason where the account let nothing start', async () => {
  start = vi.fn(async () => ({ is: 'refused' as const, why: { is: 'account' as const, why: { is: 'folderGone' as const } } }));
  link.calls = { start };
  const { field, onClose } = await draw();
  write(field, 'fix login');
  await planned();
  fireEvent.click(button());
  expect(await screen.findByRole('alert')).toHaveTextContent(words.fail.start);
  expect(screen.getByTestId('work-box-says')).toHaveTextContent(en.workStatus.taskAccount.folderGone);
  expect(field).toHaveValue('fix login');
  expect(screen.getByTestId('work-accounts')).toHaveAttribute('href', '/agents/');
  expect(onClose).not.toHaveBeenCalled();
});

it('says before a press that Claude Code is missing, with the way to set it up, and can still be pressed', async () => {
  link.calls = { start, preview: vi.fn(async () => ({ ...plannedStart, agentMissing: true })) };
  const { field } = await draw();
  write(field, 'fix login');
  await waitFor(() => expect(screen.getByTestId('new-worktree-note')).toHaveTextContent(words.agentMissing));
  expect(screen.getByTestId('new-worktree-agent')).toHaveTextContent(words.start.setUp);
  expect(screen.getByTestId('work-set-up-agent')).toHaveAttribute('href', '/agents/?tab=agents');
  expect(button()).toBeEnabled();
});

it('goes on with the task a failed start became, and starts that one again', async () => {
  const failedAs = (id: string): StartedTask => ({ ...startedTask, title: 'fix login', unsent: 'fix login', phase: { is: 'failed', ended: 'failed', said: ['fatal: no space left on device'], left: { folder: null, branch: null } }, id });
  start = vi.fn(async (id) => {
    link.tasks = [failedAs(id)];
    return { is: 'started', task: failedAs(id) };
  });
  link.calls = { start };
  const { field, onClose } = await draw();
  write(field, 'fix login');
  await planned();
  fireEvent.click(button());
  expect(await screen.findByText('fatal: no space left on device', { exact: false })).toBeInTheDocument();
  expect(field).toHaveValue('fix login');
  expect(onClose).not.toHaveBeenCalled();
  expect(button()).toHaveTextContent(words.createAgain);
  await waitFor(() => expect(button()).not.toHaveAttribute('aria-busy'));
  fireEvent.click(button());
  await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
  expect(start.mock.calls[1]![0], 'the same task').toBe(start.mock.calls[0]![0]);
});

it('takes a pasted picture into the request, tells the agent its file, and takes pasted text as text', async () => {
  URL.createObjectURL = () => 'blob:picture';
  const file = '/tmp/atlas-pictures-x/picture-1.png';
  native.invoke = invokeOf({ talk_picture_keep: { offer: () => ({ shown: null }), press: () => [{ kind: 'done', did: { file, number: 1 } }] } });
  const { field } = await draw();
  native.isApp = true;
  write(field, 'fix this ');
  const picture = new File(['x'], 'image.png', { type: 'image/png' });
  const paste = (text: string) => fireEvent.paste(field, { clipboardData: { getData: () => text, items: [{ kind: 'file', type: 'image/png', getAsFile: () => picture }] } });
  paste('words');
  expect(screen.queryByTestId('message-pictures')).toBeNull();
  paste('');
  expect(await screen.findByTestId('message-pictures')).toBeInTheDocument();
  expect(field).toHaveValue('fix this [Image 1] ');
  await planned();
  fireEvent.click(button());
  await waitFor(() => expect(requestOf()).toMatchObject({ message: `fix this [Image 1] \n\n[Image 1]: @"${file}"` }));
});

it('lets the system rewrite nothing that is typed', async () => {
  const { field } = await draw();
  for (const [name, value] of [['spellcheck', 'false'], ['autocorrect', 'off'], ['autocapitalize', 'off']] as const) expect(field).toHaveAttribute(name, value);
});

it('makes nothing before a project is chosen', async () => {
  const projects = { open: ['shop', 'blog'].map((name) => ({ name, path: `/dev/${name}` })), meant: null, nameOf: (path: string) => path };
  act(() => workDesk.editBox(NEW_TASK, { text: 'fix login', project: null }));
  render(
    <IntlProvider locale="en" messages={en}>
      <DeskForm repository={null} projects={projects} waiting={new Set()} onTask={vi.fn()} onOutside={vi.fn()} presses={1} nowMs={0} />
    </IntlProvider>,
  );
  expect(button()).toBeDisabled();
  fireEvent.keyDown(screen.getByTestId('work-box-text'), { key: 'Enter' });
  fireEvent.click(screen.getAllByTestId('work-box-project')[1]!);
  await waitFor(() => expect(button()).toBeEnabled());
  fireEvent.click(button());
  await waitFor(() => expect(requestOf()).toMatchObject({ repositoryPath: '/dev/blog' }));
});

it('makes nothing on a branch that is gone, and takes the one here for its namesake on origin', async () => {
  workDesk.editBox(NEW_TASK, { goesOnWith: 'refs/heads/deleted' });
  await draw();
  await waitFor(() => expect(workDesk.read().boxes[NEW_TASK]!.goesOnWith).toBeNull());
  expect(screen.getByTestId('new-worktree-choose')).toHaveTextContent(words.newBranch);
  cleanup();
  workDesk.editBox(NEW_TASK, { goesOnWith: 'refs/remotes/origin/feat/list' });
  await draw();
  await waitFor(() => expect(workDesk.read().boxes[NEW_TASK]!.goesOnWith).toBe('refs/heads/feat/list'));
});

it('keeps the chosen branch where the branches could not be read', async () => {
  git.refs = null;
  workDesk.editBox(NEW_TASK, { goesOnWith: 'refs/heads/feat/list' });
  render(
    <IntlProvider locale="en" messages={en}>
      <DeskForm repository="/code/shop" projects={null} waiting={new Set()} onTask={vi.fn()} onOutside={vi.fn()} onClose={vi.fn()} presses={1} nowMs={0} />
    </IntlProvider>,
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(workDesk.read().boxes[NEW_TASK]!.goesOnWith).toBe('refs/heads/feat/list');
});

it('calls the project by its repository where the map lies in a folder of it', async () => {
  git.refs = { ...git.refs!, worktrees: [{ id: null, path: '/code/shop', folderName: 'shop', branch: 'main', hash: at(1), isThis: true, isMissing: false }] };
  await draw({ repository: '/code/shop/atlas', onChooseFolder: vi.fn() });
  expect(screen.getByTestId('work-status-choose')).toHaveTextContent('shop');
});

it('leads from the only folder to another one, and says it once where that folder cannot be used', async () => {
  const onChooseFolder = vi.fn();
  const at = (unusable?: string) => (
    <IntlProvider locale="en" messages={en}>
      <DeskForm repository="/code/shop" projects={null} unusable={unusable} waiting={new Set()} onChooseFolder={onChooseFolder} onTask={vi.fn()} onOutside={vi.fn()} presses={1} nowMs={0} />
    </IntlProvider>
  );
  const { rerender } = render(at());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  fireEvent.click(screen.getByTestId('work-status-choose'));
  fireEvent.click(await screen.findByRole('option', { name: en.codeFolder.chooseOther }));
  expect(onChooseFolder).toHaveBeenCalledOnce();
  rerender(at('No Git here.'));
  expect(screen.queryByTestId('work-status-choose')).toBeNull();
  expect(screen.getByTestId('new-worktree-pick-folder')).toBeVisible();
});

it('asks for the tasks as it opens, so a worktree taken since is not offered as free', async () => {
  link.tasks = [startedTask];
  await draw();
  await waitFor(() => expect(workDesk.read().tasks).toEqual([startedTask]));
});

/** The window over a project with these versions; `null` for one whose versions cannot be read. */
async function drawWith(rules: SavedRules | null, repository: string) {
  native.isApp = true;
  let hasAsked = false;
  native.invoke = invokeOf({ rule_versions: () => { hasAsked = true; return rules ? { kind: 'read', rules } : { kind: 'unread', why: 'damaged' }; } }, () => Promise.reject(new Error('not asked here')));
  const drawn = await draw({ repository });
  await waitFor(() => expect(hasAsked).toBe(true));
  await planned();
  return drawn;
}
const pickIn = async (testId: string, option: string) => {
  fireEvent.click(screen.getByTestId(testId));
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(option) }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
};
const said = en.ruleVersions;

it('shows a person who never saved rules the window they had, and starts with what it started with', async () => {
  const { field } = await drawWith({ ...twoVersions, versions: [], next: 1 }, '/code/never-saved');
  write(field, 'fix login');
  fireEvent.click(screen.getByTestId('new-worktree-agent'));
  expect(await screen.findByTestId('new-worktree-terminal-only')).toBeVisible();
  expect(screen.queryByTestId('new-worktree-model')).toBeNull();
  expect(screen.queryByTestId('new-worktree-rules')).toBeNull();
  expect(screen.queryByText(said.guards)).toBeNull();
  await planned();
  fireEvent.click(button());
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(JSON.parse(JSON.stringify(requestOf()))).not.toHaveProperty('model');
  expect(JSON.parse(JSON.stringify(requestOf()))).not.toHaveProperty('rules');
});

it('starts on the model and the version picked, and takes the usual version of a model picked after', async () => {
  const { field } = await drawWith(twoVersions, '/code/two-versions');
  write(field, 'fix login');
  fireEvent.click(screen.getByTestId('new-worktree-agent'));
  const rules = await screen.findByTestId('new-worktree-rules');
  expect(rules).toHaveTextContent(said.folder);
  expect(screen.getByTestId('new-worktree-rules-note'), 'Opus has a usual one that no model picked would miss').toHaveTextContent(said.pickModel);
  await pickIn('new-worktree-rules', 'Rules v1');
  await pickIn('new-worktree-model', 'Opus');
  expect(screen.getByTestId('new-worktree-rules'), 'the usual one of Opus').toHaveTextContent('Rules v2');
  expect(screen.getByTestId('new-worktree-rules-note')).toHaveTextContent(said.guards);
  expect(screen.getByTestId('new-worktree-agent')).toHaveTextContent('Opus');
  await pickIn('new-worktree-rules', 'Rules v1');
  await planned();
  fireEvent.click(button());
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(requestOf()).toMatchObject({ model: 'opus', rules: { kind: 'version', number: 1 } });
});

it.each([
  ['a terminal alone', { opensTerminalOnly: true }],
  ['a worktree that is there', { goesOnWith: 'refs/heads/fix/login' }],
])('offers no model and no version for %s', async (_, box) => {
  await drawWith(twoVersions, '/code/two-versions');
  fireEvent.click(screen.getByTestId('new-worktree-agent'));
  expect(await screen.findByTestId('new-worktree-rules')).toBeVisible();
  act(() => workDesk.editBox(NEW_TASK, box));
  await waitFor(() => expect(screen.queryByTestId('new-worktree-rules')).toBeNull());
  expect(screen.queryByTestId('new-worktree-model')).toBeNull();
});

it('says why a version could not be used, starts nothing, and keeps the words', async () => {
  start = vi.fn(async () => ({ is: 'refused', why: { is: 'rules', version: 1, why: 'otherProgram' } }));
  link.calls = { start };
  const { field, onClose } = await drawWith(twoVersions, '/code/two-versions');
  write(field, 'fix login');
  fireEvent.click(screen.getByTestId('new-worktree-agent'));
  await screen.findByTestId('new-worktree-rules');
  await pickIn('new-worktree-rules', 'Rules v1');
  await planned();
  fireEvent.click(button());
  expect(await screen.findByText(new RegExp(said.reason.otherProgram.slice(0, 40)))).toBeVisible();
  expect(field).toHaveValue('fix login');
  expect(onClose).not.toHaveBeenCalled();
});

it('keeps what was picked where the versions can no longer be read, until the person takes the folder\'s', async () => {
  act(() => workDesk.editBox(NEW_TASK, { text: 'fix login', model: 'opus', rules: { kind: 'version', number: 2 }, refusal: { is: 'rules', version: 0, why: 'unreadable' } }));
  await drawWith(null, '/code/unread');
  fireEvent.click(screen.getByTestId('new-worktree-agent'));
  await screen.findByTestId('new-worktree-rules');
  expect(screen.getByText(said.listUnread)).toBeVisible();
  expect(screen.getByTestId('new-worktree-rules')).toHaveTextContent('Rules v2');
  expect(screen.getByTestId('new-worktree-note')).toHaveTextContent(said.pickFolder);
  await pickIn('new-worktree-rules', said.folder);
  expect(boxOf(workDesk.read().boxes, NEW_TASK)).toMatchObject({ model: 'opus', rules: { kind: 'folder' } });
  expect(screen.queryByText(said.pickFolder)).toBeNull();
  await planned();
  expect(button()).toBeEnabled();
});

it('starts on no model picked for another project where this one saved no rules', async () => {
  act(() => workDesk.editBox(NEW_TASK, { model: 'opus', rules: null }));
  await drawWith({ ...twoVersions, versions: [], next: 1 }, '/code/saved-none');
  await waitFor(() => expect(boxOf(workDesk.read().boxes, NEW_TASK)).toMatchObject({ model: null, rules: null }));
});

it('starts this task alone on the account that was picked, and names none where nobody picked', async () => {
  const account = (id: string, name: string, canOpen = true) => ({ id, name, canOpen, limits: [{ window: 'weekly', percent: 58, level: 'plain' }] });
  accounts.list = { accounts: [account('computer', 'Home'), account('work', 'Work'), account('gone', 'Old', false)], opensOn: 'computer' };
  const { field } = await draw();
  write(field, 'fix login');
  const agent = screen.getByTestId('new-worktree-agent');
  expect(agent).toHaveTextContent('Home');
  fireEvent.click(agent);
  const offered = await screen.findAllByTestId('new-worktree-account');
  expect(offered.map((one) => one.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
  expect(offered[2]).toBeDisabled();
  expect(within(offered[1]!).getByTitle('Work'), 'a name too long for the menu is told whole').toBeVisible();
  fireEvent.click(offered[1]!);
  expect(agent).toHaveTextContent('Work');
  expect(field, 'the keys go on in the sentence').toHaveFocus();
  await planned();
  fireEvent.click(button());
  await waitFor(() => expect(requestOf()).toMatchObject({ account: 'work' }));
  await waitFor(() => expect(boxOf(workDesk.read().boxes, NEW_TASK).account, 'the next task opens on the usual one').toBeNull());
});

it('asks for an account where the one of the project left the list, which a start would be refused for', async () => {
  const account = (id: string, name: string) => ({ id, name, canOpen: true, limits: [] });
  accounts.list = { accounts: [account('computer', 'Home'), account('work', 'Work')], opensOn: null };
  const { field } = await draw();
  write(field, 'fix login');
  await planned();
  expect(screen.getByTestId('new-worktree-agent')).toHaveTextContent(words.start.chooseAccount);
  expect(screen.getByTestId('new-worktree-note')).toHaveTextContent(words.start.chooseAccountFirst);
  expect(button()).toBeDisabled();
  fireEvent.click(screen.getByTestId('new-worktree-agent'));
  fireEvent.click((await screen.findAllByTestId('new-worktree-account'))[1]!);
  expect(screen.queryByTestId('new-worktree-note')).toBeNull();
  fireEvent.click(button());
  await waitFor(() => expect(requestOf()).toMatchObject({ account: 'work' }));
});

it('takes no branch at Enter before one was typed or reached with the keys', async () => {
  await draw();
  const find = await openBranches();
  expect(find).not.toHaveAttribute('aria-activedescendant');
  fireEvent.keyDown(find, { key: 'Enter' });
  expect(workDesk.read().boxes[NEW_TASK]!.goesOnWith).toBeNull();
  fireEvent.keyDown(find, { key: 'ArrowDown' });
  expect(find).toHaveAttribute('aria-activedescendant', screen.getAllByTestId('new-worktree-branch-row').find((row) => !row.matches('[aria-disabled=true], [disabled]'))!.id);
  fireEvent.keyDown(find, { key: 'Enter' });
  expect(workDesk.read().boxes[NEW_TASK]!.goesOnWith).not.toBeNull();
});

it('tells of the files that a new branch leaves behind in the project folder, and of none on a branch that is there', async () => {
  await draw({ uncommittedOf: (folder) => (folder === '/code/shop' ? 3 : 0) });
  expect(screen.getByTestId('new-worktree-note')).toHaveTextContent('3 uncommitted files are not in the new task.');
  act(() => workDesk.editBox(NEW_TASK, { goesOnWith: 'refs/heads/feat/list' }));
  expect(screen.queryByText(/uncommitted files are not/)).toBeNull();
});

it.each([['notSaved', words.fail.start, words.fail.notSaved], ['callFailed', words.fail.startAgain, '']] as const)('says that a start did not happen and that the text stands, with the cause of %s where Rust tells one', async (is, says, cause) => {
  start = vi.fn(async () => ({ is: 'refused' as const, why: { is } as never }));
  link.calls = { start };
  const { field } = await draw();
  write(field, 'fix login');
  await planned();
  fireEvent.click(button());
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(says);
  expect(alert.parentElement!.textContent).toBe(`${says}${cause}`);
});

it('says how a folder without Git or without a commit gets there, and looks again as the person comes back to the box', async () => {
  const preview = vi.fn(async () => ({ is: 'refused', why: { is: 'noRepository' } }) as never);
  link.calls = { start, preview };
  await draw({ repository: '/code/notes', onClose: undefined });
  expect(await screen.findByText(words.gitAskAgent)).toBeVisible();
  preview.mockImplementation(async () => ({ is: 'refused', why: { is: 'noCommit' } }) as never);
  const field = screen.getByTestId('work-box-text');
  act(() => { field.blur(); field.focus(); });
  expect(await screen.findByText(words.noCommitAskAgent)).toBeVisible();
  preview.mockImplementation(async () => plannedStart as never);
  act(() => { field.blur(); field.focus(); });
  expect(await screen.findByText(words.start.lead)).toBeVisible();
  expect(screen.queryByText(words.noCommitAskAgent)).toBeNull();
});

it('sees by itself that Git was started in the terminal below, with nobody at the box', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const preview = vi.fn(async () => ({ is: 'refused', why: { is: 'noRepository' } }) as never);
    link.calls = { start, preview };
    await draw({ repository: '/code/notes', onClose: undefined });
    expect(await screen.findByText(words.gitAskAgent)).toBeVisible();
    preview.mockImplementation(async () => ({ is: 'refused', why: { is: 'noCommit' } }) as never);
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(await screen.findByText(words.noCommitAskAgent)).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

it('says of a folder without Git that it has none, and not that a repository went away', async () => {
  link.calls = { start, preview: vi.fn(async () => ({ is: 'refused', why: { is: 'noRepository' } }) as never) };
  act(() => workDesk.editBox(NEW_TASK, { text: 'fix login', refusal: { is: 'noRepository' } }));
  await draw({ repository: '/code/notes', onClose: undefined });
  expect(await screen.findByText(en.workStatus.notRepository.replace('{folder}', 'notes'))).toBeVisible();
  expect(screen.queryByText(words.start.lead), 'no branch can be promised here').toBeNull();
  expect(screen.queryByText(en.workStatus.startWork.fail.noRepository)).toBeNull();
});

const CODEX = { id: 'codex-acp', cliPath: '/opt/homebrew/bin/codex', cliInApp: false };
const TWO_ACCOUNTS = { accounts: [{ id: 'terminal', name: null, canOpen: true, limits: [] }, { id: 'work', name: 'Work', canOpen: true, limits: [] }], opensOn: 'terminal' };
const openAgents = () => fireEvent.click(screen.getByTestId('new-worktree-agent'));
const pickCodex = () => {
  openAgents();
  expect(screen.getByTestId('new-worktree-hooks-note'), 'before it is picked').toHaveTextContent(words.start.hooksFirst);
  fireEvent.click(screen.getByTestId('new-worktree-other-agent'));
};

it('gives a task to Codex, with nothing of Claude Code beside it, and the next task too', async () => {
  found.agents = [CODEX];
  accounts.list = TWO_ACCOUNTS;
  const { field, onClose } = await draw();
  act(() => workDesk.editBox(NEW_TASK, { account: 'work', model: 'opus' }));
  write(field, 'fix login');
  pickCodex();
  expect(screen.getByTestId('new-worktree-agent')).toHaveTextContent('Codex');
  await planned();
  fireEvent.click(button());
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(requestOf().agent).toBe('codex');
  expect([requestOf().account, requestOf().model, requestOf().rules]).toEqual([undefined, undefined, undefined]);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(boxOf({}, NEW_TASK).agent, 'the next box').toBe('codex');
});

it('shows no choice of an agent that the terminal does not find', async () => {
  found.agents = [{ ...CODEX, cliPath: null }, { ...CODEX, cliInApp: true }];
  await draw();
  openAgents();
  expect(screen.queryByTestId('new-worktree-other-agent')).toBeNull();
});

it('gives the words to nobody else where the agent that was picked is not found', async () => {
  act(() => workDesk.editBox(NEW_TASK, { agent: 'codex' }));
  accounts.list = TWO_ACCOUNTS;
  link.calls = { start, preview: vi.fn(async () => ({ ...plannedStart, agentMissing: true })) };
  const { field } = await draw();
  write(field, 'fix login');
  await waitFor(() => expect(screen.getByTestId('new-worktree-note')).toHaveTextContent(withProgram(en.workStatus.startWork.agentMissing, 'Codex')));
  openAgents();
  expect(screen.getAllByTestId('new-worktree-account'), 'the others can be picked').toHaveLength(2);
  fireEvent.click(button());
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(requestOf().agent).toBe('codex');
});

it('stays on a Claude Code that was picked and is gone, beside a Codex that is here', async () => {
  localStorage.setItem('ontology-atlas:task-agent:v1', 'claude');
  found.agents = [CODEX];
  link.calls = { start, preview: vi.fn(async () => ({ ...plannedStart, agentMissing: true })) };
  const { field } = await draw();
  write(field, 'fix login');
  await waitFor(() => expect(screen.getByTestId('new-worktree-note')).toHaveTextContent(words.agentMissing));
});

it('goes to Codex by itself where it is the one agent here', async () => {
  found.agents = [CODEX];
  link.calls = { start, preview: vi.fn(async ({ agent }: { agent?: string }) => ({ ...plannedStart, agentMissing: agent !== 'codex' })) as never };
  const { field } = await draw();
  write(field, 'fix login');
  await waitFor(() => expect(screen.getByTestId('new-worktree-agent')).toHaveTextContent('Codex'));
  await waitFor(() => expect(screen.queryByTestId('new-worktree-note')?.textContent ?? '').not.toContain('not found'));
  openAgents();
  expect(screen.getByTestId('new-worktree-other-agent')).toHaveAttribute('aria-checked', 'true');
});
