/** Codex's row, where its program says who is signed in and the list of agents, found through the adapter, says another thing. */
import { act, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SignInSeen } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { scriptedAgentAccounts, signedInAtWork } from '@/shared/lib/agent-accounts/agent-accounts.fixture';
import { onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { renderInAppRouter } from '@/tests/helpers/app-router';

import en from '../../../../../messages/en.json';
import { chatAgentListOf } from '../../model/chat-agents';
import { AgentsBoard } from './AgentsBoard';

const at = vi.hoisted(() => ({ isInTerminal: false }));
vi.mock('@/shared/config/agent/codex-in-terminal', () => ({ get IS_CODEX_IN_TERMINAL() { return at.isInTerminal; } }));
const link = vi.hoisted(() => ({ now: null as unknown as ReturnType<typeof scriptedAgentAccounts> }));
vi.mock('@/shared/lib/agent-accounts/tauri-agent-accounts-link', () => ({
  agentAccountsLink: new Proxy({}, { get: (_, call: string) => link.now[call as keyof typeof link.now] }),
}));

const told = vi.fn();
afterEach(() => {
  at.isInTerminal = false;
  told.mockReset();
});

async function show(signIn: { is: 'signedOut' } | { is: 'signedIn'; address: null }, found: AcpRuntimeStatus['state']) {
  link.now = scriptedAgentAccounts({ whoIsSignedIn: async () => ({ ...signedInAtWork, signIn }) as SignInSeen });
  const codex = {
    id: 'codex-acp', label: 'Codex', description: '', website: 'https://example.com/codex', license: null, verified: true, icon: null, brandInk: null,
    launchKind: 'npx', state: found, cliPath: '/usr/local/bin/codex', adapterPath: null, adapterPackage: 'an-adapter', isolated: true, installable: true,
  } as unknown as AcpRuntimeStatus;
  const stop = onAcpRuntimesChanged(told);
  await renderInAppRouter(
    <IntlProvider locale="en" messages={en}>
      <AgentsBoard list={chatAgentListOf([codex], [], true)} finding={false} query="" folder={{ text: null, folderOpen: false }} above={null} onOpenChat={vi.fn()} onRuntimesChanged={vi.fn()} />
    </IntlProvider>,
  );
  await act(async () => { for (let turn = 0; turn < 30; turn += 1) await Promise.resolve(); });
  stop();
  return within(screen.getByTestId('agents-plate-codex-acp'));
}

describe('the chat of Codex under its account', () => {
  it('offers no chat to one that is signed out, and leads to the terminal', async () => {
    const plate = await show({ is: 'signedOut' }, 'ready');
    expect(plate.getByTestId('agents-chat-state')).toHaveTextContent('Sign in in a terminal and you can chat with Codex in the app too.');
    expect(plate.queryByTestId('app-settings-runtime-chat-codex-acp')).toBeNull();
    expect(plate.getByTestId('agents-account')).toHaveTextContent('codex login');
    expect(told, 'the panel looks again for who can answer').toHaveBeenCalledTimes(1);
  });

  it('has the list read again once the person signed in there', async () => {
    await show({ is: 'signedIn', address: null }, 'login-needed');
    expect(told).toHaveBeenCalledWith('codex-acp');
  });

  it.each([[false, true], [true, false]])('looks into the adapter only where the chat uses it; in a terminal: %s', async (isInTerminal, hasCheck) => {
    at.isInTerminal = isInTerminal;
    const plate = await show({ is: 'signedIn', address: null }, 'ready');
    expect(plate.queryByTestId('agents-chat-menu') !== null).toBe(hasCheck);
  });
});
