import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import type { SignInAnswer } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';
import { withTimeout } from '@/shared/lib/scheduling/with-timeout';

import type { AcpRuntimeStatus } from './tauri-acp';

type State = AcpRuntimeStatus['state'];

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

type Tool = (typeof AGENT_PROGRAMS)[number]['command'];
/** Which programs a talk runs in a terminal. */
export type InTerminal = Readonly<Record<Tool, boolean>>;

/** The other agents of the list wait for this answer too, and without it the adapter's own check stands. */
const ADAPTER_WAITS_MS = 3_000;

/**
 * A talk in a terminal needs neither the adapter nor a sign-in that Atlas keeps for it, so the terminal's account tells
 * its state. `asks` puts the question to the shell; without it only what stands on the disk is told.
 */
export async function agentsOfTheTerminal<T extends Pick<AcpRuntimeStatus, 'id' | 'state' | 'cliPath'>>(
  runtimes: readonly T[],
  { asks, isAfresh, inTerminal }: { asks: boolean; isAfresh: boolean; inTerminal: InTerminal },
): Promise<T[]> {
  const ask = (tool: Tool) => agentAccountsLink.whoIsSignedIn(tool, undefined, { afresh: isAfresh });
  return Promise.all(runtimes.map(async (runtime) => {
    const { state } = runtime;
    const program = AGENT_PROGRAMS.find(({ id }) => id === runtime.id);
    if (!program) return runtime;
    if (inTerminal[program.command]) {
      if (!asks) return { ...runtime, state: runtime.cliPath ? 'login-unknown' : 'cli-missing' };
      const answer = await ask(program.command);
      return { ...runtime, state: answer === null || answer.is === 'refused' ? 'login-unknown' : stateInTerminal(answer) };
    }
    // An adapter that does not sign in by the app uses the terminal's sign-in: without one it cannot answer, whatever its check found.
    if (program.signsInApp || !asks || (state !== 'ready' && state !== 'login-unknown')) return runtime;
    // eslint-disable-next-line no-restricted-syntax -- without an answer the adapter's own check stands
    const answer = await withTimeout(ask(program.command), ADAPTER_WAITS_MS).catch(() => null);
    return answer?.is === 'program' && answer.signIn.is === 'signedOut' ? { ...runtime, state: 'login-needed' } : runtime;
  }));
}
