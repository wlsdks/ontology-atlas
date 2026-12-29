import { act, fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { AccountList, AccountRow, AccountTold, SignInSeen } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { scriptedAgentAccounts, signedInAtWork, twoAccounts, workAccount } from '@/shared/lib/agent-accounts/agent-accounts.fixture';
import { noteSignIn } from '@/shared/lib/agent-chat/refused-sign-ins';
import type { AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';
import { renderInAppRouter } from '@/tests/helpers/app-router';
import { waitFor } from '@/tests/helpers/wait-for';

import en from '../../../../../messages/en.json';
import { chatAgentListOf } from '../../model/chat-agents';
import { AgentsBoard } from './AgentsBoard';

const link = vi.hoisted(() => ({ now: null as unknown as ReturnType<typeof scriptedAgentAccounts> }));
vi.mock('@/shared/lib/agent-accounts/tauri-agent-accounts-link', () => ({
  agentAccountsLink: new Proxy({}, { get: (_, call: string) => link.now[call as keyof typeof link.now] }),
}));

const words = en.agents.accounts;
const [home, work] = twoAccounts.accounts as [AccountRow, AccountRow];
const later = Date.now() + 3_600_000;
const used = (five: number, week: number): AccountRow['usage'] =>
  ({ is: 'figures', fiveHour: { percent: five, resetsAt: later }, weekly: { percent: week, resetsAt: later }, readAt: Date.now() });
const listOf = (...accounts: AccountRow[]) => async (): Promise<AccountTold<AccountList>> => ({ is: 'done', value: { accounts, chosen: null } });
const says = (signIn: unknown, more: object = {}) => ({ ...signedInAtWork, signIn, ...more }) as SignInSeen;
const who = (at: Record<string, SignInSeen>) => async (_tool: string, id?: string) => at[id ?? 'computer'] ?? signedInAtWork;
const atHome = says({ is: 'signedIn', address: 'sam@home.example' });

const settle = () => act(async () => { for (let turn = 0; turn < 30; turn += 1) await Promise.resolve(); });
const press = async (element: HTMLElement) => {
  fireEvent.click(element);
  await settle();
};

async function show(calls: Parameters<typeof scriptedAgentAccounts>[0] = {}, codex: AgentRuntimeStatus['state'] | null = null) {
  link.now = scriptedAgentAccounts({ list: listOf(home, { ...work, usage: used(43, 12) }), whoIsSignedIn: who({ computer: atHome }), ...calls });
  const claude = {
    id: 'claude-acp', label: 'Claude Agent', description: '', website: null, license: null, verified: true, icon: null, brandInk: null,
    state: 'ready', cliPath: '/usr/local/bin/claude', installable: false,
  } as unknown as AgentRuntimeStatus;
  const agents = codex === null ? [claude] : [claude, { ...claude, id: 'codex-acp', label: 'Codex', state: codex, cliPath: '/usr/local/bin/codex' }];
  await renderInAppRouter(
    <IntlProvider locale="en" messages={en}>
      <AgentsBoard list={chatAgentListOf(agents, [], true)} finding={false} query="" folder={{ text: null, folderOpen: false }} above={null} onOpenChat={vi.fn()} onRuntimesChanged={vi.fn()} />
    </IntlProvider>,
  );
  await settle();
}
const row = (id: string) => document.querySelector<HTMLElement>(`[data-account="${id}"]`)!;
const fromMenu = async (id: string, item: string) => {
  await press(within(row(id)).getByTestId('agents-account-menu'));
  await press(await screen.findByTestId(item));
};

beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { vi.useRealTimers(); });

it('gives each account a row with its address and what is used, and a radio only between two or more', async () => {
  await show();
  expect(row(workAccount)).toHaveTextContent('Work');
  expect(row(workAccount)).toHaveTextContent('sam@work.example');
  expect(within(row(workAccount)).getAllByTestId('agents-account-limit').map((limit) => limit.textContent)).toEqual([expect.stringContaining('43'), expect.stringContaining('12')]);
  expect(row('computer')).toHaveTextContent(words.usage.afterAnswer);
  expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('aria-checked'))).toEqual(['true', 'false']);

  await press(within(row(workAccount)).getByRole('radio'));
  expect(link.now.openNewTasksOn).toHaveBeenCalledWith(workAccount);
});

