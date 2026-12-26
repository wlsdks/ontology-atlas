import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SignIn, SignInAnswer } from '@/shared/lib/agent-accounts/agent-accounts-link';

import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';

import { agentsOfTheTerminal, stateInTerminal } from './agents-of-the-terminal';

const says = (signIn: SignIn): SignInAnswer => ({ is: 'program', path: '/home/sam/.local/bin/claude', version: '2.1.358', signIn });

describe('whether a talk with the person\'s own program can open', () => {
  it.each<[string, SignInAnswer, string]>([
    ['is signed in', says({ is: 'signedIn', address: 'sam@example.com' }), 'ready'],
    ['uses a key', says({ is: 'key', name: null }), 'ready'],
    ['is signed out', says({ is: 'signedOut' }), 'login-needed'],
    ['is too old to be asked', says({ is: 'notAsked' }), 'login-unknown'],
    ['answers what Atlas cannot read', says({ is: 'unclear' }), 'login-unknown'],
    ['is not found by the shell', { is: 'noProgram' }, 'cli-missing'],
    ['waits for a shell that never came', { is: 'noShell' }, 'login-unknown'],
  ])('one that %s', (_, answer, state) => {
    expect(stateInTerminal(answer)).toBe(state);
  });
});

describe('the agents a talk can open with, their adapters still in use', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const found = [
    { id: 'claude-acp', state: 'ready' as const, cliPath: '/usr/local/bin/claude' },
    { id: 'codex-acp', state: 'ready' as const, cliPath: '/usr/local/bin/codex' },
  ];
  const told = (options = { asks: true, isAfresh: false, inTerminal: { claude: false, codex: false } }) => agentsOfTheTerminal(found, options);

  it('calls a Codex that is signed out one that needs a sign-in', async () => {
    vi.spyOn(agentAccountsLink, 'whoIsSignedIn').mockResolvedValue({ ...says({ is: 'signedOut' }), before: null, sameAs: null });
    expect((await told()).map(({ state }) => state)).toEqual(['ready', 'login-needed']);
  });

  it('does not keep Claude waiting for a Codex that never answers', async () => {
    vi.useFakeTimers();
    vi.spyOn(agentAccountsLink, 'whoIsSignedIn').mockReturnValue(new Promise(() => {}));
    const list = told();
    await vi.runAllTimersAsync();
    expect((await list).map(({ state }) => state)).toEqual(['ready', 'ready']);
  });
});
