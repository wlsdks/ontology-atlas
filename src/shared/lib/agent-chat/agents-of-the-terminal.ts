import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import type { SignInAnswer } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';

import type { AgentRuntimeStatus } from './agent-runtimes';

type State = AgentRuntimeStatus['state'];

/** What the person's own program, asked in their shell, says of a talk with it. */
export function stateInTerminal(answer: SignInAnswer): State {
  if (answer.is === 'noProgram') return 'cli-missing';
  if (answer.is !== 'program') return 'login-unknown';
  switch (answer.signIn.is) {
    case 'signedIn':
    case 'key':
      return 'ready';
    case 'signedOut':
      return 'login-needed';
    default:
      return 'login-unknown';
  }
}

/** The programs that were signed out when last asked. Rust gives an answer again for a minute, and a sign-in takes less. */
const signedOut = new Set<string>();

/**
 * The account a new talk opens on tells the state of a program with a talk. `asks` puts the question to the shell; without it
 * only what stands on the disk is told.
 */
export async function agentsOfTheTerminal<T extends Pick<AgentRuntimeStatus, 'id' | 'state' | 'cliPath'>>(
  runtimes: readonly T[],
  { asks, isAfresh }: { asks: boolean; isAfresh: boolean },
): Promise<T[]> {
  return Promise.all(runtimes.map(async (runtime) => {
    const program = AGENT_PROGRAMS.find(({ id }) => id === runtime.id);
    if (!program) return runtime;
    if (!asks) return { ...runtime, state: runtime.cliPath ? 'login-unknown' : 'cli-missing' };
    const answer = await agentAccountsLink.whoIsSignedIn(program.command, undefined, { afresh: isAfresh || signedOut.has(runtime.id) });
    const state = answer === null || answer.is === 'refused' ? 'login-unknown' : stateInTerminal(answer);
    if (state === 'login-needed') signedOut.add(runtime.id);
    else signedOut.delete(runtime.id);
    return { ...runtime, state };
  }));
}