it('offers no choice for one account, and says how its figures come', async () => {
  await show({ list: listOf(home) });
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(row('computer')).toHaveTextContent(words.usage.afterFirstTask);
  expect(screen.queryByTestId('agents-time-line')).not.toBeInTheDocument();
});

it('chooses with the arrow keys, and gives the choice the words over it for a name', async () => {
  await show();
  const [first, second] = within(screen.getByRole('radiogroup', { name: words.chosenStarts })).getAllByRole('radio');
  first!.focus();
  fireEvent.keyDown(first!, { key: 'ArrowDown' });
  await settle();
  expect(document.activeElement).toBe(second);
  expect(link.now.openNewTasksOn).toHaveBeenCalledWith(workAccount);
});

it('explains the time line only while a bar has one', async () => {
  await show();
  expect(within(row(workAccount)).getAllByTestId('agents-account-time')).toHaveLength(2);
  expect(screen.getByTestId('agents-time-line')).toHaveTextContent(words.timeLine);
});

it('draws no time line beside figures of more than an hour ago', async () => {
  const usage = { ...used(43, 12), readAt: Date.now() - 2 * 3_600_000 } as AccountRow['usage'];
  await show({ list: listOf(home, { ...work, usage }) });
  expect(within(row(workAccount)).getAllByTestId('agents-account-limit')).toHaveLength(2);
  expect(screen.queryByTestId('agents-account-time')).not.toBeInTheDocument();
  expect(screen.queryByTestId('agents-time-line')).not.toBeInTheDocument();
});

it.each([
  ['somebody is signed in', atHome, true],
  ['nobody is', says({ is: 'signedOut' }), false],
  ['another account is', says({ is: 'signedIn', address: 'kim@else.example' }, { before: 'sam@home.example' }), false],
  ['a key is used', says({ is: 'key', name: 'ANTHROPIC_API_KEY' }), false],
])('checks an account off as signed in only where the program said so: %s', async (_who, seen, isChecked) => {
  await show({ list: listOf(home), whoIsSignedIn: who({ computer: seen }) });
  expect(within(row('computer')).queryAllByTestId('agents-account-signed-in')).toHaveLength(isChecked ? 1 : 0);
});

it.each([
  ['another account', says({ is: 'signedIn', address: 'kim@else.example' }, { before: 'sam@work.example' }), words.signInChanged],
  ['nobody', says({ is: 'signedOut' }), '/login'],
  ['a key', says({ is: 'key', name: 'ANTHROPIC_API_KEY' }), 'ANTHROPIC_API_KEY'],
])('shows no figure of an account where %s is signed in now', async (_who, seen, said) => {
  await show({ whoIsSignedIn: who({ computer: atHome, [workAccount]: seen }) });
  expect(row(workAccount)).toHaveTextContent(said);
  expect(screen.queryByTestId('agents-account-limit')).not.toBeInTheDocument();
});

it('takes the new account of a folder only at the press', async () => {
  const taken: string[] = [];
  await show({
    accept: async (id) => { taken.push(id); return { is: 'done', value: null }; },
    whoIsSignedIn: who({ computer: atHome, [workAccount]: says({ is: 'signedIn', address: 'kim@else.example' }, { before: 'sam@work.example' }) }),
  });
  expect(taken).toEqual([]);
  await press(within(row(workAccount)).getByTestId('agents-account-accept'));
  expect(taken).toEqual([workAccount]);
});

it('sends a signed-out terminal to `claude`, and asks again by itself when the person comes back', async () => {
  let isIn = false;
  await show({ list: listOf(home), whoIsSignedIn: async () => (isIn ? atHome : says({ is: 'signedOut' })) });
  expect(screen.getByTestId('agents-chat-command')).toHaveAccessibleName('Copy command: claude');
  expect(row('computer')).toHaveTextContent(words.signedOut);
  isIn = true;
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  await settle();
  expect(row('computer')).toHaveTextContent('sam@home.example');
  expect(row('computer')).not.toHaveTextContent(words.signedOut);
});

