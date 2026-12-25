import { vi } from 'vitest';

import type { AgentAccountsLink, SignInAnswer } from './agent-accounts-link';

export const signedInAtWork: Extract<SignInAnswer, { is: 'program' }> = {
  is: 'program',
  path: '/Users/sam/.local/bin/claude',
  version: '2.1.358',
  signIn: { is: 'signedIn', address: 'sam@work.example' },
};

/** Answers as Rust does for one signed-in account; a test gives the calls it is about their own answer. */
export function scriptedAgentAccounts(calls: Partial<AgentAccountsLink> = {}) {
  return {
    whoIsSignedIn: vi.fn<AgentAccountsLink['whoIsSignedIn']>(async () => signedInAtWork),
    ...calls,
  };
}
