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

it('offers no choice for one account, and no heads over columns that hold no figure', async () => {
  await show({ list: listOf(home) });
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.queryByText(words.column.fiveHour)).not.toBeInTheDocument();
  expect(screen.queryByText(words.column.weekly)).not.toBeInTheDocument();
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
  expect(row('computer')).toBeNull();
  isIn = true;
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  await settle();
  expect(row('computer')).toHaveTextContent('sam@home.example');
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
  expect(within(plate).getByText(words.checking)).toHaveAttribute('role', 'status');
  await waitFor(() => expect(plate).toHaveTextContent(words.signedOut));
});

it('gives the command that signs in to another account, when none is found', async () => {
  await show();
  await press(screen.getByTestId('agents-add-account'));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent(words.add.none);
  expect(within(dialog).getByTestId('agents-chat-command')).toHaveAccessibleName('Copy command: CLAUDE_CONFIG_DIR=~/.claude-work-2 claude');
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

it('adds an account already signed in, and closes once none is left', async () => {
  const found = { id: 'found', folder: '/Users/sam/.claude-side' };
  let isAdded = false;
  let lists = 0;
  await show({
    list: async () => { lists += 1; return listOf(home)(); },
    find: async () => ({ is: 'done', value: isAdded ? [] : [found] }) as never,
    add: async (id: string) => { isAdded = true; return { is: 'done', value: id }; },
    whoIsSignedIn: who({ computer: atHome, found: says({ is: 'signedIn', address: 'sam@side.example' }) }),
  });
  await press(screen.getByTestId('agents-add-account'));
  expect(screen.getByTestId('agents-found-account')).toHaveTextContent('sam@side.example');
  const before = lists;
  await press(screen.getByTestId('agents-add-found'));
  expect(lists).toBeGreaterThan(before);
  // The dialog leaves with its last picture still in it.
  await waitFor(() => expect(screen.queryByTestId('agents-found-account')).not.toBeInTheDocument());
});

it('goes on to the next account to add, or the one before it, with the keyboard', async () => {
  const folders = ['one', 'two', 'three'].map((id) => ({ id, folder: `/Users/sam/.claude-${id}` }));
  await show({
    list: listOf(home),
    find: async () => ({ is: 'done', value: folders }) as never,
    add: async (id: string) => ({ is: 'done', value: id }),
    whoIsSignedIn: async (_tool: string, id?: string) => (folders.some((folder) => folder.id === id) ? says({ is: 'signedIn', address: `${id}@x.example` }) : atHome),
  });
  await press(screen.getByTestId('agents-add-account'));
  const add = async (address: string) => {
    const button = screen.getByRole('button', { name: words.add.useName.replace('{address}', address) });
    button.focus();
    await press(button);
    return document.activeElement?.getAttribute('aria-label');
  };
  expect(await add('two@x.example')).toContain('three@x.example');
  expect(await add('three@x.example')).toContain('one@x.example');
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
  expect(within(account()).getByText(words.checking)).toHaveAttribute('role', 'status');
  await waitFor(() => expect(account()).toHaveTextContent(en.agents.accounts.signedOut));
  seen.now = { is: 'signedIn', address: null };
  await press(within(account()).getByTestId('agents-account-menu'));
  await press(await screen.findByTestId('agents-account-check'));
  await waitFor(() => expect(account(), 'a new sign-in is not the refused one').toHaveTextContent(en.agents.chat.signedIn));
});