it('gives a signed-out terminal beside another account the command in its row, and says it once', async () => {
  await show({ whoIsSignedIn: who({ computer: says({ is: 'signedOut' }) }) });
  expect(within(row('computer')).getByTestId('agents-chat-command')).toHaveAccessibleName('Copy command: claude');
  expect(screen.getAllByTestId('agents-chat-command')).toHaveLength(1);
  expect(row('computer')).toHaveTextContent(words.signedOut);
  expect(screen.getByTestId('agents-plate-claude-acp')).not.toHaveTextContent(en.agents.chat.guideFirst.replace('{agent}', 'Claude'));
});

it.each([
  ['several accounts', {}],
  ['one account', { list: listOf(home) }],
])('says that it checks after the press, with %s, beside the address and the figures', async (_shape, calls) => {
  await show(calls);
  const status = () => within(row('computer')).getAllByRole('status').map((one) => one.textContent);
  expect(status()).not.toContain(words.checking);
  await fromMenu('computer', 'agents-account-check');
  expect(status()).toContain(words.checking);
  expect(row('computer')).toHaveTextContent('sam@home.example');
  expect(document.activeElement).toBe(within(row('computer')).getByTestId('agents-account-menu'));
  await waitFor(() => expect(status()).not.toContain(words.checking));
});

it('says that it checks in the prompt of a signed-out terminal too', async () => {
  await show({ list: listOf(home), whoIsSignedIn: async () => says({ is: 'signedOut' }) });
  const plate = screen.getByTestId('agents-plate-claude-acp');
  await press(within(plate).getByTestId('agents-account-menu'));
  await press(await screen.findByTestId('agents-account-check'));
  expect(within(plate).getAllByRole('status').map((one) => one.textContent)).toContain(words.checking);
  await waitFor(() => expect(plate).toHaveTextContent(words.signedOut));
});

it('gives the command that signs in to another account, when none is found', async () => {
  await show();
  await press(screen.getByTestId('agents-add-account'));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent(words.add.none);
  expect(within(dialog).getByTestId('agents-chat-command')).toHaveAccessibleName('Copy command: CLAUDE_CONFIG_DIR=~/.claude-work-2 claude');
});

it("says of a found account whose it is by what the search said, whatever its folder is called", async () => {
  const folders = [{ id: 'mine', folder: '/Users/sam/work-claude', isAnotherApps: false }, { id: 'theirs', folder: '/Users/sam/Library/some-app/one/home', isAnotherApps: true }];
  await show({
    find: async () => ({ is: 'done', value: folders }),
    whoIsSignedIn: async (_tool: string, id?: string) => (folders.some((one) => one.id === id) ? says({ is: 'signedIn', address: `${id}@x.example` }) : atHome),
  });
  await press(screen.getByTestId('agents-add-account'));
  const [mine, theirs] = await screen.findAllByTestId('agents-found-account');
  expect(mine).toHaveTextContent('~/work-claude');
  expect(mine).not.toHaveTextContent(words.add.elsewhereWhat);
  expect(theirs).toHaveTextContent(words.add.elsewhereWhat);
  expect(theirs).not.toHaveTextContent('some-app');
  expect(within(theirs!).getByTitle('~/Library/some-app/one/home')).toBeInTheDocument();
});

it('says one key once for all, and offers no choice between them', async () => {
  const key = says({ is: 'key', name: 'ANTHROPIC_API_KEY' });
  await show({ whoIsSignedIn: who({ computer: key, [workAccount]: key }) });
  expect(screen.getAllByText('ANTHROPIC_API_KEY')).toHaveLength(1);
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
});

it('renames in the row, and leaves the name at Escape', async () => {
  await show();
  await fromMenu(workAccount, 'agents-account-rename');
  const field = screen.getByTestId('agents-account-name');
  fireEvent.change(field, { target: { value: 'Office' } });
  fireEvent.keyDown(field, { key: 'Escape' });
  await settle();
  expect(link.now.rename).not.toHaveBeenCalled();
  expect(document.activeElement, 'the keyboard stays on the row').toBe(within(row(workAccount)).getByTestId('agents-account-menu'));
  await fromMenu(workAccount, 'agents-account-rename');
  fireEvent.change(screen.getByTestId('agents-account-name'), { target: { value: 'Office' } });
  fireEvent.keyDown(screen.getByTestId('agents-account-name'), { key: 'Enter' });
  await settle();
  expect(link.now.rename).toHaveBeenCalledWith(workAccount, 'Office');
  expect(document.activeElement).toBe(within(row(workAccount)).getByTestId('agents-account-menu'));
});

