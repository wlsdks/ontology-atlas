/** Claude's plate once the chat runs the person's own Claude Code in a terminal: its chat goes by the account above it. */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SignInSeen } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { scriptedAgentAccounts, signedInAtWork, twoAccounts } from '@/shared/lib/agent-accounts/agent-accounts.fixture';
import { onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { renderInAppRouter } from '@/tests/helpers/app-router';

import en from '../../../../../messages/en.json';
import { chatAgentListOf } from '../../model/chat-agents';
import { AgentsBoard } from './AgentsBoard';

vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ IS_CLAUDE_IN_TERMINAL: true }));
const native = vi.hoisted(() => ({ asked: [] as string[] }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', async (original) => ({
  ...(await original<typeof import('@/shared/lib/desktop-shell/native-invoke')>()),
  nativeInvoke: () => async (command: string) => { native.asked.push(command); return null; },
}));
const link = vi.hoisted(() => ({ now: null as unknown as ReturnType<typeof scriptedAgentAccounts> }));
vi.mock('@/shared/lib/agent-accounts/tauri-agent-accounts-link', () => ({
  agentAccountsLink: new Proxy({}, { get: (_, call: string) => link.now[call as keyof typeof link.now] }),
}));

const settle = () => act(async () => { for (let turn = 0; turn < 30; turn += 1) await Promise.resolve(); });
const says = (signIn: object) => ({ ...signedInAtWork, signIn }) as SignInSeen;
const onOpenChat = vi.fn();

/** `found` is what the list of agents said before; `seen` is what the program says now. */
async function show(seen: () => SignInSeen, found: AcpRuntimeStatus['state'], cliPath: string | null = '/usr/local/bin/claude') {
  link.now = scriptedAgentAccounts({ list: async () => ({ is: 'done', value: { accounts: [twoAccounts.accounts[0]!], chosen: null } }), whoIsSignedIn: async () => seen() });
  const claude = {
    id: 'claude-acp', label: 'Claude Code', description: '', website: 'https://example.com/adapter', license: null, verified: true, icon: null, brandInk: null,
    launchKind: 'npx', state: found, cliPath, adapterPath: null, adapterPackage: 'an-adapter', isolated: true, installable: true,
  } as unknown as AcpRuntimeStatus;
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
  expect(native.asked.filter((command) => command.startsWith('acp_setup'))).toEqual([]);
};

beforeEach(() => { native.asked.length = 0; onOpenChat.mockReset(); });

describe('the chat of Claude in a terminal', () => {
  it('opens for the account signed in above it, whatever the list of agents said', async () => {
    const told = vi.fn();
    const stop = onAcpRuntimesChanged(told);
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
