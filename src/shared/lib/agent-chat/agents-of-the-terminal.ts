import type { SignInAnswer } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';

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

/** The agents a talk can run in a terminal, and which of them do. */
export interface InTerminal {
  'claude-acp': boolean;
  'codex-acp': boolean;
}
const TOOL_OF = { 'claude-acp': 'claude', 'codex-acp': 'codex' } as const satisfies Record<keyof InTerminal, string>;
const isKnown = (id: string): id is keyof InTerminal => Object.hasOwn(TOOL_OF, id);

/**
 * A talk in a terminal needs neither the adapter nor a sign-in that Atlas keeps for it, so the terminal's account tells
 * its state. `asks` puts the question to the shell; without it only what stands on the disk is told.
 */
export async function agentsOfTheTerminal<T extends Pick<AcpRuntimeStatus, 'id' | 'state' | 'cliPath'>>(
  runtimes: readonly T[],
  { asks, isAfresh, inTerminal }: { asks: boolean; isAfresh: boolean; inTerminal: InTerminal },
): Promise<T[]> {
  const ask = (id: keyof InTerminal) => agentAccountsLink.whoIsSignedIn(TOOL_OF[id], undefined, { afresh: isAfresh });
  return Promise.all(runtimes.map(async (runtime) => {
    const { id, state } = runtime;
    if (!isKnown(id)) return runtime;
    if (inTerminal[id]) {
      if (!asks) return { ...runtime, state: runtime.cliPath ? 'login-unknown' : 'cli-missing' };
      const answer = await ask(id);
      return { ...runtime, state: answer === null || answer.is === 'refused' ? 'login-unknown' : stateInTerminal(answer) };
    }
    // Codex's adapter uses the terminal's sign-in, so where that has none it cannot answer, whatever its own check found.
    if (id !== 'codex-acp' || !asks || (state !== 'ready' && state !== 'login-unknown')) return runtime;
    // eslint-disable-next-line no-restricted-syntax -- without an answer the adapter's own check stands
    const answer = await ask(id).catch(() => null);
    return answer?.is === 'program' && answer.signIn.is === 'signedOut' ? { ...runtime, state: 'login-needed' } : runtime;
  }));
}