it('keeps the place of an account taken off, with the press that puts it back', async () => {
  let isOff = false;
  await show({
    list: async () => (isOff ? listOf(home)() : listOf(home, work)()),
    takeOff: async () => { isOff = true; return { is: 'done', value: null }; },
    putBack: async () => { isOff = false; return { is: 'done', value: null }; },
  });
  await fromMenu(workAccount, 'agents-account-take-off');
  expect(row(workAccount)).toHaveTextContent(words.takenOff);
  expect(document.activeElement).toBe(within(row(workAccount)).getByTestId('agents-account-put-back'));
  await press(within(row(workAccount)).getByTestId('agents-account-put-back'));
  expect(row(workAccount)).toHaveTextContent('sam@work.example');
  expect(document.activeElement).toBe(within(row(workAccount)).getByTestId('agents-account-menu'));
});

it('says in the row why an account in use stays', async () => {
  await show({ takeOff: async () => ({ is: 'refused', why: { is: 'inUse', count: 2 } }) });
  await fromMenu(workAccount, 'agents-account-take-off');
  expect(within(row(workAccount)).getByRole('alert')).toHaveTextContent('2 tasks are running');
  expect(row(workAccount)).toHaveTextContent('sam@work.example');
  await fromMenu(workAccount, 'agents-account-check');
  expect(within(row(workAccount)).queryByRole('alert'), 'the next press takes the answer to the last one').not.toBeInTheDocument();
});

it('offers to add only where a new list may be made', async () => {
  await show({ list: async () => ({ is: 'refused', why: { is: 'listLost', why: 'damaged' } }) });
  expect(screen.getByTestId('agents-accounts-lost')).toHaveTextContent(words.addAgain);
  expect(screen.getByTestId('agents-add-account')).toBeInTheDocument();
});

it('offers nothing over a list a newer Atlas wrote', async () => {
  await show({ list: async () => ({ is: 'refused', why: { is: 'listLost', why: 'writtenByNewerAtlas' } }) });
  expect(screen.getByTestId('agents-accounts-lost')).toHaveTextContent(words.refused.listNewer);
  expect(screen.queryByTestId('agents-add-account')).not.toBeInTheDocument();
});

it.each([
  ['Enter over a typed name', 'Side work', 'Enter', ['found', 'Side work']],
  ['Escape', 'Side work', 'Escape', null],
  ['Enter over the default', null, 'Enter', null],
])('adds an account and has its name typed at once: %s', async (_how, typed, key, renamed) => {
  const folders = ['found', 'other'].map((id) => ({ id, folder: `/Users/sam/.claude-${id}`, isAnotherApps: false }));
  const added = { ...work, id: 'found', name: 'found@x.example', address: 'found@x.example', usedIn: [] };
  let isAdded = false;
  await show({
    list: async () => (isAdded ? listOf(home, added) : listOf(home))(),
    find: async () => ({ is: 'done', value: folders }) as never,
    add: async (id: string) => { isAdded = true; return { is: 'done', value: id }; },
    whoIsSignedIn: async (_tool: string, id?: string) => (folders.some((folder) => folder.id === id) ? says({ is: 'signedIn', address: `${id}@x.example` }) : atHome),
  });
  await press(screen.getByTestId('agents-add-account'));
  await press(screen.getByRole('button', { name: words.add.useName.replace('{address}', 'found@x.example') }));
  await waitFor(() => expect(screen.queryByRole('dialog'), 'the name is typed on the list, also while another could be added').not.toBeInTheDocument());

  const field = within(row('found')).getByTestId<HTMLInputElement>('agents-account-name');
  expect(document.activeElement).toBe(field);
  expect(field.value.slice(field.selectionStart!, field.selectionEnd!)).toBe('found@x.example');
  if (typed !== null) fireEvent.change(field, { target: { value: typed } });
  fireEvent.keyDown(field, { key });
  await settle();
  expect(vi.mocked(link.now.rename).mock.calls).toEqual(renamed === null ? [] : [renamed]);
  expect(row('found')).toHaveTextContent('found@x.example');
  expect(document.activeElement).toBe(within(row('found')).getByTestId('agents-account-menu'));
});

const named = (name: string | null) => ({ ...home, name });
const typeName = async (name: string, key = 'Enter') => {
  await fromMenu('computer', 'agents-account-rename');
  fireEvent.change(screen.getByTestId('agents-account-name'), { target: { value: name } });
  fireEvent.keyDown(screen.getByTestId('agents-account-name'), { key });
  await settle();
};

