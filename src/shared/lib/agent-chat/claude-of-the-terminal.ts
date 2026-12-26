import type { SignInAnswer } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';

import type { AcpRuntimeStatus } from './tauri-acp';

type State = AcpRuntimeStatus['state'];

/** What the person's own Claude Code, asked in their shell, says of a talk with it. */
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

/**
 * A talk in a terminal needs neither the adapter nor the sign-in that Atlas keeps for it. `asks` puts
 * the question to the shell; without it only what stands on the disk is told.
 */
export async function claudeOfTheTerminal<T extends Pick<AcpRuntimeStatus, 'id' | 'state' | 'cliPath'>>(
  runtimes: readonly T[],
  { asks, isAfresh }: { asks: boolean; isAfresh: boolean },
): Promise<T[]> {
  const state = asks ? await askedState(isAfresh) : null;
  return runtimes.map((runtime) =>
    runtime.id === 'claude-acp' ? { ...runtime, state: state ?? (runtime.cliPath ? 'login-unknown' : 'cli-missing') } : runtime);
}

async function askedState(isAfresh: boolean): Promise<State> {
  const answer = await agentAccountsLink.whoIsSignedIn('claude', undefined, { afresh: isAfresh });
  return answer === null || answer.is === 'refused' ? 'login-unknown' : stateInTerminal(answer);
}
