import { describe, expect, it, vi } from 'vitest';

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

it('names what stands on the disk without asking, and leaves a program without a talk as it was found', async () => {
  const asked = vi.spyOn(agentAccountsLink, 'whoIsSignedIn').mockResolvedValue({ ...says({ is: 'signedOut' }), before: null, sameAs: null });
  const found = [
    { id: 'claude-acp', state: 'ready' as const, cliPath: null },
    { id: 'codex-acp', state: 'ready' as const, cliPath: '/usr/local/bin/codex' },
    { id: 'gemini', state: 'ready' as const, cliPath: '/usr/local/bin/gemini' },
  ];
  const told = async (asks: boolean) => (await agentsOfTheTerminal(found, { asks, isAfresh: false })).map(({ state }) => state);
  expect(await told(false)).toEqual(['cli-missing', 'login-unknown', 'ready']);
  expect(asked).not.toHaveBeenCalled();
  expect(await told(true)).toEqual(['login-needed', 'login-needed', 'ready']);
});

it('asks one that was signed out anew at the next look, and shares the answer again once it signed in', async () => {
  const asked = vi.spyOn(agentAccountsLink, 'whoIsSignedIn');
  const looks = async (signIn: SignIn) => {
    asked.mockResolvedValue({ ...says(signIn), before: null, sameAs: null });
    const [claude] = await agentsOfTheTerminal([{ id: 'claude-acp', state: 'login-unknown', cliPath: '/usr/local/bin/claude' }], { asks: true, isAfresh: false });
    return [claude?.state, asked.mock.lastCall?.[2]?.afresh];
  };
  await looks({ is: 'signedOut' });
  const signedIn = { is: 'signedIn', address: 'sam@example.com' } as const;
  expect([await looks(signedIn), await looks(signedIn)]).toEqual([['ready', true], ['ready', false]]);
});