it.each([
  ['beside another account', [work]],
  ['as the only one', []],
])("names the terminal's own account %s, still told apart, and takes the name back", async (_shape, others) => {
  let name: string | null = null;
  await show({
    list: async () => listOf(named(name), ...others)(),
    rename: async (_id, next) => { name = next === '' ? null : next; return { is: 'done', value: null }; },
  });
  const mark = () => within(row('computer')).queryByTestId('agents-account-terminal');
  expect(mark(), 'its plain name says it').not.toBeInTheDocument();

  await typeName('Home', 'Escape');
  expect(row('computer')).not.toHaveTextContent('Home');
  await typeName('Home');
  expect(row('computer')).toHaveTextContent('Home');
  expect(row('computer')).toHaveTextContent('sam@home.example');
  expect(mark()).toHaveTextContent(words.terminal);
  expect(document.activeElement).toBe(within(row('computer')).getByTestId('agents-account-menu'));

  await typeName('  ');
  expect(name).toBeNull();
  expect(row('computer')).not.toHaveTextContent('Home');
  expect(mark()).not.toBeInTheDocument();
});

it("takes the terminal's plain name for no name of its own", async () => {
  await show({ list: listOf(named('Home'), work) });
  await typeName(words.computer);
  expect(link.now.rename).toHaveBeenCalledWith('computer', '');
});

it('says a long name whole where the row has no room for it, and in the choice between accounts', async () => {
  const long = 'The account of the whole company for everything that has to do with the shop';
  await show({ list: listOf(named(long), work) });
  expect(within(row('computer')).getByTitle(long)).toHaveClass('truncate');
  expect(within(row('computer')).getByRole('radio')).toHaveAccessibleName(expect.stringMatching(new RegExp(`^${long}.*${words.terminal}$`)));
});

it('says how to sign in to Codex first, whatever the list of agents lacks', async () => {
  await show({ whoIsSignedIn: async (tool: string) => (tool === 'codex' ? says({ is: 'signedOut' }) : atHome) }, 'node-missing');
  const codex = screen.getByTestId('agents-plate-codex-acp');
  expect(codex).toHaveTextContent('codex login');
  expect(within(codex).getByTestId('agents-chat-command')).toBeInTheDocument();
  expect(within(codex).getByTestId('agents-chat-state')).toHaveTextContent('Sign in from a terminal; Atlas checks when you come back');
});

it('says to sign in to Codex again once a chat was refused, though Codex calls itself signed in, until a chat is answered', async () => {
  const seen = { now: { is: 'signedIn', address: null } as Parameters<typeof says>[0] };
  await show({ whoIsSignedIn: async (tool: string) => (tool === 'codex' ? says(seen.now) : atHome) }, 'ready');
  const account = () => screen.getByTestId('agents-plate-codex-acp');
  expect(account()).toHaveTextContent(en.agents.chat.signedIn);

  act(() => noteSignIn('codex-acp', 'refused'));
  expect(account()).toHaveTextContent(en.agents.accounts.signInAgain);
  expect(account()).toHaveTextContent('codex login');
  expect(within(account()).getByTestId('agents-chat-command')).toBeInTheDocument();
  act(() => noteSignIn('codex-acp', 'holds'));
  expect(account()).toHaveTextContent(en.agents.chat.signedIn);

  act(() => noteSignIn('codex-acp', 'refused'));
  seen.now = { is: 'signedOut' };
  await press(within(account()).getByTestId('agents-account-menu'));
  await press(await screen.findByTestId('agents-account-check'));
  expect(within(account()).getAllByRole('status').map((one) => one.textContent)).toContain(words.checking);
  await waitFor(() => expect(account()).toHaveTextContent(en.agents.accounts.signedOut));
  await waitFor(() => expect(within(account()).queryByTestId('agents-account-checking')).not.toBeInTheDocument());
  seen.now = { is: 'signedIn', address: null };
  await press(within(account()).getByTestId('agents-account-menu'));
  await press(await screen.findByTestId('agents-account-check'));
  await waitFor(() => expect(account(), 'a new sign-in is not the refused one').toHaveTextContent(en.agents.chat.signedIn));
});
