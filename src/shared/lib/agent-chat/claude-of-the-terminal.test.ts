import { describe, expect, it } from 'vitest';

import type { SignIn, SignInAnswer } from '@/shared/lib/agent-accounts/agent-accounts-link';

import { stateInTerminal } from './claude-of-the-terminal';

const says = (signIn: SignIn): SignInAnswer => ({ is: 'program', path: '/home/sam/.local/bin/claude', version: '2.1.358', signIn });

describe('whether a talk with the person\'s own Claude Code can open', () => {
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
