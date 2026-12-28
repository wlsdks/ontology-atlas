/** Claude's plate, whose chat runs the person's own Claude Code in a terminal: its chat goes by the account above it. */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccountRow, SignInSeen } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { scriptedAgentAccounts, signedInAtWork, twoAccounts } from '@/shared/lib/agent-accounts/agent-accounts.fixture';
import { onAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import type { AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';
import { renderInAppRouter } from '@/tests/helpers/app-router';

import en from '../../../../../messages/en.json';
import { chatAgentListOf } from '../../model/chat-agents';
import { AgentsBoard } from './AgentsBoard';

type Held = { program?: boolean; node?: boolean; signIn?: 'app' | 'none' | 'unknown' };
const native = vi.hoisted(() => ({ asked: [] as string[], held: {} as object, answers: new Map<string, () => unknown>() }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', async (original) => ({
  ...(await original<typeof import('@/shared/lib/desktop-shell/native-invoke')>()),
  nativeInvoke: () => async (command: string) => {
    native.asked.push(command);
    return command === 'acp_setup_plan' ? native.held : native.answers.get(command)?.() ?? null;
  },
}));
const link = vi.hoisted(() => ({ now: null as unknown as ReturnType<typeof scriptedAgentAccounts> }));
vi.mock('@/shared/lib/agent-accounts/tauri-agent-accounts-link', () => ({
  agentAccountsLink: new Proxy({}, { get: (_, call: string) => link.now[call as keyof typeof link.now] }),
}));

/** What Atlas itself holds; with nothing of it, the program here is the person's own. */
const atlasHolds = ({ program = false, node = false, signIn = 'none' }: Held) => {
  native.held = { facts: { program: true, atlasInstalled: program || node || signIn === 'app', removes: { program, node, signIn } } };
};

const settle = () => act(async () => { for (let turn = 0; turn < 30; turn += 1) await Promise.resolve(); });
const says = (signIn: object) => ({ ...signedInAtWork, signIn }) as SignInSeen;
const onOpenChat = vi.fn();

/** `found` is what the list of agents said before; `seen` is what the program says now. */
async function show(seen: (account?: string) => SignInSeen, found: AgentRuntimeStatus['state'], cliPath: string | null = '/usr/local/bin/claude', accounts: AccountRow[] = [twoAccounts.accounts[0]!]) {
  link.now = scriptedAgentAccounts({ list: async () => ({ is: 'done', value: { accounts, chosen: null } }), whoIsSignedIn: async (_tool, account) => seen(account) });
  const claude = {
    id: 'claude-acp', label: 'Claude Code', description: '', website: 'https://example.com/adapter', license: null, verified: true, icon: null, brandInk: null,
    state: found, cliPath, installable: true,
  } as unknown as AgentRuntimeStatus;
  await renderInAppRouter(
    <IntlProvider locale="en" messages={en}>
      <AgentsBoard list={chatAgentListOf([claude], [], true)} finding={false} query="" folder={{ text: null, folderOpen: false }} above={null} onOpenChat={onOpenChat} onRuntimesChanged={vi.fn()} />
    </IntlProvider>,
  );
  await settle();
}
const plate = () => screen.getByTestId('agents-plate-claude-acp');
const chat = () => within(plate()).getByTestId('agents-chat-state');
const opens = () => within(plate()).queryByTestId('app-settings-runtime-chat-claude-acp');
const noSetUp = () => {
  expect(within(plate()).queryByTestId('agent-setup-action')).toBeNull();
  expect(within(plate()).queryByTestId('agents-chat-sign-in')).toBeNull();
  expect(native.asked.filter((command) => command.startsWith('acp_setup') && command !== 'acp_setup_plan')).toEqual([]);
};

beforeEach(() => { native.asked.length = 0; native.answers.clear(); atlasHolds({}); onOpenChat.mockReset(); });

describe('the chat of Claude in a terminal', () => {
  it('opens for the account signed in above it, whatever the list of agents said', async () => {
    const told = vi.fn();
    const stop = onAgentRuntimesChanged(told);
    await show(() => says({ is: 'signedIn', address: 'sam@home.example' }), 'login-needed');
    fireEvent.click(opens()!);
    expect(onOpenChat).toHaveBeenCalledWith('claude-acp');
    expect(chat()).toHaveTextContent('It uses the Claude sign-in above.');
    expect(told, 'the panel looks again for who can answer').toHaveBeenCalledTimes(1);
    noSetUp();
    stop();
  });

  it('sends a signed-out person to the terminal, and opens once they are signed in there', async () => {
    let isIn = false;
    await show(() => says(isIn ? { is: 'signedIn', address: 'sam@home.example' } : { is: 'signedOut' }), 'login-needed');
    expect(document.querySelector('[data-account="computer"]')).toHaveTextContent('Open claude in a terminal and sign in');
    expect(chat()).toHaveTextContent('Sign in in a terminal and you can chat with Claude in the app too.');
    expect(opens()).toBeNull();
    noSetUp();
    isIn = true;
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await settle();
    expect(opens()).not.toBeNull();
  });

  it('says that Claude Code is not here and how to install it, and offers no download', async () => {
    await show(() => ({ is: 'noProgram', before: null, sameAs: null }), 'cli-missing', null);
    expect(plate()).toHaveTextContent("Install as Claude's guide says, then press Find agents again.");
    expect(within(plate()).getByTestId('agents-install-claude')).toHaveAttribute('href', 'https://code.claude.com/docs/en/setup');
    expect(opens()).toBeNull();
    noSetUp();
  });

  it('lets a chat be tried where nobody could tell who is signed in', async () => {
    await show(() => says({ is: 'unclear' }), 'login-unknown');
    expect(opens()).not.toBeNull();
    expect(chat()).toHaveTextContent("Couldn't confirm the sign-in.");
    expect(chat(), 'there is no connection of its own to check').not.toHaveTextContent('Check connection');
    noSetUp();
  });
});

describe('with several accounts', () => {
  const [home, work] = twoAccounts.accounts as [AccountRow, AccountRow];
  const showWith = (signInAtWork: object) => show((account) => says(account === work.id ? signInAtWork : { is: 'signedOut' }), 'ready', '/usr/local/bin/claude', [
    { ...home, opensNewTasks: false }, { ...work, opensNewTasks: true },
  ]);

  it('goes by the one that is chosen, and says that a new chat opens with it', async () => {
    await showWith({ is: 'signedIn', address: 'sam@work.example' });
    expect(chat()).toHaveTextContent('A new chat opens with the account chosen above.');
    expect(screen.getByTestId('agents-column-heads')).toHaveTextContent('New tasks and chats use');
    expect(opens()).not.toBeNull();
  });

  it('calls one that was added ready with its own sign-in alone', async () => {
    await showWith({ is: 'key', name: 'ANTHROPIC_API_KEY' });
    expect(chat()).toHaveTextContent("Couldn't confirm the sign-in.");
  });
});

describe('what an earlier Atlas installed or signed in', () => {
  const signedIn = () => says({ is: 'signedIn', address: 'sam@home.example' });
  const menu = () => within(plate()).queryByTestId('agents-chat-menu');
  const choose = async (item: string) => {
    fireEvent.click(menu()!);
    fireEvent.click(screen.getByTestId(item));
    fireEvent.click(screen.getByTestId(`${item}-confirmed`));
    await settle();
  };
  const removals = () => native.asked.filter((command) => command === 'acp_setup_remove' || command === 'acp_reset_connection');

  it("offers nothing to remove of the person's own program", async () => {
    await show(signedIn, 'ready');
    expect(native.asked).toContain('acp_setup_plan');
    expect(menu()).toBeNull();
  });

  it('removes what Atlas installed once the person agrees, and then has nothing to offer', async () => {
    atlasHolds({ program: true, node: true });
    await show(signedIn, 'ready');
    fireEvent.click(menu()!);
    expect(screen.queryByTestId('agent-setup-remove-sign-in')).toBeNull();
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    expect(screen.getByTestId('agent-setup-remove-confirm')).toHaveTextContent("Deletes Atlas's own Claude Code and Node.js.");
    fireEvent.click(screen.getByTestId('agent-setup-remove-cancel'));
    await settle();
    expect(removals()).toEqual([]);
    native.answers.set('acp_setup_remove', () => { atlasHolds({}); return { nodeKept: null, chatsEnded: true }; });
    await choose('agent-setup-remove');
    expect(removals()).toEqual(['acp_setup_remove']);
    expect(screen.getByTestId('agent-setup-removed')).toHaveTextContent('Removed. Your past chats were kept.The Claude Code you installed yourself stays.');
    expect(menu()).toBeNull();
  });

  it('names the folder of the chat that still works, and can be pressed again', async () => {
    atlasHolds({ program: true });
    native.answers.set('acp_setup_remove', () => { throw { code: 'busy', folder: '~/work/shop', chatsEnded: false }; });
    await show(signedIn, 'ready');
    await choose('agent-setup-remove');
    expect(screen.getByRole('alert')).toHaveTextContent('Nothing was deleted. Claude is still working in ~/work/shop');
    expect(menu()).toBeEnabled();
  });

  it('removes a sign-in Atlas keeps, alone, also where the program is gone', async () => {
    atlasHolds({ signIn: 'app' });
    native.answers.set('acp_reset_connection', () => { atlasHolds({}); return { nodeKept: null, chatsEnded: true }; });
    await show(() => ({ is: 'noProgram', before: null, sameAs: null }), 'cli-missing', null);
    fireEvent.click(menu()!);
    expect(screen.queryByTestId('agent-setup-remove')).toBeNull();
    fireEvent.click(menu()!);
    await choose('agent-setup-remove-sign-in');
    expect(removals()).toEqual(['acp_reset_connection']);
    expect(screen.getByTestId('agent-setup-removed')).toHaveTextContent("Atlas's own sign-in was deleted.");
    expect(menu()).toBeNull();
  });
});
